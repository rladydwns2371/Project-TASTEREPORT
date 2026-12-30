import asyncio
from datetime import UTC, datetime

import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from conftest import answer_with, movie_answers, movie_request, stand_in_for_claude
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.core import ai_guard
from app.core.ai_guard import AiGuard, cost_of, guard, visitor_address
from app.core.config import Settings, get_settings
from app.main import app
from app.providers.ai_errors import (
    AnalysisInvalidOutputError,
    AnalysisNotConfiguredError,
    AnalysisRateLimitError,
    AnalysisUnavailableError,
)
from app.providers.claude import MAX_TOKENS, ClaudeAnalysisProvider

HAIKU = "claude-haiku-5-5"


def limited(settings: Settings, **limits: object) -> Settings:
    return settings.model_copy(update=limits)


def test_prices_follow_the_model_and_an_unknown_one_counts_as_expensive() -> None:
    assert cost_of(HAIKU, 1_000_000, 1_000_000) == pytest.approx(0.60)
    assert cost_of("claude-sonnet-5-6", 1_000_000, 0) == pytest.approx(2.00)
    assert cost_of("something-new", 1000, 1000) > cost_of("claude-sonnet-5-6", 1000, 1000)


def test_the_extras_stop_before_the_card(settings: Settings) -> None:
    own = AiGuard()
    settings = limited(settings, ai_daily_budget_usd=1.0)
    own.admit(settings, "fan_line", None)
    own.spent_today = 0.5
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "fan_line", None)
    own.admit(settings, "recommendations", None)
    own.spent_today = 0.85
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "recommendations", None)
    own.admit(settings, "card", None)
    own.spent_today = 1.0
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "card", None)


def test_the_day_ends_at_midnight_in_korea_and_the_month_goes_on(settings: Settings) -> None:
    now = datetime(2027, 1, 30, 14, 59, tzinfo=UTC)
    own = AiGuard(now=lambda: now)
    settings = limited(settings, ai_daily_budget_usd=1.0, ai_monthly_budget_usd=1.5)
    own.admit(settings, "card", None)
    own.settle(0, 1.0)
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "card", None)

    now = datetime(2027, 1, 30, 15, 0, tzinfo=UTC)  # 00:00 on the 31st in Seoul
    own.admit(settings, "card", None)
    own.settle(0, 0.5)
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "card", None)

    now = datetime(2027, 1, 31, 15, 0, tzinfo=UTC)  # the first of February
    own.admit(settings, "card", None)


def test_an_address_gets_its_requests_back_after_an_hour(settings: Settings) -> None:
    seconds = 0.0
    own = AiGuard(clock=lambda: seconds)
    settings = limited(settings, ai_hourly_requests_per_ip=2)
    own.admit(settings, "card", "1.1.1.1")
    own.admit(settings, "card", "1.1.1.1")
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "card", "1.1.1.1")
    own.admit(settings, "card", "2.2.2.2")
    seconds = 3600.0
    own.admit(settings, "card", "1.1.1.1")


def test_an_address_also_has_a_limit_for_the_day(settings: Settings) -> None:
    seconds = 0.0
    own = AiGuard(clock=lambda: seconds)
    settings = limited(settings, ai_hourly_requests_per_ip=2, ai_daily_requests_per_ip=3)
    for hour in (0, 0, 1):
        seconds = hour * 3600.0
        own.admit(settings, "card", "1.1.1.1")
    seconds = 5 * 3600.0
    with pytest.raises(AnalysisRateLimitError):
        own.admit(settings, "card", "1.1.1.1")
    own.admit(settings, "card", "2.2.2.2")
    seconds = 24 * 3600.0
    own.admit(settings, "card", "1.1.1.1")


def test_answers_stuffed_with_text_never_reach_claude(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with("{}"))
    app.dependency_overrides[get_settings] = lambda: settings
    answers = [answer | {"options": ["가" * 100] * 20} for answer in movie_answers()]
    try:
        reply = TestClient(app).post(
            "/api/reports/movie/analyze", json={"theme": "movie", "answers": answers}
        )
    finally:
        app.dependency_overrides.clear()
    assert reply.status_code == 422
    assert sent == []


