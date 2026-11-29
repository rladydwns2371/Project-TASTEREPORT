from fastapi.testclient import TestClient

from app.api.routes.reports import get_analysis_provider
from app.main import app
from app.providers.ai_errors import AnalysisTimeoutError
from app.schemas.reports import (
    AnalyzeRequest,
    MovieCardReport,
    RecommendationDraft,
    RecommendationResponse,
)
from app.services.report_analysis import build_analysis_payload, validate_report_domain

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
    draft = RecommendationDraft.model_validate(
        {"input_market": "korea", "candidates": [candidate]}
    )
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


def test_validated_ai_report_always_has_claude_provenance() -> None:
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": movie_answers()})
    report = movie_report()
    report.generated_by = "fallback"
    validated = validate_report_domain(request, report)
    assert validated.generated_by == "claude"
