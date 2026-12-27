import logging
import time

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncAnthropic,
    RateLimitError,
)

from app.core.config import Settings
from app.core.text import clip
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
from app.providers.errors import CatalogProviderError
from app.providers.itunes import ItunesMusicProvider
from app.providers.matching import TitleCandidate, normalize_title
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogItem
from app.schemas.reports import (
    AnalyzeRequest,
    MovieCard,
    MusicCard,
    RecommendationCandidate,
    RecommendationDraft,
    RecommendationResponse,
    ReportResponse,
    VerifiedRecommendation,
)
from app.services.report_analysis import build_analysis_payload, to_report

logger = logging.getLogger(__name__)

# These follow from the length of the text the prompts ask for, so they are not settings. Thinking
# counts as well. An answer that is cut off is lost, and unused tokens cost nothing.
MAX_TOKENS = 3000
# The screen promises the same wait: ANALYSIS_LIMIT_MS in frontend/src/session/analysis.ts.
TIMEOUT_SECONDS = 25.0


class ClaudeAnalysisProvider:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _client(self) -> AsyncAnthropic:
        if not self.settings.anthropic_api_key:
            raise AnalysisNotConfiguredError
        return AsyncAnthropic(
            api_key=self.settings.anthropic_api_key,
            timeout=TIMEOUT_SECONDS,
            max_retries=self.settings.analysis_max_retries,
        )

    async def analyze(self, request: AnalyzeRequest) -> ReportResponse:
        client = self._client()
        started_at = time.perf_counter()
        output_model = MovieCard if request.theme == "movie" else MusicCard
        theme_prompt = MOVIE_PROMPT if request.theme == "movie" else MUSIC_PROMPT
        try:
            response = await client.messages.parse(
                model=self.settings.anthropic_model,
                max_tokens=MAX_TOKENS,
                output_config={"effort": self.settings.analysis_effort},
                system=f"{COMMON_SYSTEM_PROMPT}\n\n{theme_prompt}",
                messages=[{"role": "user", "content": build_analysis_payload(request)}],
                output_format=output_model,
            )
            if response.parsed_output is None:
                logger.warning(
                    "Empty card output theme=%s stop_reason=%s", request.theme, response.stop_reason
                )
                raise AnalysisInvalidOutputError("empty structured output")
            report = to_report(request, response.parsed_output)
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
        client = self._client()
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
                    + ". 실제로 있는 작품으로 중복 없이 후보 5개를 다시 작성하세요."
                    if issues
                    else ""
                )
                response = await client.messages.parse(
                    model=self.settings.anthropic_model,
                    max_tokens=MAX_TOKENS,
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
        """Keep only suggestions that exist in a real catalog and that the user did not pick."""
        candidates = draft.candidates
        if draft.input_market != "mixed":
            candidates = [item for item in candidates if item.origin == draft.input_market]
        lookups = [
            TitleCandidate(
                titles=tuple(dict.fromkeys((item.title, item.display_title))),
                creator=item.creator,
                release_year=item.release_year,
            )
            for item in candidates
        ]
        try:
            matches = (
                await WikidataMovieProvider(self.settings).verify(lookups)
                if request.theme == "movie"
                else await ItunesMusicProvider(self.settings).verify(lookups)
            )
        except CatalogProviderError as exc:
            logger.warning(
                "Recommendation check unavailable theme=%s error=%s",
                request.theme,
                type(exc).__name__,
            )
            return RecommendationResponse(
                items=[],
                complete=False,
                message="추천작이 실제로 있는지 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
            )

        contents = [content for answer in request.answers for content in answer.contents]
        picked_ids = {(content.provider, content.provider_id) for content in contents}
        seen_titles = {normalize_title(content.title) for content in contents}
        items: list[VerifiedRecommendation] = []
        for candidate, match in zip(candidates, matches, strict=True):
            if match is None or (match.provider, match.provider_id) in picked_ids:
                continue
            titles = {
                key
                for title in (match.title, match.original_title)
                if title and (key := normalize_title(title))
            }
            if titles & seen_titles:
                continue
            seen_titles |= titles
            items.append(_to_recommendation(candidate, match))

        items = items[:3]
        if len(items) == 3:
            return RecommendationResponse(items=items, complete=True)
        return RecommendationResponse(
            items=items,
            complete=False,
            message=(
                "실제로 있는지 확인된 작품만 먼저 보여드려요."
                if items
                else "이번에는 실제로 확인되는 추천작이 없었어요. 다시 받아볼까요?"
            ),
        )


def _to_recommendation(
    candidate: RecommendationCandidate, match: CatalogItem
) -> VerifiedRecommendation:
    """Facts come from the catalog. Only the reason, origin and genre come from the model."""
    if match.item_type == "movie":
        credit = match.image_credit
        creator = match.detail
        credit_label = clip(f"{credit.creator} · {credit.license}", 300) if credit else None
        credit_url = str(credit.source_url) if credit else None
    else:
        creator = match.subtitle
        credit_label = "Apple iTunes" if match.image_url else None
        credit_url = str(match.external_url) if match.image_url and match.external_url else None
    return VerifiedRecommendation(
        title=clip(match.original_title or match.title, 120),
        display_title=clip(match.title, 120),
        creator=clip(creator, 120) if creator else None,
        release_year=match.release_year,
        reason=candidate.reason,
        origin=candidate.origin,
        genre=candidate.genre,
        image_url=str(match.image_url) if match.image_url else None,
        external_url=str(match.external_url) if match.external_url else None,
        image_credit_label=credit_label,
        image_credit_url=credit_url,
    )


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
