import asyncio
import re
from collections.abc import Sequence

import httpx2  # the HTTP library of the Anthropic SDK
import pytest
from conftest import answer_with, movie_answers, movie_request, stand_in_for_claude
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.api.routes.reports import get_analysis_provider
from app.core.config import Settings
from app.main import app
from app.providers import claude
from app.providers.ai_errors import AnalysisTimeoutError, AnalysisUnavailableError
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
    ArtistIdea,
    Choice,
    ChoiceDraft,
    FilmDraft,
    FilmIdea,
    RecommendationResponse,
)
from app.services import recommendations


def slots(shape: type[BaseModel]) -> list[str]:
    """The fields that hold one work or artist each."""
    ideas = (FilmIdea, ArtistIdea, Choice)
    return [name for name, field in shape.model_fields.items() if field.annotation in ideas]


def films(*titles: str) -> FilmDraft:
    """Ten films as Claude names them. The titles that are not given are made up."""
    names = [*titles, *(f"지어낸 영화 {n}" for n in range(10 - len(titles)))]
    return FilmDraft.model_validate(
        {"clue": "끝난 뒤에 남는 것"}
        | {
            slot: {
                "title": name,
                "display_title": name,
                "creator": "모델이 적은 감독",
                "release_year": 2000,
            }
            for slot, name in zip(slots(FilmDraft), names, strict=True)
        }
    )


def artists(*names: str, origin: str = "korea", picked: str = "korea") -> ArtistDraft:
    """Six artists as Claude names them. `picked` holds the origins it saw in the answers."""
    names = (*names, *(f"없는 가수 {n}" for n in range(6 - len(names))))
    return ArtistDraft.model_validate(
        {"picked": [{"name": f"고른 {one}", "origin": one} for one in picked.split()]}
        | {"mix": "both"}
        | {
            slot: {"name": name, "origin": origin}
            for slot, name in zip(slots(ArtistDraft), names, strict=True)
        }
    )


def choices(*picks: str | tuple[int, str]) -> ChoiceDraft:
    """Four works as Claude chooses them from the list, by title or by number and title."""
    padded = [*picks, *["목록에 없는 작품"] * (4 - len(picks))]
    return ChoiceDraft.model_validate(
        {
            slot: {
                "number": pick[0] if isinstance(pick, tuple) else 0,
                "title": pick[1] if isinstance(pick, tuple) else pick,
                "reason": "답변에 담긴 여운과 잘 이어져요.",
                "genre": "드라마",
            }
            for slot, pick in zip(slots(ChoiceDraft), padded, strict=True)
        }
    )


def film(item_id: str, title: str) -> CatalogItem:
    return CatalogItem(
        provider="wikidata",
        provider_id=item_id,
        item_type="movie",
        title=title,
        original_title=f"{title} (original)",
        detail=f"{title}의 감독",
        release_year=2016,
        external_url=f"https://www.wikidata.org/wiki/{item_id}",
    )


def film_catalog(monkeypatch: pytest.MonkeyPatch, **known: CatalogItem) -> None:
    async def verify(_: object, candidates: list[TitleCandidate]) -> list[CatalogItem | None]:
        return [known.get(candidate.titles[0]) for candidate in candidates]

    monkeypatch.setattr(WikidataMovieProvider, "verify", verify)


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


def movie_request_with(*picks: tuple[str, str]) -> AnalyzeRequest:
    answers = movie_answers()
    answers[1]["contents"] = [
        {"provider": "wikidata", "provider_id": item_id, "item_type": "movie", "title": title}
        for item_id, title in picks
    ]
    return AnalyzeRequest.model_validate({"theme": "movie", "answers": answers})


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
) -> tuple[RecommendationResponse, list[str]]:
    """What a visitor gets when Claude gives these answers, and what Claude was asked."""
    sent = stand_in_for_claude(
        monkeypatch,
        *(
            answer_with(answer.model_dump_json()) if isinstance(answer, BaseModel) else answer
            for answer in answers
        ),
    )
    result = asyncio.run(ClaudeAnalysisProvider(settings).recommend(to or movie_request()))
    return result, [request["messages"][0]["content"] for request in sent]