def test_the_list_of_addresses_does_not_grow_forever(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ai_guard, "MAX_VISITORS", 3)
    own = AiGuard()
    for number in range(10):
        own.admit(settings, "card", f"10.0.0.{number}")
    assert len(own._visits) == 3


def test_a_crowd_in_the_same_second_cannot_pass_the_budget(settings: Settings) -> None:
    own = AiGuard()
    each = cost_of(HAIKU, 0, MAX_TOKENS)
    settings = limited(settings, ai_daily_budget_usd=each * 3.5)
    passed = 0
    for _ in range(10):
        try:
            own.reserve(settings, HAIKU, "", MAX_TOKENS)
        except AnalysisRateLimitError:
            continue
        passed += 1
    assert passed == 3


def test_a_reported_answer_is_counted_at_its_real_price(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    stand_in_for_claude(monkeypatch, answer_with('{"is_known": false}'))
    provider = ClaudeAnalysisProvider(limited(settings, fan_line_model=HAIKU))
    with pytest.raises(AnalysisInvalidOutputError):
        asyncio.run(provider.write_fan_line(movie_request()))
    # The SDK gives no usage for a broken answer, so the highest price stays on the books.
    assert guard.spent_today > cost_of(HAIKU, 0, MAX_TOKENS)

    guard.clear()
    whole = '{"is_known": false, "facts": [], "drafts": [], "line": null}'
    stand_in_for_claude(monkeypatch, answer_with(whole))
    asyncio.run(provider.write_fan_line(movie_request()))
    assert guard.spent_today == pytest.approx(cost_of(HAIKU, 1, 1))


def test_a_rejected_request_costs_nothing(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    error = {"type": "error", "error": {"type": "api_error", "message": "x"}}
    stand_in_for_claude(monkeypatch, httpx2.Response(500, json=error))
    with pytest.raises(AnalysisUnavailableError):
        asyncio.run(ClaudeAnalysisProvider(settings).analyze(movie_request()))
    assert guard.spent_today == 0


def test_the_switch_stops_claude_before_anything_is_sent(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with("{}"))
    provider = ClaudeAnalysisProvider(limited(settings, ai_enabled=False))
    with pytest.raises(AnalysisNotConfiguredError):
        asyncio.run(provider.analyze(movie_request()))
    assert sent == []


def test_visitors_beyond_the_limit_get_the_rule_based_card(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with("{}"))
    app.dependency_overrides[get_settings] = lambda: limited(settings, ai_daily_budget_usd=0)
    body = {"theme": "movie", "answers": movie_answers()}
    try:
        client = TestClient(app)
        card = client.post("/api/reports/movie/analyze", json=body)
        picks = client.post("/api/reports/movie/recommendations", json=body)
        line = client.post("/api/reports/movie/fan-line", json=body)
    finally:
        app.dependency_overrides.clear()
    assert (card.status_code, picks.status_code, line.status_code) == (200, 200, 200)
    assert card.json()["generated_by"] == "fallback"
    assert card.json()["fallback_reason"] == "rate_limited"
    assert picks.json()["items"] == []
    assert line.json() == {"about": None, "line": None}
    assert sent == []


def request_from(forwarded: str | None) -> Request:
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "headers": headers, "client": ("10.0.0.1", 1)})


@pytest.mark.parametrize(
    ("forwarded", "address"),
    [
        (None, "10.0.0.1"),
        ("203.0.113.7", "203.0.113.7"),
        ("1.2.3.4, 203.0.113.7", "203.0.113.7"),  # the left entry came from the visitor
        # One connection can use any address of its /64.
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:bbbb::9", "2001:db8:1:2::/64"),
        ("2001:db8:1:3::1", "2001:db8:1:3::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),
        ("unknown", "unknown"),
    ],
)
def test_the_address_is_the_one_the_proxy_saw(forwarded: str | None, address: str) -> None:
    assert visitor_address(request_from(forwarded)) == address
