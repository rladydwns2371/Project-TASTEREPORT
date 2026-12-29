import asyncio
import json
from collections.abc import Callable, Coroutine, Iterator
from typing import Any

import httpx
import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from anthropic import AsyncAnthropic

from app.core.ai_guard import guard
from app.core.config import Settings
from app.providers import claude, itunes, wikidata
from app.schemas.reports import AnalyzeRequest
from app.services import fan_line

Handler = Callable[[httpx.Request], httpx.Response]


@pytest.fixture(autouse=True)
def _reset_provider_state() -> Iterator[None]:
    """Provider caches and cooldowns live for the whole process, so clear them per test."""
    for provider in (itunes, wikidata):
        provider._cache.clear()
        provider._cooldown.clear()
    fan_line._cache.clear()
    guard.clear()
    yield


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None, anthropic_api_key="test-key", catalog_max_retries=0, fan_line_enabled=True
    )


def run_with_transport[T](
    handler: Handler, call: Callable[[httpx.AsyncClient], Coroutine[Any, Any, T]]
) -> T:
    """Run a provider call against a fake network, so tests cover the real request code."""

    async def main() -> T:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await call(client)

    return asyncio.run(main())


def movie_answers() -> list[dict[str, object]]:
    roles = {
        "movie_primary_genre": "self_reported_genre",
        "movie_life_movie": "core_positive_preference",
        "movie_life_movie_pitch": "user_expression",
        "movie_recent_favorite": "recent_positive_preference",
        "movie_outside_taste": "taste_expansion",
        "movie_not_for_me": "negative_boundary",
        "movie_favorite_character": "character_attachment",
        "movie_memorable_quote": "memory_fragment",
        "movie_friend_recommendation": "social_recommendation",
        "movie_friend_intention": "recommendation_intent",
        "movie_additional_favorites": "additional_positive_preference",
    }
    return [
        {
            "question_id": question_id,
            "role": role,
            "options": ["드라마"] if question_id == "movie_primary_genre" else [],
            "contents": (
                [
                    {
                        "provider": "wikidata",
                        "provider_id": "Q1",
                        "item_type": "movie",
                        "title": "인생 영화",
                    }
                ]
                if question_id == "movie_life_movie"
                else []
            ),
            "skipped": question_id not in {"movie_primary_genre", "movie_life_movie"},
        }
        for question_id, role in roles.items()
    ]


def movie_request() -> AnalyzeRequest:
    return AnalyzeRequest.model_validate({"theme": "movie", "answers": movie_answers()})


def stand_in_for_claude(monkeypatch: pytest.MonkeyPatch, *answers: httpx2.Response) -> list[Any]:
    """Give the real SDK these answers, the last one again and again. Returns what it sent."""
    sent: list[Any] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        waits = request.extensions["timeout"]["read"]
        sent.append(json.loads(request.content) | {"waits_seconds": waits})
        return answers[min(len(sent), len(answers)) - 1]

    def client(**options: Any) -> AsyncAnthropic:
        transport = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
        return AsyncAnthropic(**options, http_client=transport)

    monkeypatch.setattr(claude, "AsyncAnthropic", client)
    return sent


def answer_with(text: str, stop_reason: str = "end_turn") -> httpx2.Response:
    message = {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude-haiku-5-5",
        "content": [{"type": "text", "text": text}],
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
    }
    return httpx2.Response(200, json=message)
