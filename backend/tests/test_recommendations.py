import asyncio
import json
import re
from collections.abc import Sequence
from typing import Any

import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from conftest import answer_with, movie_answers, movie_request, stand_in_for_claude
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.api.routes.reports import get_analysis_provider
from app.core.config import Settings
from app.main import app
from app.providers import claude
from app.providers.ai_errors import AnalysisUnavailableError
from app.providers.claude import ClaudeAnalysisProvider
from app.providers.errors import CatalogProviderUnavailableError
from app.providers.film_index import FilmIndex, IndexedFilm
from app.providers.itunes import CatalogSong, ItunesMusicProvider
from app.providers.matching import TitleCandidate
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogItem
from app.schemas.reports import (
    MUSIC_ROLES,
    AnalyzeRequest,
    ArtistDraft,
    ArtistSuggestion,
    FilmDraft,
    FilmSuggestion,
    RecommendationResponse,
    SongChoice,
    SongDraft,
)
from app.services import recommendations


def films(*titles: str, origin: str = "global") -> FilmDraft:
    """Five films as Claude names them. The titles that are not given are made up."""
    names = [*titles, *(f"지어낸 영화 {n}" for n in range(5 - len(titles)))]
    return FilmDraft.model_validate(
        {
            field: {
                "title": name,
                "creator": "모델이 적은 감독",
                "release_year": 2000,
                "reason": "답변에 담긴 여운과 잘 이어져요.",
                "origin": origin,
                "genre": "드라마",
                "display_title": name,
            }
            for field, name in zip(FilmDraft.model_fields, names, strict=True)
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


def film_catalog(monkeypatch: pytest.MonkeyPatch, **known: CatalogItem) -> None:
    async def verify(_: object, candidates: list[TitleCandidate]) -> list[CatalogItem | None]:
        return [known.get(candidate.titles[0]) for candidate in candidates]

    monkeypatch.setattr(WikidataMovieProvider, "verify", verify)


def artists(*names: str, origin: str = "korea", picked: str = "korea") -> ArtistDraft:
    """Six artists as Claude names them. `picked` holds the origins it saw in the answers."""
    names = (*names, *(f"없는 가수 {n}" for n in range(6 - len(names))))
    fields = [field for field in ArtistDraft.model_fields if field not in {"picked", "mix"}]
    return ArtistDraft.model_validate(
        {field: {"name": name, "origin": origin} for field, name in zip(fields, names, strict=True)}
        | {
            "picked": [{"name": f"고른 {one}", "origin": one} for one in picked.split()],
            "mix": "both",
        }
    )


def songs(*choices: tuple[int, str]) -> SongDraft:
    """Four songs as Claude picks them from the list, by number and title."""
    padded = [*choices, *[(0, "목록에 없는 곡")] * (4 - len(choices))]
    return SongDraft.model_validate(
        {
            field: {
                "number": number,
                "title": title,
                "reason": "퇴근길에 고른 곡들과 잘 이어져요.",
                "genre": "R&B",
            }
            for field, (number, title) in zip(SongDraft.model_fields, padded, strict=True)
        }
    )


def song_catalog(monkeypatch: pytest.MonkeyPatch, **known: list[str]) -> list[list[str]]:
    """The songs Apple has of each artist. Returns the names it was asked for."""
    asked: list[list[str]] = []

    def song(title: str, artist: str) -> CatalogSong:
        track = CatalogItem(
            provider="itunes",
            provider_id=title,
            item_type="track",
            title=title,
            # Apple writes the name the way the visitor saw it.
            subtitle={"IU": "아이유"}.get(artist, artist),
            release_year=2019,
            image_url="https://example.com/cover.jpg",
            external_url="https://music.apple.com/us/song/1",
        )
        return CatalogSong(track, "K-Pop")

    async def songs_by(_: object, names: Sequence[str]) -> dict[str, list[CatalogSong]]:
        asked.append([*names])
        return {
            name: [song(title, name) for title in known[name]] for name in names if name in known
        }

    monkeypatch.setattr(ItunesMusicProvider, "songs_by", songs_by)
    return asked


def music_request() -> AnalyzeRequest:
    picks = {
        "music_favorite_artist": ("artist", "아이유", "K-Pop"),
        "music_recent_repeat": ("track", "한숨", "이하이"),
    }
    return AnalyzeRequest.model_validate(
        {
            "theme": "music",
            "answers": [
                {
                    "question_id": question_id,
                    "role": role,
                    "contents": [
                        {
                            "provider": "itunes",
                            "provider_id": title,
                            "item_type": item_type,
                            "title": title,
                            "subtitle": subtitle,
                        }
                        for item_type, title, subtitle in [picks[question_id]]
                    ]
                    if question_id in picks
                    else [],
                    "skipped": question_id not in picks,
                }
                for question_id, role in MUSIC_ROLES.items()
            ],
        }
    )


def recommend(
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    *answers: BaseModel | httpx2.Response,
    to: AnalyzeRequest | None = None,
) -> tuple[RecommendationResponse, list[Any]]:
    """What a visitor gets when Claude gives these answers, and what Claude was sent."""
    sent = stand_in_for_claude(
        monkeypatch,
        *(
            answer_with(answer.model_dump_json()) if isinstance(answer, BaseModel) else answer
            for answer in answers
        ),
    )
    return asyncio.run(ClaudeAnalysisProvider(settings).recommend(to or movie_request())), sent


def shown(result: RecommendationResponse) -> list[str]:
    return [item.display_title for item in result.items]


def asked_of(sent: list[Any]) -> list[str]:
    return [request["messages"][0]["content"] for request in sent]


@pytest.mark.parametrize("shape", [FilmDraft, ArtistDraft, SongDraft])
def test_claude_cannot_stop_early_or_leave_a_field_out(shape: type[BaseModel]) -> None:
    """The schema of a list cannot ask for five, and Haiku stopped after three."""
    assert shape.model_json_schema()["required"] == list(shape.model_fields)
    for item in (FilmSuggestion, ArtistSuggestion, SongChoice):
        assert item.model_json_schema()["required"] == list(item.model_fields)


def test_films_come_with_the_facts_of_the_catalog(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(
        monkeypatch,
        **{
            "이미 고른 영화": film("Q1", "이미 고른 영화"),  # the user picked Q1
            "인생 영화": film("Q9", "인생 영화"),  # same title as a picked film
            "컨택트": film("Q2", "컨택트"),
            "Arrival": film("Q2", "컨택트"),  # the same film suggested twice
        },
    )
    named = films("이미 고른 영화", "인생 영화", "컨택트", "Arrival", "지어낸 영화")
    result, _ = recommend(settings, monkeypatch, named)
    assert shown(result) == ["컨택트"]
    assert (result.items[0].creator, result.items[0].release_year) == ("카탈로그의 감독", 2016)
    assert result.complete is False


def test_three_confirmed_films_need_no_second_request(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    known = {title: film(f"Q{n}", title) for n, title in enumerate(("가", "나", "다", "라"), 20)}
    film_catalog(monkeypatch, **known)
    result, sent = recommend(settings, monkeypatch, films("지어낸 영화", *known))
    assert (shown(result), result.complete, result.message) == (["가", "나", "다"], True, None)
    assert len(sent) == 1


def test_claude_is_told_which_films_to_leave_out(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Somebody who had picked ten films was offered three of them, and then the same three."""
    film_catalog(
        monkeypatch, 컨택트=film("Q2", "컨택트"), 패터슨=film("Q3", "패터슨"), 가=film("Q4", "가")
    )
    result, sent = recommend(
        settings, monkeypatch, films("컨택트", "지어낸 영화"), films("컨택트", "패터슨", "가")
    )
    assert (shown(result), result.complete) == (["컨택트", "패터슨", "가"], True)
    first, second = asked_of(sent)
    assert "- 이미 고른 영화: 인생 영화\n" in first and "지어낸 영화" not in first
    assert second.startswith(first) and "컨택트" in second and "지어낸 영화" in second


@pytest.mark.parametrize(
    ("picks", "origin", "is_shown"),
    [
        ("Q100", "global", False),
        ("Q100", "korea", True),
        ("Q200", "korea", False),
        ("Q100 Q200", "global", True),
        ("Q100 Q999", "global", True),  # nobody knows where Q999 is from
    ],
)
def test_korean_films_are_followed_by_korean_films(
    picks: str, origin: str, is_shown: bool, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    index = FilmIndex(
        IndexedFilm(item_id, item_id, None, 2000, (), is_korean, 10)
        for item_id, is_korean in (("Q100", True), ("Q200", False))
    )
    monkeypatch.setattr(recommendations, "get_film_index", lambda: index)
    film_catalog(monkeypatch, 컨택트=film("Q2", "컨택트"))
    answers = movie_answers()
    answers[1]["contents"] = [
        {"provider": "wikidata", "provider_id": pick, "item_type": "movie", "title": pick}
        for pick in picks.split()
    ]
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})
    result, _ = recommend(settings, monkeypatch, films("컨택트", origin=origin), to=request)
    assert shown(result) == (["컨택트"] if is_shown else [])


@pytest.mark.parametrize(
    ("picked", "named", "is_shown"),
    [
        ("어벤져스: 엔드게임", "어벤져스: 인피니티 워", False),
        ("범죄도시 4", "범죄도시", False),
        ("아이언맨", "아이언맨 3", False),
        ("1917", "1987", True),  # a title that is only a number has no other part
        ("괴물", "마더", True),
    ],
)
def test_other_parts_of_a_picked_film_are_not_offered(
    picked: str, named: str, is_shown: bool, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(monkeypatch, **{named: film("Q2", named)})
    answers = movie_answers()
    answers[1]["contents"] = [
        {"provider": "wikidata", "provider_id": "Q1", "item_type": "movie", "title": picked}
    ]
    request = AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})
    result, _ = recommend(settings, monkeypatch, films(named), to=request)
    assert shown(result) == ([named] if is_shown else [])


def test_what_was_confirmed_is_shown_when_nothing_better_comes(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(monkeypatch, 컨택트=film("Q2", "컨택트"))
    for later in (answer_with('{"first": {', "max_tokens"), httpx2.Response(500), films()):
        result, _ = recommend(settings, monkeypatch, films("컨택트"), later)
        assert (shown(result), result.complete, result.retryable) == (["컨택트"], False, True)


def test_the_time_limit_covers_the_catalog_as_well(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The page gives up after a while. What was confirmed by then has to reach it."""
    answers = iter([[film("Q2", "컨택트"), None, None, None, None], None])

    async def verify(_: object, __: object) -> list[CatalogItem | None]:
        if (answer := next(answers)) is None:
            await asyncio.sleep(5)
        return answer or []

    monkeypatch.setattr(WikidataMovieProvider, "verify", verify)
    monkeypatch.setattr(claude, "TIMEOUT_SECONDS", 0.5)
    result, sent = recommend(settings, monkeypatch, films("컨택트"))
    assert (shown(result), len(sent)) == (["컨택트"], 2)


def test_films_are_not_shown_when_they_cannot_be_checked(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken_verify(self, candidates):
        raise CatalogProviderUnavailableError

    monkeypatch.setattr(WikidataMovieProvider, "verify", broken_verify)
    result, sent = recommend(settings, monkeypatch, films("컨택트"))
    assert (result.items, result.retryable, len(sent)) == ([], True, 1)
    assert "확인하지 못했어요" in (result.message or "")


def test_songs_are_chosen_from_what_apple_has_of_the_artists(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = song_catalog(
        monkeypatch, 백예린=["Square", "Bunny"], 혁오=["TOMBOY"], 넬=["기억을 걷는 시간"]
    )
    choices = songs((3, "TOMBOY"), (9, "Square"), (1, "지어낸 곡"), (4, "기억을 걷는 시간"))
    result, sent = recommend(
        settings, monkeypatch, artists("백예린", "혁오", "넬"), choices, to=music_request()
    )
    assert asked == [["백예린", "혁오", "넬", "없는 가수 0", "없는 가수 1", "없는 가수 2"]]
    listed = asked_of(sent)[1].partition("<songs>")[2]
    assert "1. Square — 백예린 (2019, K-Pop)\n2. Bunny — 백예린 (2019, K-Pop)\n3. TOMBOY" in listed
    # The title counts when the number is another, and a song that is not listed is not shown.
    assert (shown(result), result.complete) == (["TOMBOY", "Square", "기억을 걷는 시간"], True)
    first = result.items[0]
    assert (first.creator, first.release_year, first.origin) == ("혁오", 2019, "korea")
    assert first.image_credit_label == "Apple iTunes"


def test_a_second_song_of_an_artist_only_fills_a_gap(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    song_catalog(monkeypatch, 백예린=["Square", "Bunny"], 혁오=["TOMBOY"], 넬=["Stay"])
    named = artists("백예린", "혁오", "넬")
    for last, expected in (
        ((4, "Stay"), ["Square", "TOMBOY", "Stay"]),
        ((1, "Square"), ["Square", "TOMBOY", "Bunny"]),
    ):
        choices = songs((1, "Square"), (2, "Bunny"), (3, "TOMBOY"), last)
        result, _ = recommend(settings, monkeypatch, named, choices, to=music_request())
        assert shown(result) == expected


def test_artists_and_songs_from_the_answers_are_not_offered_again(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The visitor picked 아이유, 이하이 and her song 한숨. Another singer may have a 한숨 too."""
    song_catalog(monkeypatch, IU=["좋은 날"], 이하이=["누구 없소"], 백예린=["한숨", "Square"])
    named = artists("IU", "이하이", "백예린")
    _, sent = recommend(settings, monkeypatch, named, songs((1, "Square")), to=music_request())
    assert asked_of(sent)[1].endswith("<songs>\n1. Square — 백예린 (2019, K-Pop)\n</songs>")


def test_the_number_tells_two_songs_of_the_same_name_apart(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    song_catalog(monkeypatch, 넬=["Stay"], 백예린=["Stay"])
    named = artists("넬", "백예린")
    result, _ = recommend(settings, monkeypatch, named, songs((2, "Stay")), to=music_request())
    assert [item.creator for item in result.items] == ["백예린"]


@pytest.mark.parametrize(
    ("picked", "origin", "is_asked"),
    [("korea", "global", False), ("global", "global", True), ("korea global", "global", True)],
)
def test_korean_artists_are_followed_by_korean_artists(
    picked: str, origin: str, is_asked: bool, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = song_catalog(monkeypatch)
    named = artists("Keane", origin=origin, picked=picked)
    result, sent = recommend(settings, monkeypatch, named, to=music_request())
    assert ("Keane" in asked[0]) is is_asked
    # There is nothing to choose from, so Claude is not asked to.
    assert (len(sent), result.items, result.retryable) == (1, [], True)


def test_songs_need_both_answers_of_claude(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    song_catalog(monkeypatch, 백예린=["Square"])
    with pytest.raises(AnalysisUnavailableError):
        recommend(
            settings, monkeypatch, artists("백예린"), httpx2.Response(500), to=music_request()
        )


def test_a_short_list_can_be_explained_from_the_outside(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(monkeypatch, 컨택트=film("Q2", "컨택트"))
    too_long = films("컨택트").model_dump()
    too_long["first"]["reason"] = "가" * 200
    broken = answer_with(json.dumps(too_long))
    stand_in_for_claude(monkeypatch, broken, answer_with(films("컨택트").model_dump_json()))
    app.dependency_overrides[get_analysis_provider] = lambda: ClaudeAnalysisProvider(settings)
    try:
        response = TestClient(app).post(
            "/api/reports/movie/recommendations",
            json={"theme": "movie", "answers": movie_answers()},
        )
    finally:
        app.dependency_overrides.clear()
    steps = re.findall(r'(\w+);dur=\d+;desc="([^"]*)"', response.headers["server-timing"])
    assert steps == [
        ("claude", "invalid first.reason.string_too_long"),
        ("claude", "1 tokens"),
        ("catalog", "5 films of the right origin, 1 found, 1 new"),
        ("claude", "1 tokens"),
        ("catalog", "5 films of the right origin, 1 found, 0 new"),
    ]
