import pytest

from app.core.hangul import is_initials_query, to_initials, to_keys
from app.providers.film_index import DATA_FILE, FilmIndex, IndexedFilm
from app.providers.matching import TitleCandidate, normalize_title


def film(
    title: str,
    year: int = 2010,
    *,
    original: str | None = None,
    directors: tuple[str, ...] = (),
    korean: bool = False,
    sitelinks: int = 10,
) -> IndexedFilm:
    return IndexedFilm(f"Q{title}{year}", title, original, year, directors, korean, sitelinks)


FILMS = [
    film("인터스텔라", 2014, original="Interstellar", directors=("크리스토퍼 놀런",), sitelinks=98),
    film("어벤져스: 엔드게임", 2019, original="Avengers: Endgame", sitelinks=90),
    film("매트릭스", 1999, original="The Matrix", sitelinks=95),
    film("엽기적인 그녀", 2001, korean=True, sitelinks=30),
    film("그녀", 2013, original="Her", sitelinks=70),
    film("그녀에게", 2002, original="Hable con ella", sitelinks=50),
    film("괴물", 2006, directors=("봉준호",), korean=True, sitelinks=55),
    film("괴물", 2023, original="怪物", directors=("고레에다 히로카즈",), sitelinks=35),
    film("라이언 킹", 1994, original="The Lion King", sitelinks=99),
    film("업", 2009, original="Up", sitelinks=90),
]
INDEX = FilmIndex(FILMS)


def titles(query: str) -> list[str]:
    return [item.title for item in INDEX.search(query, 8)]


@pytest.mark.parametrize(
    "query", ["인", "인텃", "인터ㅅ", "인터스", "인터스텔라", "interst", "INTERSTELLAR"]
)
def test_a_title_is_found_at_every_step_of_typing(query: str) -> None:
    assert titles(query)[0] == "인터스텔라"


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("어벤저스", "어벤져스: 엔드게임"),
        ("메트릭스", "매트릭스"),
        ("라이언킹", "라이언 킹"),
        ("ㅇㅌㅅㅌㄹ", "인터스텔라"),
        ("ㅇㅂㅈㅅ", "어벤져스: 엔드게임"),
        ("업", "업"),
    ],
)
def test_common_ways_to_misspell_or_shorten(query: str, expected: str) -> None:
    assert titles(query)[0] == expected


def test_whole_title_comes_before_longer_titles_and_mentions() -> None:
    assert titles("그녀") == ["그녀", "그녀에게", "엽기적인 그녀"]


def test_an_unknown_film_with_the_same_name_does_not_hide_the_famous_one() -> None:
    index = FilmIndex([*FILMS, film("엔드게임", 2009, sitelinks=12)])
    assert [item.year for item in index.search("엔드게임", 8)] == [2019, 2009]


def test_no_match_and_punctuation_only_queries_are_empty() -> None:
    assert titles("없는 영화") == []
    assert titles("!!") == []


@pytest.mark.parametrize(
    ("candidate", "year"),
    [
        (TitleCandidate(("괴물",), "고레에다 히로카즈", 2023), 2023),
        (TitleCandidate(("괴물",), None, 2006), 2006),
        (TitleCandidate(("괴물",), "봉준호"), 2006),
        (TitleCandidate(("괴물",), None, 1982), None),
        (TitleCandidate(("Her", "그녀"), "Spike Jonze", 2013), 2013),
        (TitleCandidate(("지어낸 영화",), None, 2020), None),
    ],
)
def test_find_tells_namesakes_apart(candidate: TitleCandidate, year: int | None) -> None:
    found = INDEX.find(candidate)
    assert (found.year if found else None) == year


def test_keys_split_combined_letters_the_way_they_are_typed() -> None:
    assert to_keys(normalize_title("값")) == "ㄱㅏㅂㅅ"
    assert to_keys(normalize_title("과")).startswith(to_keys(normalize_title("고")))


def test_initials_query_needs_two_consonants_and_nothing_else() -> None:
    assert to_initials("탑건 2") == "ㅌㄱ2"
    assert is_initials_query("ㅌㄱ 2")
    assert not is_initials_query("ㅌ")
    assert not is_initials_query("탑ㄱ")


@pytest.fixture(scope="module")
def shipped_index() -> FilmIndex:
    return FilmIndex.from_file(DATA_FILE)


@pytest.mark.parametrize(
    ("query", "title", "year"),
    [
        ("기생충", "기생충", 2019),
        ("인터스텔라", "인터스텔라", 2014),
        ("라라랜드", "라라랜드", 2016),
        ("겨울왕국", "겨울왕국", 2013),
        ("엔드게임", "어벤져스: 엔드게임", 2019),
        ("ㅎㅇㅈㄱㅅ", "헤어질 결심", 2022),
        ("ㅎㅇㅈ", "헤어질 결심", 2022),
        ("ㄱㅅㅊ", "기생충", 2019),
        ("그녀", "그녀", 2013),
        ("올드보이", "올드보이", 2003),
    ],
)
def test_shipped_list_answers_popular_films(
    shipped_index: FilmIndex, query: str, title: str, year: int
) -> None:
    best = shipped_index.search(query, 1)[0]
    assert (best.title, best.year) == (title, year)
