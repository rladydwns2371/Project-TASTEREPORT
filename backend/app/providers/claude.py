import asyncio
import logging
import re
import time
import unicodedata

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncAnthropic,
    RateLimitError,
)

from app.core.config import Settings
from app.prompts.common import COMMON_SYSTEM_PROMPT
from app.prompts.movie import MOVIE_PROMPT
from app.prompts.music import MUSIC_PROMPT
from app.prompts.recommendations import RECOMMENDATION_PROMPT
from app.providers.ai_errors import (
    AnalysisInvalidOutputError,
    AnalysisNotConfiguredError,
    AnalysisRateLimitError,
    AnalysisTimeoutError,
    AnalysisUnavailableError,
)
from app.providers.itunes import ItunesMusicProvider
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.reports import (
    AnalyzeRequest,
    MovieCardReport,
    MusicCardReport,
    RecommendationDraft,
    RecommendationResponse,
    ReportResponse,
    VerifiedRecommendation,
)
from app.services.report_analysis import build_analysis_payload, validate_report_domain

logger = logging.getLogger(__name__)


class ClaudeAnalysisProvider:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _client(self, timeout_seconds: float | None = None) -> AsyncAnthropic:
        if not self.settings.anthropic_api_key:
            raise AnalysisNotConfiguredError
        return AsyncAnthropic(
            api_key=self.settings.anthropic_api_key,
            timeout=timeout_seconds or self.settings.analysis_timeout_seconds,
            max_retries=self.settings.analysis_max_retries,
        )

    async def analyze(self, request: AnalyzeRequest) -> ReportResponse:
        client = self._client()
        started_at = time.perf_counter()
        output_model = MovieCardReport if request.theme == "movie" else MusicCardReport
        theme_prompt = MOVIE_PROMPT if request.theme == "movie" else MUSIC_PROMPT
        try:
            response = await client.messages.parse(
                model=self.settings.anthropic_model,
                max_tokens=self.settings.analysis_max_tokens,
                output_config={"effort": self.settings.analysis_effort},
                system=f"{COMMON_SYSTEM_PROMPT}\n\n{theme_prompt}",
                messages=[{"role": "user", "content": build_analysis_payload(request)}],
                output_format=output_model,
            )
            if response.parsed_output is None:
                raise AnalysisInvalidOutputError("empty structured output")
            report = validate_report_domain(request, response.parsed_output)
            logger.info(
                "Claude card generated theme=%s model=%s duration_seconds=%.2f input_tokens=%d output_tokens=%d",
                request.theme,
                self.settings.anthropic_model,
                time.perf_counter() - started_at,
                response.usage.input_tokens,
                response.usage.output_tokens,
            )
            return report
        except RateLimitError as exc:
            raise AnalysisRateLimitError from exc
        except APITimeoutError as exc:
            raise AnalysisTimeoutError from exc
        except APIConnectionError as exc:
            raise AnalysisUnavailableError from exc
        except APIStatusError as exc:
            logger.warning(
                "Claude card request failed theme=%s status=%s error_type=%s",
                request.theme,
                exc.status_code,
                type(exc).__name__,
            )
            if exc.status_code in {401, 403}:
                raise AnalysisNotConfiguredError from exc
            if exc.status_code == 429:
                raise AnalysisRateLimitError from exc
            if exc.status_code in {408, 504}:
                raise AnalysisTimeoutError from exc
            raise AnalysisUnavailableError from exc
        except (ValueError, TypeError) as exc:
            raise AnalysisInvalidOutputError from exc
        finally:
            await client.close()

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        client = self._client(timeout_seconds=25.0)
        started_at = time.perf_counter()
        stage = "generation"
        try:
            payload = build_analysis_payload(request)
            draft: RecommendationDraft | None = None
            issues: list[str] = []
            for attempt in range(2):
                correction = (
                    "\n이전 후보가 다음 규칙을 어겼습니다: "
                    + ", ".join(issues)
                    + ". 중복 없이 실제 콘텐츠 후보 5개를 국가 비율과 표시 제목 규칙에 맞춰 다시 작성하세요."
                    if issues
                    else ""
                )
                response = await client.messages.parse(
                    model=self.settings.anthropic_model,
                    max_tokens=max(2500, self.settings.analysis_max_tokens),
                    output_config={"effort": self.settings.analysis_effort},
                    system=RECOMMENDATION_PROMPT,
                    messages=[{"role": "user", "content": f"{payload}{correction}"}],
                    output_format=RecommendationDraft,
                )
                if response.parsed_output is None:
                    logger.warning(
                        "Empty recommendation output theme=%s stop_reason=%s",
                        request.theme,
                        response.stop_reason,
                    )
                    raise AnalysisInvalidOutputError("empty recommendation output")
                draft = response.parsed_output
                issues = _recommendation_issues(request, draft)
                if not issues or attempt == 1:
                    break
                logger.info(
                    "Recommendation draft correction theme=%s issues=%s", request.theme, issues
                )
            if draft is None:
                raise AnalysisInvalidOutputError("empty recommendation draft")
            stage = "verification"
            result = await self._verify_recommendations(request, draft)
            logger.info(
                "Recommendations prepared theme=%s duration_seconds=%.2f verified=%d",
                request.theme,
                time.perf_counter() - started_at,
                len(result.items),
            )
            return result
        except RateLimitError as exc:
            raise AnalysisRateLimitError from exc
        except APITimeoutError as exc:
            raise AnalysisTimeoutError from exc
        except APIConnectionError as exc:
            raise AnalysisUnavailableError from exc
        except APIStatusError as exc:
            logger.warning(
                "Claude recommendation request failed theme=%s status=%s error_type=%s",
                request.theme,
                exc.status_code,
                type(exc).__name__,
            )
            if exc.status_code in {401, 403}:
                raise AnalysisNotConfiguredError from exc
            raise AnalysisUnavailableError from exc
        except AnalysisInvalidOutputError:
            logger.warning(
                "Recommendation output invalid theme=%s stage=%s",
                request.theme,
                stage,
            )
            raise
        except (ValueError, TypeError) as exc:
            validation_fields = (
                [
                    {"loc": item.get("loc"), "type": item.get("type")}
                    for item in exc.errors(include_input=False)
                ]
                if hasattr(exc, "errors")
                else []
            )
            logger.warning(
                "Recommendation validation failed theme=%s stage=%s error=%s fields=%s",
                request.theme,
                stage,
                type(exc).__name__,
                validation_fields,
            )
            raise AnalysisInvalidOutputError from exc
        finally:
            await client.close()

    async def _verify_recommendations(
        self, request: AnalyzeRequest, draft: RecommendationDraft
    ) -> RecommendationResponse:
        selected = {
            _normalize(content.title) for answer in request.answers for content in answer.contents
        }

        async def verify_movie(index: int) -> VerifiedRecommendation | None:
            candidate = draft.candidates[index]
            result = await WikidataMovieProvider(self.settings).search(candidate.title, 1)
            match = next(
                (
                    item
                    for item in result.items
                    if _same_title(item.title, candidate.title)
                    or _same_title(item.subtitle or "", candidate.title)
                ),
                None,
            )
            if match is None or _normalize(match.title) in selected:
                return None
            credit = match.image_credit
            return VerifiedRecommendation(
                title=match.title,
                creator=match.detail,
                release_year=match.release_year,
                reason=candidate.reason,
                origin=candidate.origin,
                genre=candidate.genre,
                display_title=match.title,
                image_url=str(match.image_url) if match.image_url else None,
                external_url=str(match.external_url) if match.external_url else None,
                image_credit_label=f"{credit.creator} · {credit.license}" if credit else None,
                image_credit_url=str(credit.source_url) if credit else None,
            )

        async def verify_track(index: int) -> VerifiedRecommendation | None:
            candidate = draft.candidates[index]
            query = f"{candidate.title} {candidate.creator or ''}".strip()
            result = await ItunesMusicProvider(self.settings).search(query, "track", 25)
            match = next(
                (item for item in result.items if _same_title(item.title, candidate.title)),
                None,
            )
            if match is None or _normalize(match.title) in selected:
                return None
            return VerifiedRecommendation(
                title=match.title,
                creator=match.subtitle,
                release_year=match.release_year,
                reason=candidate.reason,
                origin=candidate.origin,
                genre=candidate.genre,
                display_title=(
                    candidate.display_title if candidate.origin == "korea" else match.title
                ),
                image_url=str(match.image_url) if match.image_url else None,
                external_url=str(match.external_url) if match.external_url else None,
                image_credit_label="Album artwork · Apple iTunes",
                image_credit_url=str(match.external_url) if match.external_url else None,
            )

        if draft.input_market != "mixed":
            draft.candidates.sort(key=lambda item: item.origin != draft.input_market)
        verifier = verify_movie if request.theme == "movie" else verify_track
        candidates = await asyncio.gather(
            *(verifier(index) for index in range(len(draft.candidates))), return_exceptions=True
        )
        verified: list[VerifiedRecommendation] = []
        seen: set[str] = set()
        for candidate in candidates:
            if isinstance(candidate, BaseException) or candidate is None:
                continue
            key = _normalize(candidate.title)
            if key in seen:
                continue
            seen.add(key)
            verified.append(candidate)
        if draft.input_market != "mixed":
            verified = [item for item in verified if item.origin == draft.input_market]
        items = verified[:3]
        return RecommendationResponse(
            items=items,
            complete=len(items) == 3,
            message=None if len(items) == 3 else "확인 가능한 추천만 먼저 보여드려요.",
        )


def _normalize(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value).casefold()
    normalized = re.sub(r"\([^)]*\)|\[[^]]*]", "", normalized)
    return re.sub(r"[^0-9a-z가-힣]", "", normalized)


def _same_title(left: str, right: str) -> bool:
    return _normalize(left) == _normalize(right)


def _recommendation_issues(request: AnalyzeRequest, draft: RecommendationDraft) -> list[str]:
    issues: list[str] = []
    if len(draft.candidates) < 3:
        issues.append(f"후보가 {len(draft.candidates)}개뿐임")
    if draft.input_market != "mixed":
        matching = sum(item.origin == draft.input_market for item in draft.candidates)
        if matching != len(draft.candidates):
            issues.append(
                f"전체 {len(draft.candidates)}개 중 input_market={draft.input_market} 후보가 "
                f"{matching}개뿐임"
            )
    return issues
