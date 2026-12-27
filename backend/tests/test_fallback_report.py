"""The fallback card is the last thing standing when the AI fails, so it must never fail itself."""

import itertools

import pytest

from app.schemas.reports import (
    MOVIE_ROLES,
    MUSIC_ROLES,
    AnalyzeRequest,
    MovieCardReport,
    MusicCardReport,
)
from app.services import fallback_report
from app.services.fallback_report import build_fallback_report

# The exact options of the questionnaires in `.ai/PRODUCT.md`.
MOVIE_GENRES = [
    "드라마",
    "코미디",
    "로맨스",
    "액션",
    "스릴러·미스터리",
    "범죄",
    "SF",
    "판타지",
    "공포",
    "애니메이션",
    "다큐멘터리",
    "기타 · 좋아하는 장르가 여기에 없어요",
]
MUSIC_GENRES = [
    "발라드",
    "팝",
    "힙합·랩",
    "R&B·소울",
    "록",
    "댄스·일렉트로닉",
    "재즈",
    "클래식",
    "포크·어쿠스틱",
    "트로트",
    "기타",
    "장르를 잘 모르겠어요",
]
CONTEXTS = [
    "이동할 때",
    "공부·작업할 때",
    "운동할 때",
    "집안일 할 때",
    "혼자 쉴 때",
    "잠들기 전",
    "친구들과 있을 때",
    "음악에만 집중할 때",
    "기타",
    "그때그때 달라요",
]
PRIORITIES = [
    "가사",
    "목소리·음색",
    "멜로디",
    "비트·리듬",
    "악기·사운드",
    "전체적인 분위기",
    "유행·화제성",
    "익숙함",
    "기타",
    "그냥 좋으면 들어요",
]
LONG_TITLE = "아주 긴 제목 " * 28


def request(theme: str, **given: dict[str, object]) -> AnalyzeRequest:
    roles = MOVIE_ROLES if theme == "movie" else MUSIC_ROLES
    return AnalyzeRequest.model_validate(
        {
            "theme": theme,
            "answers": [
                {"question_id": key, "role": role, "skipped": key not in given} | given.get(key, {})
                for key, role in roles.items()
            ],
        }
    )


def track(title: str, artist: str = "아이유", year: int | None = None) -> dict[str, object]:
    return {
        "provider": "itunes",
        "provider_id": title[:20],
        "item_type": "track",
        "title": title[:200],
        "subtitle": artist,
        "release_year": year,
    }


def movie(title: str) -> dict[str, object]:
    return {
        "provider": "wikidata",
        "provider_id": "Q1",
        "item_type": "movie",
        "title": title[:200],
    }


def movie_card(genres: list[str], title: str | None = "인터스텔라") -> MovieCardReport:
    given: dict[str, dict[str, object]] = {"movie_primary_genre": {"options": genres}}
    if title:
        given["movie_life_movie"] = {"contents": [movie(title)]}
        given["movie_outside_taste"] = {"contents": [movie(title)]}
    report = build_fallback_report(request("movie", **given))
    assert isinstance(report, MovieCardReport)
    return report


def music_card(
    genres: list[str], contexts: list[str], priorities: list[str], tracks: list[dict[str, object]]
) -> MusicCardReport:
    report = build_fallback_report(
        request(
            "music",
            music_primary_genre={"options": genres},
            music_primary_context={"options": contexts},
            music_decisive_element={"options": priorities},
            music_recent_repeat={"contents": tracks},
        ),
        "timeout",
        current_year=2026,
    )
    assert isinstance(report, MusicCardReport)
    return report


@pytest.mark.parametrize("title", ["인터스텔라", LONG_TITLE, "A", None])
def test_movie_card_is_valid_for_every_genre_pair(title: str | None) -> None:
    for pair in itertools.combinations_with_replacement(MOVIE_GENRES, 2):
        movie_card(list(dict.fromkeys(pair)), title)
    movie_card(MOVIE_GENRES, title)


