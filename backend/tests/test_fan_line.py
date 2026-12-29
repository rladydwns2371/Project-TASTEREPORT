import asyncio
import json

import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from conftest import answer_with, movie_answers, movie_request, stand_in_for_claude
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import app
from app.providers.claude import ClaudeAnalysisProvider
from app.schemas.reports import MUSIC_ROLES, AnalyzeRequest, FanLineDraft, FanLineResponse
from app.services.fan_line import build_fan_line_payload, find_favorite, usable_line

LINE = "택배가 도착하면 굳이 마침내 왔다고 말해요."


def draft(line: str | None = LINE, *, is_known: bool = True) -> FanLineDraft:
    return FanLineDraft(is_known=is_known, facts=["마침내"], drafts=[LINE], line=line)


def write(settings: Settings, request: AnalyzeRequest | None = None) -> FanLineResponse:
    provider = ClaudeAnalysisProvider(settings)
    return asyncio.run(provider.write_fan_line(request or movie_request()))


def music_request(**titles: str) -> AnalyzeRequest:
    def contents(question_id: str) -> list[dict[str, str]]:
        if question_id not in titles:
            return []
        kind = "artist" if question_id == "music_favorite_artist" else "track"
        title = titles[question_id]
        return [{"provider": "itunes", "provider_id": title, "item_type": kind, "title": title}]

    answers = [
        {"question_id": question_id, "role": role, "contents": contents(question_id)}
        for question_id, role in MUSIC_ROLES.items()
    ]
    return AnalyzeRequest.model_validate({"theme": "music", "answers": answers})


def test_the_line_is_about_the_favourite_and_comes_from_its_own_model(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with(draft().model_dump_json()))
    assert write(settings) == FanLineResponse(about="인생 영화", line=LINE)
    assert sent[0]["model"] == "claude-sonnet-5-6"
    # Sonnet 5.6 rejects a request to stop thinking.
    assert "thinking" not in sent[0]


def test_no_line_is_asked_for_unless_it_is_switched_on(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with(draft().model_dump_json()))
    assert Settings(_env_file=None).fan_line_enabled is False
    assert write(settings.model_copy(update={"fan_line_enabled": False})) == FanLineResponse()
    assert sent == []


def test_the_same_favourite_is_asked_about_once(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with(draft().model_dump_json()))
    assert write(settings) == write(settings)
    assert len(sent) == 1


def test_an_unknown_work_gets_no_line_and_is_not_asked_about_again(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    unknown = draft(None, is_known=False).model_dump_json()
    sent = stand_in_for_claude(monkeypatch, answer_with(unknown))
    assert write(settings) == write(settings) == FanLineResponse()
    assert len(sent) == 1


@pytest.mark.parametrize(
    "line",
    [
        None,
        "",
        "네.",
        "가" * 61,
        "팬의 80%는 택배를 보고 웃어요.",
        "팬 대부분은 택배를 보고 웃어요.",
    ],
)
def test_lines_that_do_not_fit_the_page_are_left_out(line: str | None) -> None:
    assert usable_line(draft(line)) is None


def test_a_line_about_something_unknown_is_left_out() -> None:
    assert usable_line(draft(is_known=False)) is None


def test_the_strongest_answer_is_the_favourite() -> None:
    both = music_request(music_favorite_artist="아이유", music_recent_repeat="Ditto")
    song = music_request(music_recent_repeat="Ditto", music_last_played="밤편지")
    assert (find_favorite(both).title, find_favorite(song).title) == ("아이유", "Ditto")
    # The last song may be a coincidence, and nobody is a fan because of it.
    assert find_favorite(music_request(music_last_played="밤편지")) is None


def test_without_a_favourite_claude_is_not_asked(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent = stand_in_for_claude(monkeypatch, answer_with(draft().model_dump_json()))
    assert write(settings, music_request()) == FanLineResponse()
    assert sent == []


def test_what_the_visitor_wrote_is_not_sent() -> None:
    answers = movie_answers()
    answers[2] |= {"user_text": "비밀 이야기", "skipped": False}
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})
    payload = build_fan_line_payload(find_favorite(request))
    assert "비밀 이야기" not in payload
    assert json.loads(payload.split("<favorite>")[-1].removesuffix("</favorite>")) == {
        "kind": "영화",
        "title": "인생 영화",
    }


def test_a_failure_leaves_the_line_out_without_an_error(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    error = {"type": "error", "error": {"type": "api_error", "message": "down"}}
    sent = stand_in_for_claude(monkeypatch, httpx2.Response(500, json=error))
    app.dependency_overrides[get_settings] = lambda: settings
    body = {"theme": "movie", "answers": movie_answers()}
    try:
        client = TestClient(app)
        responses = [client.post("/api/reports/movie/fan-line", json=body) for _ in range(2)]
        mismatch = client.post("/api/reports/music/fan-line", json=body)
    finally:
        app.dependency_overrides.clear()
    assert [(r.status_code, r.json()) for r in responses] == [
        (200, {"about": None, "line": None})
    ] * 2
    # A failure is not remembered: the next visitor may be luckier.
    assert len(sent) == 2
    assert mismatch.status_code == 422
