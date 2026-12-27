import asyncio

import pytest
from fastapi.testclient import TestClient

from app.api.routes.reports import get_analysis_provider
from app.core.config import Settings
from app.main import app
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
    AnalyzeRequest,
    MovieCard,
    MovieCardReport,
    MusicCard,
    RecommendationDraft,
    RecommendationResponse,
    ReportAnswer,
)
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


def movie_report() -> MovieCardReport:
    return MovieCardReport.model_validate(
        {
            "theme": "movie",
            "score": 82,
            "grade": "A",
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
    async def analyze(self, request: AnalyzeRequest) -> MovieCardReport:
        assert request.theme == "movie"
        return movie_report()

    async def recommend(self, request: AnalyzeRequest) -> RecommendationResponse:
        return RecommendationResponse(
            items=[
                {
                    "title": "추천 영화",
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
    report = to_report(movie_request(), movie_report())
    assert report.generated_by == "claude"
    assert report.fallback_reason is None


def test_card_citing_an_unknown_question_is_rejected() -> None:
    card = movie_report()
    card.evidence[0].question_id = "movie_made_up"
    with pytest.raises(AnalysisInvalidOutputError):
        to_report(movie_request(), card)


def test_card_citing_a_skipped_question_is_rejected() -> None:
    card = movie_report()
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
