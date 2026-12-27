import asyncio
import json
from pathlib import Path
from typing import Any

import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from anthropic import AsyncAnthropic
from fastapi.testclient import TestClient

from app.api.routes.reports import get_analysis_provider
from app.core.config import Settings
from app.main import app
from app.prompts.movie import MOVIE_PROMPT
from app.prompts.music import MUSIC_PROMPT
from app.providers import claude
from app.providers.ai_errors import (
    AnalysisInvalidOutputError,
    AnalysisNotConfiguredError,
    AnalysisTimeoutError,
)
from app.providers.claude import ClaudeAnalysisProvider
from app.providers.errors import CatalogProviderUnavailableError
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogItem
from app.schemas.reports import (
    MOVIE_ROLES,
    MUSIC_ROLES,
    AnalyzeRequest,
    MovieCard,
    MovieCardReport,
    MusicCard,
    RecommendationCandidate,
    RecommendationDraft,
    RecommendationResponse,
    ReportAnswer,
    ReportResponse,
)
from app.services.fallback_report import MOVIE_AXES, MUSIC_AXES
from app.services.report_analysis import build_analysis_payload, to_report

client = TestClient(app)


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


def movie_card() -> MovieCard:
    """A card as Claude writes it, before the server adds its part."""
    return MovieCard.model_validate(
        {
            "theme": "movie",
            "score": 82,
            "character": {
                "name": "엔딩 수집가",
                "emoji": "🎞️",
                "tagline": "끝난 장면의 감정을 다시 꺼내 보는 관객이에요.",
                "keywords": ["여운", "인물", "장면"],
                "visual_id": "fox",
            },
            "one_liner": "영화가 끝난 뒤에야 마음속 상영을 시작하는 관객이에요.",
            "axes": [{"left": f"왼쪽{i}", "right": f"오른쪽{i}", "score": 50} for i in range(5)],
            "highlight": "장르보다 장면이 남기는 감정을 더 오래 바라보는 경향이 보여요.",
            "evidence": [
                {
                    "question_id": "movie_life_movie",
                    "observation": "인생 영화 선택이 중심 근거예요.",
                },
                {
                    "question_id": "movie_primary_genre",
                    "observation": "드라마 장르를 직접 골랐어요.",
                },
            ],
            "representative_title": "인생 영화",
            "palette_id": "electric_blue",
        }
    )


class FakeAnalysisProvider:
    async def analyze(self, request: AnalyzeRequest) -> ReportResponse:
        assert request.theme == "movie"
        return to_report(request, movie_card())

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        return RecommendationResponse(
            items=[
                {
                    "title": "추천 영화",
                    "creator": None,
                    "release_year": 2024,
                    "reason": "인생 영화의 여운과 연결돼요.",
                    "origin": "korea",
                    "genre": "드라마",
                    "display_title": "추천 영화",
                }
            ],
            complete=False,
            message="확인 가능한 추천만 먼저 보여드려요.",
        )


class TimeoutAnalysisProvider(FakeAnalysisProvider):
    async def analyze(self, request: AnalyzeRequest) -> MovieCardReport:
        raise AnalysisTimeoutError


def test_movie_report_route_preserves_contract() -> None:
    app.dependency_overrides[get_analysis_provider] = lambda: FakeAnalysisProvider()
    try:
        response = client.post(
            "/api/reports/movie/analyze", json={"theme": "movie", "answers": movie_answers()}
        )
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["character"]["name"] == "엔딩 수집가"
    assert len(response.json()["axes"]) == 5


class NotConfiguredAnalysisProvider:
    async def analyze(self, request: AnalyzeRequest) -> MovieCardReport:
        raise AnalysisNotConfiguredError

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        raise AnalysisNotConfiguredError


def test_analysis_timeout_returns_immediate_fallback() -> None:
    app.dependency_overrides[get_analysis_provider] = lambda: TimeoutAnalysisProvider()
    try:
        response = client.post(
            "/api/reports/movie/analyze", json={"theme": "movie", "answers": movie_answers()}
        )
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["generated_by"] == "fallback"
    assert response.json()["fallback_reason"] == "timeout"


