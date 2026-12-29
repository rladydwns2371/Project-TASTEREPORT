import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from functools import partial

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncAnthropic,
    RateLimitError,
    omit,
)
from pydantic import BaseModel, ValidationError

from app.core.ai_guard import Step, cost_of, guard
from app.core.config import Settings
from app.prompts.common import CARD_REMINDER, COMMON_SYSTEM_PROMPT
from app.prompts.fan_line import FAN_LINE_PROMPT
from app.prompts.movie import MOVIE_PROMPT
from app.prompts.music import MUSIC_PROMPT
from app.providers.ai_errors import (
    AnalysisInvalidOutputError,
    AnalysisNotConfiguredError,
    AnalysisRateLimitError,
    AnalysisTimeoutError,
    AnalysisUnavailableError,
)
from app.providers.errors import CatalogProviderError
from app.schemas.reports import (
    AnalyzeRequest,
    FanLineDraft,
    FanLineResponse,
    MovieCard,
    MusicCard,
    RecommendationResponse,
    ReportResponse,
)
from app.services import fan_line
from app.services.recommendations import SHOWN, suggest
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
    def __init__(self, settings: Settings, visitor: str | None = None) -> None:
        self.settings = settings
        self.visitor = visitor
        # What this visitor waited for, as entries of a Server-Timing header. Browsers show them, so
        # a slow card or a short list of recommendations can be explained without the server's log.
        self.timings: list[str] = []

    def _note(self, step: str, started_at: float, result: str) -> None:
        milliseconds = (time.perf_counter() - started_at) * 1000
        self.timings.append(f'{step};dur={milliseconds:.0f};desc="{result}"')

    @asynccontextmanager
    async def _claude(self, step: Step) -> AsyncIterator[AsyncAnthropic]:
        """A client for one request of a visitor. The time limit covers all it is asked."""
        if not self.settings.anthropic_api_key:
            raise AnalysisNotConfiguredError
        guard.admit(self.settings, step, self.visitor)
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
        self,
        client: AsyncAnthropic,
        system: str,
        content: str,
        shape: type[T],
        model: str | None = None,
    ) -> T:
        """One answer in the given shape. Whatever goes wrong becomes one of our own errors."""
        started_at = time.perf_counter()
        model = model or self.settings.anthropic_model
        reserved = guard.reserve(self.settings, model, system + content, MAX_TOKENS)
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
            guard.settle(reserved, 0)
            raise AnalysisRateLimitError from exc
        except APITimeoutError as exc:
            raise AnalysisTimeoutError from exc
        except APIConnectionError as exc:
            raise AnalysisUnavailableError from exc
        except APIStatusError as exc:
            guard.settle(reserved, 0)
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
            # Names of a field and a rule only, such as `first.reason.string_too_long`.
            where, rule = problems[0]
            self._note("claude", started_at, f"invalid {'.'.join(map(str, (*where, rule)))}")
            raise AnalysisInvalidOutputError("answer does not fit the schema") from exc
        usage = response.usage
        guard.settle(reserved, cost_of(model, usage.input_tokens, usage.output_tokens))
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
        self._note("claude", started_at, f"{response.usage.output_tokens} tokens")
        return response.parsed_output

    async def analyze(self, request: AnalyzeRequest) -> ReportResponse:
        output_model = MovieCard if request.theme == "movie" else MusicCard
        theme_prompt = MOVIE_PROMPT if request.theme == "movie" else MUSIC_PROMPT
        system = f"{COMMON_SYSTEM_PROMPT}\n\n{theme_prompt}"
        content = f"{build_analysis_payload(request)}\n\n{CARD_REMINDER}"

        async with self._claude("card") as client:

            async def write_card() -> ReportResponse:
                return to_report(request, await self._ask(client, system, content, output_model))

            return await _once_more_if_broken(write_card)

    async def write_fan_line(self, request: AnalyzeRequest) -> FanLineResponse:
        """One sentence that fans of the visitor's favourite recognise themselves in."""
        work = fan_line.find_favorite(request) if self.settings.fan_line_enabled else None
        if work is None:
            return FanLineResponse()
        is_remembered, line = fan_line.recall(work)
        if not is_remembered:
            async with self._claude("fan_line") as client:
                draft = await self._ask(
                    client,
                    FAN_LINE_PROMPT,
                    fan_line.build_fan_line_payload(work),
                    FanLineDraft,
                    self.settings.fan_line_model,
                )
            line = fan_line.usable_line(draft)
            fan_line.remember(work, line)
        return FanLineResponse(about=work.title, line=line) if line else FanLineResponse()

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        try:
            async with self._claude("recommendations") as client:

                async def ask[T: BaseModel](system: str, content: str, shape: type[T]) -> T:
                    return await _once_more_if_broken(
                        partial(self._ask, client, system, content, shape)
                    )

                items = await suggest(request, ask=ask, note=self._note, settings=self.settings)
        except CatalogProviderError as exc:
            logger.warning(
                "Recommendations could not be checked theme=%s error=%s",
                request.theme,
                type(exc).__name__,
            )
            return RecommendationResponse(
                complete=False,
                message="추천작이 실제로 있는지 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
            )
        logger.info(
            "Recommendations theme=%s shown=%d steps=%s", request.theme, len(items), self.timings
        )
        if len(items) == SHOWN:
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