@pytest.mark.parametrize("title", ["밤편지", LONG_TITLE])
def test_music_card_is_valid_for_every_option(title: str) -> None:
    for genre, context, priority in itertools.product(
        [*MUSIC_GENRES, "기타: " + "아주 긴 직접 입력 " * 8], CONTEXTS, PRIORITIES
    ):
        card = music_card([genre], [context], [priority], [track(title)])
        assert card.teto_percent + card.egen_percent == 100


def test_unanswered_music_survey_still_gets_a_card() -> None:
    assert music_card([], [], [], []).generated_by == "fallback"


def test_every_character_can_be_reached_by_real_answers() -> None:
    movie_names = {
        movie_card(list(genres)).character.name
        for size in (1, 2, 3)
        for genres in itertools.combinations(MOVIE_GENRES, size)
    }
    assert movie_names == {item.name for item in fallback_report.MOVIE_ARCHETYPES}

    music_names = {
        music_card([genre], [context], [priority], []).character.name
        for genre, context, priority in itertools.product(MUSIC_GENRES, CONTEXTS, PRIORITIES)
    }
    assert music_names == {item.name for item in fallback_report.MUSIC_ARCHETYPES}


def test_different_answers_give_different_cards() -> None:
    action, romance = movie_card(["액션"]), movie_card(["로맨스"])
    assert action.character.name != romance.character.name
    assert action.axes[0].score < 30
    assert romance.axes[0].score > 70


def test_sentences_quote_titles_instead_of_guessing_particles() -> None:
    evidence = movie_card(["드라마"], "인터스텔라").evidence[0].observation
    assert evidence == "‘인터스텔라’ 한 편을 인생 영화로 골랐어요."


def test_taste_age_follows_the_release_years() -> None:
    def age(*years: int | None) -> int:
        tracks = [track(f"곡 {index}", year=year) for index, year in enumerate(years)]
        return music_card(["팝"], ["이동할 때"], ["가사"], tracks).taste_age

    assert age(2026, 2025, 2026) == 19
    assert age(2009, 2010, 2011) == 35
    assert age(1985) == 60
    assert age(None) == 24


def test_repeated_artist_moves_the_card_towards_consistent() -> None:
    same = music_card(["팝"], ["이동할 때"], ["가사"], [track(str(i), "아이유") for i in range(3)])
    varied = music_card(
        ["팝"], ["이동할 때"], ["가사"], [track(str(i), f"가수 {i}") for i in range(3)]
    )
    assert same.axes[3].score < varied.axes[3].score


def test_the_words_of_the_visitor_stand_in_for_the_other_option() -> None:
    films = build_fallback_report(
        request("movie", movie_primary_genre={"options": [MOVIE_GENRES[-1]], "user_text": "뮤지컬"})
    )
    assert films.evidence[1].observation == "좋아하는 장르로 ‘뮤지컬’ 쪽을 직접 골랐어요."
    assert films.character.keywords[0] == "뮤지컬"

    songs = build_fallback_report(
        request(
            "music",
            music_primary_genre={"options": ["기타"], "user_text": "시티팝"},
            music_decisive_element={"options": ["기타"], "user_text": "뮤직비디오"},
        )
    )
    assert "‘뮤직비디오’" in songs.evidence[1].observation
    assert songs.character.keywords[0] == "시티팝"


def test_the_other_option_is_never_quoted_without_words() -> None:
    films = movie_card([MOVIE_GENRES[-1]], None)
    songs = music_card(["기타"], ["기타"], ["기타"], [])
    named = music_card(["기타"], ["기타"], ["기타", "가사"], [])
    for card in (films, songs, named):
        assert "기타" not in card.model_dump_json()
        assert "비워 두었어요" not in card.evidence[1].observation
    assert "‘가사’" in named.evidence[1].observation