def shown(result: RecommendationResponse) -> list[str]:
    return [item.display_title for item in result.items]


def listed(content: str) -> list[str]:
    """The works that Claude could choose from."""
    return re.findall(r"^\d+\. (.+) — ", content.partition("<works>")[2], re.MULTILINE)


def test_claude_cannot_stop_early_or_leave_a_field_out() -> None:
    """The schema of a list cannot ask for five films, and Haiku stopped after three."""
    for shape in (FilmDraft, FilmIdea, ArtistDraft, ArtistIdea, ChoiceDraft, Choice):
        assert shape.model_json_schema()["required"] == list(shape.model_fields)


def test_claude_chooses_from_films_that_exist_and_are_new(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(
        monkeypatch,
        **{
            "이미 고른 영화": film("Q1", "이미 고른 영화"),  # the visitor picked Q1
            "인생 영화": film("Q9", "인생 영화"),  # same title as a picked film
            "Arrival": film("Q2", "컨택트"),
            "컨택트": film("Q2", "컨택트"),  # the same film named twice
            "패터슨": film("Q3", "패터슨"),
            "마더": film("Q4", "마더"),
        },
    )
    named = films(
        "이미 고른 영화", "인생 영화", "Arrival", "컨택트", "패터슨", "마더", "지어낸 영화"
    )
    result, asked = recommend(settings, monkeypatch, named, choices("마더", "인생 영화", "컨택트"))
    assert "1. 컨택트 — 컨택트의 감독 (2016)\n2. 패터슨 — 패터슨의 감독 (2016)\n3. 마더" in asked[1]
    # What is not on the list is not shown, whatever Claude says.
    assert (shown(result), result.complete) == (["마더", "컨택트"], False)
    assert (result.items[0].creator, result.items[0].release_year) == ("마더의 감독", 2016)
    assert result.items[0].title == "마더 (original)"


def test_one_odd_entry_does_not_cost_the_others(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Haiku once left the Korean title of the eighth film empty, and all ten were asked for again."""
    known = {title: film(f"Q{n}", title) for n, title in enumerate(("가", "나", "다", "라"), 20)}
    film_catalog(monkeypatch, **known)
    named = films(*known)
    named.first.display_title, named.second.release_year = "", 0
    named.tenth.title = named.tenth.display_title = " "
    picks = choices(*known)
    picks.first.reason, picks.second.genre = "", "장르" * 30
    result, asked = recommend(settings, monkeypatch, named, picks)
    assert listed(asked[1]) == ["가", "나", "다", "라"]
    assert (shown(result), len(asked)) == (["다", "라"], 2)


def test_claude_is_asked_for_more_when_too_few_films_are_left(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Of the films it named, many were the ones that the visitor had picked."""
    known = {title: film(f"Q{n}", title) for n, title in enumerate(("가", "나", "다", "라"), 20)}
    film_catalog(monkeypatch, **known)
    result, asked = recommend(
        settings, monkeypatch, films("가"), films("가", "나", "다", "라"), choices("라", "나", "가")
    )
    assert (shown(result), result.complete, result.message) == (["라", "나", "가"], True, None)
    first, second, last = asked
    assert first.endswith("빼고 적습니다: 인생 영화")
    assert "인생 영화, 가, 지어낸 영화 0, 지어낸 영화 1" in second
    assert listed(last) == ["가", "나", "다", "라"]


@pytest.mark.parametrize(
    ("picks", "expected"),
    [
        ("Q100", ["한국 영화"]),
        ("Q200", ["해외 영화"]),
        ("Q100 Q200", ["한국 영화", "해외 영화"]),
        ("Q100 Q999", ["한국 영화", "해외 영화"]),  # nobody knows where Q999 is from
    ],
)
def test_korean_films_are_followed_by_korean_films(
    picks: str, expected: list[str], settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    index = FilmIndex(
        IndexedFilm(item_id, item_id, None, 2000, (), is_korean, 10)
        for item_id, is_korean in (("Q100", True), ("Q200", False), ("Q300", True), ("Q400", False))
    )
    monkeypatch.setattr(recommendations, "get_film_index", lambda: index)
    known = {"한국 영화": film("Q300", "한국 영화"), "해외 영화": film("Q400", "해외 영화")}
    film_catalog(monkeypatch, **known)
    named = films(*known)
    request = movie_request_with(*((pick, pick) for pick in picks.split()))
    result, asked = recommend(settings, monkeypatch, named, named, choices(*known), to=request)
    assert listed(asked[-1]) == shown(result) == expected
    origins = {"한국 영화": "korea", "해외 영화": "global"}
    assert [item.origin for item in result.items] == [origins[title] for title in expected]


@pytest.mark.parametrize(
    ("picked", "named", "is_listed"),
    [
        ("어벤져스: 엔드게임", "어벤져스: 인피니티 워", False),
        ("범죄도시 4", "범죄도시", False),
        ("아이언맨", "아이언맨 3", False),
        ("1917", "1987", True),  # a title that is only a number has no other part
        ("괴물", "마더", True),
    ],
)
def test_other_parts_of_a_picked_film_are_not_offered(
    picked: str, named: str, is_listed: bool, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    film_catalog(monkeypatch, **{named: film("Q2", named), "패터슨": film("Q3", "패터슨")})
    names = films(named, "패터슨")
    request = movie_request_with(("Q1", picked))
    _, asked = recommend(settings, monkeypatch, names, names, choices(), to=request)
    assert listed(asked[-1]) == ([named, "패터슨"] if is_listed else ["패터슨"])


def test_nothing_is_shown_when_the_catalog_does_not_answer(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken_verify(self, candidates):
        raise CatalogProviderUnavailableError

    monkeypatch.setattr(WikidataMovieProvider, "verify", broken_verify)
    result, asked = recommend(settings, monkeypatch, films("컨택트"))
    assert (result.items, result.retryable, len(asked)) == ([], True, 1)
    assert "확인하지 못했어요" in (result.message or "")


def test_the_time_limit_covers_the_catalog_as_well(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The page gives up after a while, so an answer after that reaches nobody."""

    async def slow_verify(self, candidates):
        await asyncio.sleep(5)

    monkeypatch.setattr(WikidataMovieProvider, "verify", slow_verify)
    monkeypatch.setattr(claude, "TIMEOUT_SECONDS", 0.5)
    with pytest.raises(AnalysisTimeoutError):
        recommend(settings, monkeypatch, films("컨택트"))


def test_songs_are_chosen_from_what_apple_has_of_the_artists(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    names = song_catalog(monkeypatch, 백예린=["Square", "Bunny"], 혁오=["TOMBOY"], 넬=["Stay"])
    picks = choices((3, "TOMBOY"), (9, "Square"), (1, "지어낸 곡"), (4, "Stay"))
    result, asked = recommend(
        settings, monkeypatch, artists("백예린", "혁오", "넬"), picks, to=music_request()
    )
    assert names == [["백예린", "혁오", "넬", "없는 가수 0", "없는 가수 1", "없는 가수 2"]]
    assert (
        "1. Square — 백예린 (2019, K-Pop)\n2. Bunny — 백예린 (2019, K-Pop)\n3. TOMBOY" in asked[1]
    )
    # The title counts when the number is another.
    assert (shown(result), result.complete) == (["TOMBOY", "Square", "Stay"], True)
    first = result.items[0]
    assert (first.creator, first.release_year, first.origin) == ("혁오", 2019, "korea")
    assert first.image_credit_label == "Apple iTunes"


def test_a_second_song_of_an_artist_only_fills_a_gap(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    song_catalog(monkeypatch, 백예린=["Square", "Bunny"], 혁오=["TOMBOY"], 넬=["Stay"])
    named = artists("백예린", "혁오", "넬")
    for last, expected in (
        ("Stay", ["Square", "TOMBOY", "Stay"]),
        ("Square", ["Square", "TOMBOY", "Bunny"]),
    ):
        picks = choices("Square", "Bunny", "TOMBOY", last)
        result, _ = recommend(settings, monkeypatch, named, picks, to=music_request())
        assert shown(result) == expected


def test_a_reason_that_mistakes_the_reader_only_fills_a_gap(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The visitor picked 아이유, and was called by her name."""
    song_catalog(monkeypatch, 백예린=["Square"], 혁오=["TOMBOY"], 넬=["Stay"], 자우림=["샤이닝"])
    named = artists("백예린", "혁오", "넬", "자우림")
    for reason, expected in (
        ("아이유님이 목소리를 고르셨으니 잘 맞아요.", ["TOMBOY", "Stay", "샤이닝"]),
        ("멜로디를 중요하게 보는 이 사람과 닿아 있어요.", ["TOMBOY", "Stay", "샤이닝"]),
        ("아이유님의 목소리를 좋아하신다니 잘 맞아요.", ["Square", "TOMBOY", "Stay"]),
    ):
        picks = choices("Square", "TOMBOY", "Stay", "샤이닝")
        picks.first.reason = reason
        result, _ = recommend(settings, monkeypatch, named, picks, to=music_request())
        assert shown(result) == expected

    picks = choices("Square", "TOMBOY", "Stay")
    picks.first.reason = "아이유님이 목소리를 고르셨으니 잘 맞아요."
    result, _ = recommend(settings, monkeypatch, named, picks, to=music_request())
    assert shown(result) == ["TOMBOY", "Stay", "Square"]


def test_artists_and_songs_from_the_answers_are_not_offered_again(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The visitor picked 아이유, 이하이 and her song 한숨. Another singer may have a 한숨 too."""
    song_catalog(monkeypatch, IU=["좋은 날"], 이하이=["누구 없소"], 백예린=["한숨", "Square"])
    named = artists("IU", "이하이", "백예린")
    _, asked = recommend(settings, monkeypatch, named, choices("Square"), to=music_request())
    assert listed(asked[1]) == ["Square"]
    # The visitor chose 아이유. That she is K-Pop is only what Apple says.
    assert "아이유" in asked[0] and "K-Pop" not in asked[0]


def test_the_number_tells_two_songs_of_the_same_name_apart(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    song_catalog(monkeypatch, 넬=["Stay"], 백예린=["Stay"])
    named = artists("넬", "백예린")
    result, _ = recommend(settings, monkeypatch, named, choices((2, "Stay")), to=music_request())
    assert [item.creator for item in result.items] == ["백예린"]


@pytest.mark.parametrize(
    ("picked", "origin", "is_asked"),
    [("korea", "global", False), ("global", "global", True), ("korea global", "global", True)],
)
def test_korean_artists_are_followed_by_korean_artists(
    picked: str, origin: str, is_asked: bool, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    names = song_catalog(monkeypatch)
    named = artists("Keane", origin=origin, picked=picked)
    result, asked = recommend(settings, monkeypatch, named, to=music_request())
    assert ("Keane" in names[0]) is is_asked
    # There is nothing to choose from, so Claude is not asked to.
    assert (len(asked), result.items, result.retryable) == (1, [], True)


def test_works_without_a_reason_are_not_shown(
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
    known = {title: film(f"Q{n}", title) for n, title in enumerate(("가", "나", "다"), 20)}
    film_catalog(monkeypatch, **known)
    stand_in_for_claude(
        monkeypatch,
        answer_with(films("가").model_dump_json()[:200], "max_tokens"),
        answer_with(films("가").model_dump_json()),
        answer_with(films("나", "다").model_dump_json()),
        answer_with(choices("가").model_dump_json()),
    )
    app.dependency_overrides[get_analysis_provider] = lambda: ClaudeAnalysisProvider(settings)
    try:
        response = TestClient(app).post(
            "/api/reports/movie/recommendations",
            json={"theme": "movie", "answers": movie_answers()},
        )
    finally:
        app.dependency_overrides.clear()
    assert len(response.json()["items"]) == 1
    steps = re.findall(r'(\w+);dur=\d+;desc="([^"]*)"', response.headers["server-timing"])
    assert steps == [
        ("claude", "invalid json_invalid"),
        ("claude", "1 tokens"),
        ("catalog", "1 of 10 films found, 1 to choose from"),
        ("claude", "1 tokens"),
        ("catalog", "2 of 10 films found, 3 to choose from"),
        ("claude", "1 tokens"),
    ]