def test_missing_key_is_reported_as_not_worth_retrying() -> None:
    app.dependency_overrides[get_analysis_provider] = lambda: NotConfiguredAnalysisProvider()
    body = {"theme": "movie", "answers": movie_answers()}
    try:
        card = client.post("/api/reports/movie/analyze", json=body)
        recommendations = client.post("/api/reports/movie/recommendations", json=body)
    finally:
        app.dependency_overrides.clear()
    assert card.json()["fallback_reason"] == "not_configured"
    assert recommendations.json()["retryable"] is False
    assert recommendations.json()["items"] == []


def test_recommendations_are_a_separate_partial_response() -> None:
    app.dependency_overrides[get_analysis_provider] = lambda: FakeAnalysisProvider()
    try:
        response = client.post(
            "/api/reports/movie/recommendations",
            json={"theme": "movie", "answers": movie_answers()},
        )
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["items"][0]["title"] == "추천 영화"
    assert response.json()["complete"] is False


def test_recommendation_draft_accepts_short_candidate_list_for_correction() -> None:
    candidate = {
        "title": "좋은 날",
        "creator": "아이유",
        "release_year": 2010,
        "reason": "맑은 보컬과 감정선이 답변 취향에 잘 맞아요.",
        "origin": "korea",
        "genre": "팝",
        "display_title": "좋은 날",
    }
    draft = RecommendationDraft.model_validate({"input_market": "korea", "candidates": [candidate]})
    assert len(draft.candidates) == 1


def test_report_request_rejects_wrong_role() -> None:
    answers = movie_answers()
    answers[0]["role"] = "wrong_role"
    response = client.post(
        "/api/reports/movie/analyze", json={"theme": "movie", "answers": answers}
    )
    assert response.status_code == 422


def test_prompt_payload_keeps_question_roles_without_duplicate_catalog_block() -> None:
    answers = movie_answers()
    answers[3]["contents"] = answers[1]["contents"]
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})
    prompt = build_analysis_payload(request)
    assert prompt.count('"provider_id": "Q1"') == 2
    assert "core_positive_preference" in prompt
    assert "recent_positive_preference" in prompt


def movie_request() -> AnalyzeRequest:
    return AnalyzeRequest.model_validate({"theme": "movie", "answers": movie_answers()})


def test_provenance_is_set_by_the_server_and_hidden_from_the_model() -> None:
    for card_type in (MovieCard, MusicCard):
        assert not {"generated_by", "fallback_reason"} & set(card_type.model_fields)
    report = to_report(movie_request(), movie_card())
    assert report.generated_by == "claude"
    assert report.fallback_reason is None


def test_numbers_that_follow_from_others_are_worked_out_by_the_server() -> None:
    """The model once wrote a word as the grade, and two shares that miss 100 cost the card."""
    assert "grade" not in MovieCard.model_fields
    assert "egen_percent" not in MusicCard.model_fields

    movie = to_report(movie_request(), movie_card())
    assert (movie.score, movie.grade) == (82, "A+")

    answers = [
        {"question_id": question_id, "role": role, "options": ["답"]}
        for question_id, role in MUSIC_ROLES.items()
    ]
    card = movie_card().model_dump(exclude={"theme", "score", "palette_id"})
    for item, question_id in zip(card["evidence"], MUSIC_ROLES, strict=False):
        item["question_id"] = question_id
    music = to_report(
        AnalyzeRequest.model_validate({"theme": "music", "answers": answers}),
        MusicCard.model_validate(
            card
            | {
                "rarity_percent": 12,
                "taste_age": 27,
                "taste_age_label": "컬러링을 고르던 나이",
                "teto_percent": 22,
                "energy_reason": "퇴근곡이 가장 조용한 곡이에요.",
                "palette_id": "silver_wave",
            }
        ),
    )
    assert (music.teto_percent, music.egen_percent) == (22, 78)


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


def answer_with_a_card() -> httpx2.Response:
    return answer_with(movie_card().model_dump_json())


def answer_that_was_cut_off() -> httpx2.Response:
    return answer_with(movie_card().model_dump_json()[:200], "max_tokens")


def test_a_card_from_claude_becomes_the_report(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with_a_card())
    report = asyncio.run(ClaudeAnalysisProvider(settings).analyze(movie_request()))
    assert (report.generated_by, report.character.name, report.grade) == (
        "claude",
        "엔딩 수집가",
        "A+",
    )
    # The model writes in this order: what it read, what it found, and only then the name.
    fields = list(sent[0]["output_config"]["format"]["schema"]["properties"])
    assert fields.index("evidence") < fields.index("highlight") < fields.index("character")


