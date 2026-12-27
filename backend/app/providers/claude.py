import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncAnthropic,
    RateLimitError,
    omit,
)
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.text import clip
from app.prompts.common import COMMON_SYSTEM_PROMPT
from app.prompts.movie import MOVIE_PROMPT
from app.prompts.music import MUSIC_PROMPT
from app.prompts.recommendations import RECOMMENDATION_PROMPT
from app.providers.ai_errors import (
    AnalysisError,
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

# These follow from the length of the text the prompts ask for, so they are not settings. An
# answer that is cut off is lost, and unused tokens cost nothing.
MAX_TOKENS = 3000
# The screen promises the same wait: ANALYSIS_LIMIT_MS in frontend/src/session/analysis.ts.
TIMEOUT_SECONDS = 25.0
# Even at the lowest effort Haiku thought about some visitors for so long that the card took 14
# seconds instead of 4, or was cut off. The prompts have it write down the evidence before the
# finding, which serves the same purpose. The 5.6 models reject a request to stop thinking.
MODELS_THAT_WRITE_RIGHT_AWAY = {"claude-haiku-5-5"}


class ClaudeAnalysisProvider:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    @asynccontextmanager
    async def _claude(self) -> AsyncIterator[AsyncAnthropic]:
        """A client for one request of a visitor. The time limit covers all it is asked."""
        if not self.settings.anthropic_api_key:
            raise AnalysisNotConfiguredError
        client = AsyncAnthropic(
            api_key=self.settings.anthropic_api_key,
            timeout=TIMEOUT_SECONDS,
            max_retries=self.settings.analysis_max_retries,
        )
        try:
            async with asyncio.timeout(TIMEOUT_SECONDS):
                yield client
        except TimeoutError as exc:
            raise AnalysisTimeoutError from exc
        finally:
            await client.close()

    async def _ask[T: BaseModel](
        self, client: AsyncAnthropic, system: str, content: str, shape: type[T]
    ) -> T:
        """One answer in the given shape. Whatever goes wrong becomes one of our own errors."""
        started_at = time.perf_counter()
        model = self.settings.anthropic_model
        try:
            response = await client.messages.parse(
                model=model,
                max_tokens=MAX_TOKENS,
                thinking={"type": "disabled"} if model in MODELS_THAT_WRITE_RIGHT_AWAY else omit,
                output_config={"effort": self.settings.analysis_effort},
                system=system,
                messages=[{"role": "user", "content": content}],
                output_format=shape,
            )
        except RateLimitError as exc:
            raise AnalysisRateLimitError from exc
        except APITimeoutError as exc:
            raise AnalysisTimeoutError from exc
        except APIConnectionError as exc:
            raise AnalysisUnavailableError from exc
        except APIStatusError as exc:
            logger.warning(
                "Claude request failed shape=%s status=%s error_type=%s",
                shape.__name__,
                exc.status_code,
                type(exc).__name__,
            )
            if exc.status_code in {401, 403}:
                raise AnalysisNotConfiguredError from exc
            if exc.status_code in {408, 504}:
                raise AnalysisTimeoutError from exc
            raise AnalysisUnavailableError from exc
        except ValidationError as exc:
            # `json_invalid` is an answer that was cut off. The text itself quotes the visitor, so
            # it stays out of the log.
            problems = [(error["loc"], error["type"]) for error in exc.errors(include_input=False)]
            logger.warning("Claude answer broke the shape=%s problems=%s", shape.__name__, problems)
            raise AnalysisInvalidOutputError("answer does not fit the schema") from exc
        if response.parsed_output is None:
            logger.warning(
                "Claude gave no answer shape=%s stop_reason=%s",
                shape.__name__,
                response.stop_reason,
            )
            raise AnalysisInvalidOutputError("no answer")
        logger.info(
            "Claude answered shape=%s model=%s duration_seconds=%.2f input_tokens=%d output_tokens=%d",
            shape.__name__,
            model,
            time.perf_counter() - started_at,
            response.usage.input_tokens,
            response.usage.output_tokens,
        )
        return response.parsed_output

    async def analyze(self, request: AnalyzeRequest) -> ReportResponse:
        output_model = MovieCard if request.theme == "movie" else MusicCard
        theme_prompt = MOVIE_PROMPT if request.theme == "movie" else MUSIC_PROMPT
        system = f"{COMMON_SYSTEM_PROMPT}\n\n{theme_prompt}"
        payload = build_analysis_payload(request)

        async with self._claude() as client:

            async def write_card() -> ReportResponse:
                return to_report(request, await self._ask(client, system, payload, output_model))

            return await _once_more_if_broken(write_card)

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        payload = build_analysis_payload(request)
        draft: RecommendationDraft | None = None
        try:
            async with self._claude() as client:

                async def suggest(correction: str = "") -> RecommendationDraft:
                    return await self._ask(
                        client, RECOMMENDATION_PROMPT, payload + correction, RecommendationDraft
                    )

                draft = await _once_more_if_broken(suggest)
                if issues := _recommendation_issues(request, draft):
                    logger.info("Asking for other suggestions issues=%s", issues)
                    draft = await suggest(
                        f"\n이전 후보가 다음 규칙을 어겼습니다: {', '.join(issues)}. "
                        "실제로 있는 작품으로 중복 없이 후보 5개를 다시 작성하세요."
                    )
        except AnalysisError:
            # A list with a flaw is better than none. The catalog check drops what does not fit.
            if draft is None:
                raise
        result = await self._verify_recommendations(request, draft)
        logger.info(
            "Recommendations prepared theme=%s suggested=%d verified=%d",
            request.theme,
            len(draft.candidates),
            len(result.items),
        )
        return result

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


async def _once_more_if_broken[T](ask: Callable[[], Awaitable[T]]) -> T:
    """An answer that breaks a rule is rare, and the next one is usually fine."""
    try:
        return await ask()
    except AnalysisInvalidOutputError as exc:
        logger.info("Asking Claude once more after: %s", exc)
        return await ask()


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