@pytest.mark.parametrize(
    ("model", "thinking"),
    [("claude-haiku-5-5", {"type": "disabled"}), ("claude-sonnet-5-6", None)],
)
def test_haiku_writes_right_away_and_sonnet_is_not_told_to(
    model: str, thinking: dict[str, str] | None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Haiku thought until the card was cut off. Sonnet 5.6 rejects a request to stop thinking."""
    settings = Settings(_env_file=None, anthropic_api_key="test-key", anthropic_model=model)
    sent = stand_in_for_claude(monkeypatch, answer_with_a_card())
    asyncio.run(ClaudeAnalysisProvider(settings).analyze(movie_request()))
    assert (sent[0]["model"], sent[0].get("thinking")) == (model, thinking)


def test_a_broken_card_is_asked_for_once_more(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = ClaudeAnalysisProvider(settings)
    sent = stand_in_for_claude(monkeypatch, answer_that_was_cut_off(), answer_with_a_card())
    assert asyncio.run(provider.analyze(movie_request())).character.name == "엔딩 수집가"
    assert len(sent) == 2

    sent = stand_in_for_claude(monkeypatch, answer_that_was_cut_off())
    with pytest.raises(AnalysisInvalidOutputError):
        asyncio.run(provider.analyze(movie_request()))
    assert len(sent) == 2


def test_the_time_limit_covers_both_tries(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The screen promises 25 seconds for the card, not for each request behind it."""
    calls: list[float] = []

    async def slow(*_: object) -> MovieCard:
        calls.append(0.06)
        await asyncio.sleep(0.06)
        raise AnalysisInvalidOutputError

    monkeypatch.setattr(claude, "TIMEOUT_SECONDS", 0.1)
    monkeypatch.setattr(ClaudeAnalysisProvider, "_ask", slow)
    with pytest.raises(AnalysisTimeoutError):
        asyncio.run(ClaudeAnalysisProvider(settings).analyze(movie_request()))
    assert len(calls) == 2


def test_the_first_suggestions_are_kept_when_better_ones_do_not_come(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two are fewer than asked for, so Claude is asked again. That answer is cut off."""
    first = draft("컨택트", "패터슨")
    sent = stand_in_for_claude(
        monkeypatch, answer_with(first.model_dump_json()), answer_that_was_cut_off()
    )
    checked: list[RecommendationDraft] = []

    async def check(_: object, __: AnalyzeRequest, suggestions: RecommendationDraft):
        checked.append(suggestions)
        return RecommendationResponse(complete=False)

    monkeypatch.setattr(ClaudeAnalysisProvider, "_verify_recommendations", check)
    asyncio.run(ClaudeAnalysisProvider(settings).recommend(movie_request()))
    assert (len(sent), checked) == (2, [first])


def test_limits_registered_for_the_earlier_card_do_not_cut_this_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first deployment guide registered both, so a server or an old .env may still hold them."""
    earlier = {"ANALYSIS_MAX_TOKENS": "1200", "ANALYSIS_TIMEOUT_SECONDS": "12"}
    for name, value in earlier.items():
        monkeypatch.setenv(name, value)
    env_file = tmp_path / ".env"
    lines = [f"{name}={value}" for name, value in earlier.items()]
    env_file.write_text("\n".join(["ANTHROPIC_API_KEY=test-key", *lines]), encoding="utf-8")
    sent = stand_in_for_claude(monkeypatch, answer_with_a_card())
    asyncio.run(ClaudeAnalysisProvider(Settings(_env_file=env_file)).analyze(movie_request()))
    assert (sent[0]["max_tokens"], sent[0]["waits_seconds"]) == (3000, 25.0)


def test_a_rejected_key_is_reported_like_a_missing_one(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    error = {"type": "error", "error": {"type": "authentication_error", "message": "invalid key"}}
    stand_in_for_claude(monkeypatch, httpx2.Response(401, json=error))
    provider = ClaudeAnalysisProvider(settings)
    for request in (provider.analyze, provider.recommend):
        with pytest.raises(AnalysisNotConfiguredError):
            asyncio.run(request(movie_request()))


def test_the_prompts_explain_every_question_and_name_the_axes_like_the_rule_card() -> None:
    for prompt, roles, axes in (
        (MOVIE_PROMPT, MOVIE_ROLES, MOVIE_AXES),
        (MUSIC_PROMPT, MUSIC_ROLES, MUSIC_AXES),
    ):
        assert [question_id for question_id in roles if f"{question_id}:" not in prompt] == []
        assert ", ".join(f"{axis.left}↔{axis.right}" for axis in axes) in prompt


def test_the_model_cannot_leave_out_what_tells_two_films_apart() -> None:
    """A field with a default is optional in the schema, and the model may skip it."""
    assert "candidates" in RecommendationDraft.model_json_schema()["required"]
    assert set(RecommendationCandidate.model_json_schema()["required"]) == set(
        RecommendationCandidate.model_fields
    )


def test_card_citing_an_unknown_question_is_rejected() -> None:
    card = movie_card()
    card.evidence[0].question_id = "movie_made_up"
    with pytest.raises(AnalysisInvalidOutputError):
        to_report(movie_request(), card)


def test_card_citing_a_skipped_question_is_rejected() -> None:
    card = movie_card()
    card.evidence[0].question_id = "movie_outside_taste"
    with pytest.raises(AnalysisInvalidOutputError):
        to_report(movie_request(), card)


def test_a_reason_for_skipping_can_be_cited() -> None:
    """`공부할 땐 음악을 안 들어요` says something about the listener, an empty answer does not."""
    assert ReportAnswer(question_id="q", role="r", skip_reason="no_music").has_content
    assert not ReportAnswer(question_id="q", role="r", skipped=True).has_content
    assert not ReportAnswer(question_id="q", role="r").has_content


def test_typed_in_title_is_accepted_and_kept_in_the_prompt() -> None:
    answers = movie_answers()
    answers[1]["contents"] = [
        {
            "provider": "manual",
            "provider_id": "manual:우리집-홈비디오",
            "item_type": "movie",
            "title": "우리집 홈비디오",
        }
    ]
    response = client.post(
        "/api/reports/movie/analyze", json={"theme": "movie", "answers": answers}
    )
    assert response.status_code == 200
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})
    assert '"provider": "manual"' in build_analysis_payload(request)


def draft(*titles: str, market: str = "global") -> RecommendationDraft:
    return RecommendationDraft.model_validate(
        {
            "input_market": market,
            "candidates": [
                {
                    "title": title,
                    "creator": "모델이 적은 감독",
                    "release_year": 2000,
                    "reason": "답변에 담긴 여운과 잘 이어져요.",
                    "origin": "global",
                    "genre": "드라마",
                    "display_title": title,
                }
                for title in titles
            ],
        }
    )


def film(item_id: str, title: str) -> CatalogItem:
    return CatalogItem(
        provider="wikidata",
        provider_id=item_id,
        item_type="movie",
        title=title,
        original_title=f"{title} (original)",
        detail="카탈로그의 감독",
        release_year=2016,
        external_url=f"https://www.wikidata.org/wiki/{item_id}",
    )


def verify(settings: Settings, suggestions: RecommendationDraft) -> RecommendationResponse:
    provider = ClaudeAnalysisProvider(settings)
    return asyncio.run(provider._verify_recommendations(movie_request(), suggestions))


def test_recommendations_use_catalog_facts_and_skip_picked_or_unknown_films(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fake_verify(self, candidates):
        found = {
            "이미 고른 영화": film("Q1", "이미 고른 영화"),  # the user picked Q1
            "인생 영화": film("Q9", "인생 영화"),  # same title as a picked film
            "컨택트": film("Q2", "컨택트"),
            "Arrival": film("Q2", "컨택트"),  # the same film suggested twice
        }
        return [found.get(candidate.titles[0]) for candidate in candidates]

    monkeypatch.setattr(WikidataMovieProvider, "verify", fake_verify)
    result = verify(
        settings, draft("이미 고른 영화", "인생 영화", "컨택트", "Arrival", "지어낸 영화")
    )
    assert [item.display_title for item in result.items] == ["컨택트"]
    assert result.items[0].creator == "카탈로그의 감독"
    assert result.items[0].release_year == 2016
    assert result.complete is False


def test_recommendations_are_not_shown_when_they_cannot_be_checked(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken_verify(self, candidates):
        raise CatalogProviderUnavailableError

    monkeypatch.setattr(WikidataMovieProvider, "verify", broken_verify)
    result = verify(settings, draft("컨택트"))
    assert result.items == []
    assert result.retryable is True
