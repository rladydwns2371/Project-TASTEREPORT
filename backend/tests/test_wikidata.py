from collections import Counter

import httpx
import pytest
from conftest import run_with_transport

from app.core.config import Settings
from app.providers import wikidata
from app.providers.errors import CatalogProviderRateLimitError, CatalogProviderUnavailableError
from app.providers.film_index import FilmIndex, IndexedFilm
from app.providers.matching import TitleCandidate
from app.providers.wikidata import FilmDetail, WikidataMovieProvider


def online_provider(settings: Settings, client: httpx.AsyncClient) -> WikidataMovieProvider:
    """A provider with an empty film index, so every answer has to come from the network."""
    return WikidataMovieProvider(settings, client, FilmIndex([]))


FILMS = {
    "Q788822": {
        "itemLabel": "허",
        "koTitle": "그녀 (2013년 영화)",
        "originalTitle": "Her",
        "date": "2013-10-13T00:00:00Z",
        "directorLabel": "스파이크 존즈",
        "sitelinks": "70",
    },
    "Q483166": {
        "itemLabel": "엽기적인 그녀",
        "koTitle": "엽기적인 그녀",
        "date": "2001-07-27T00:00:00Z",
        "directorLabel": "곽재용",
        "country": "http://www.wikidata.org/entity/Q884",
        "sitelinks": "40",
    },
    "Q182218": {
        "itemLabel": "괴물",
        "koTitle": "괴물 (2006년 영화)",
        "date": "2006-05-21T00:00:00Z",
        "directorLabel": "봉준호",
        "country": "http://www.wikidata.org/entity/Q884",
        "sitelinks": "60",
    },
    "Q114": {
        "itemLabel": "괴물",
        "koTitle": "괴물 (2023년 영화)",
        "originalTitle": "怪物",
        "date": "2023-05-17T00:00:00Z",
        "directorLabel": "고레에다 히로카즈",
        "sitelinks": "35",
    },
}


def sparql_response(request: httpx.Request) -> httpx.Response:
    query = request.url.params["query"]
    bindings = [
        {"item": {"value": f"http://www.wikidata.org/entity/{item_id}"}}
        | {key: {"value": value} for key, value in film.items()}
        for item_id, film in FILMS.items()
        if f"wd:{item_id} " in query
    ]
    return httpx.Response(200, json={"results": {"bindings": bindings}})


def pages_response(titles: dict[str, str | None], **extra: object) -> httpx.Response:
    pages = [
        {"title": title, "index": index}
        | ({"pageprops": {"wikibase_item": item_id}} if item_id else {})
        for index, (title, item_id) in enumerate(titles.items())
    ]
    return httpx.Response(200, json={"query": {"pages": pages, **extra}})


def film_search_response(films: dict[str, tuple[str, str]]) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "query": {
                "pages": [
                    {
                        "title": item_id,
                        "index": index,
                        "entityterms": {"label": [label], "description": [description]},
                    }
                    for index, (item_id, (label, description)) in enumerate(films.items())
                ]
            }
        },
    )


def image_response(filename: str) -> httpx.Response:
    info = {
        "descriptionurl": f"https://commons.wikimedia.org/wiki/File:{filename}",
        "thumburl": f"https://upload.wikimedia.org/500px-{filename}",
        "extmetadata": {"LicenseShortName": {"value": "CC BY 2.0"}},
    }
    page = {"title": f"File:{filename}", "imageinfo": [info]}
    return httpx.Response(200, json={"query": {"pages": {"1": page}}})


def test_korean_search_shows_the_korean_release_title_first(settings: Settings) -> None:
    calls: Counter[str] = Counter()

    def handler(request: httpx.Request) -> httpx.Response:
        calls[request.url.host] += 1
        if request.url.host == "ko.wikipedia.org":
            return pages_response({"그녀 (2013년 영화)": "Q788822", "그녀": None})
        if request.url.host == "www.wikidata.org":
            return film_search_response({"Q483166": ("엽기적인 그녀", "2001년 대한민국의 영화")})
        return sparql_response(request)

    result = run_with_transport(
        handler, lambda client: online_provider(settings, client).search("그녀", 1)
    )
    assert [item.title for item in result.items] == ["그녀", "엽기적인 그녀"]
    assert result.items[0].subtitle == "Her"
    assert result.items[0].release_year == 2013
    # No image on either film, so Commons is not asked.
    assert calls == {"ko.wikipedia.org": 1, "www.wikidata.org": 1, "query.wikidata.org": 1}


def test_repeated_search_is_served_from_cache(settings: Settings) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if request.url.host == "query.wikidata.org":
            return sparql_response(request)
        return pages_response({"괴물 (2006년 영화)": "Q182218"})

    async def twice(client: httpx.AsyncClient) -> None:
        provider = online_provider(settings, client)
        await provider.search("괴물", 1)
        await provider.search(" 괴물 ", 1)

    run_with_transport(handler, twice)
    assert calls == 3


def test_search_survives_one_failing_source(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "ko.wikipedia.org":
            return httpx.Response(500)
        if request.url.host == "www.wikidata.org":
            return film_search_response({"Q182218": ("괴물", "2006년 영화")})
        return sparql_response(request)

    result = run_with_transport(
        handler, lambda client: online_provider(settings, client).search("괴물", 1)
    )
    assert result.items[0].detail == "봉준호"


def test_search_shows_titles_when_details_are_unavailable(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "ko.wikipedia.org":
            return pages_response({})
        if request.url.host == "www.wikidata.org":
            return film_search_response({"Q182218": ("괴물", "2006년 봉준호 감독의 영화")})
        return httpx.Response(503)

    result = run_with_transport(
        handler, lambda client: online_provider(settings, client).search("괴물", 1)
    )
    assert result.items[0].title == "괴물"
    assert result.items[0].release_year == 2006
    assert result.items[0].detail == "2006년 봉준호 감독의 영화"


@pytest.mark.parametrize(
    "failing_host", ["ko.wikipedia.org", "query.wikidata.org", "commons.wikimedia.org"]
)
def test_an_incomplete_answer_is_not_kept_for_hours(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, failing_host: str
) -> None:
    now = 0.0
    is_failing = True
    monkeypatch.setattr(wikidata._cache, "_clock", lambda: now)
    monkeypatch.setitem(
        FILMS["Q182218"], "image", "http://commons.wikimedia.org/wiki/Special:FilePath/Host.jpg"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if is_failing and request.url.host == failing_host:
            return httpx.Response(500)
        if request.url.host == "ko.wikipedia.org":
            return pages_response({"괴물 (2006년 영화)": "Q182218", "괴물 (2023년 영화)": "Q114"})
        if request.url.host == "www.wikidata.org":
            return film_search_response({"Q182218": ("괴물", "2006년 영화")})
        if request.url.host == "commons.wikimedia.org":
            return image_response("Host.jpg")
        return sparql_response(request)

    async def main(client: httpx.AsyncClient) -> list[tuple[int, str | None, bool]]:
        nonlocal now, is_failing
        provider = online_provider(settings, client)
        seen = []
        for now, is_failing in ((0.0, True), (60.0, False), (3600.0, True)):
            items = (await provider.search("괴물", 1)).items
            seen.append((len(items), items[0].detail, items[0].image_url is not None))
        return seen

    first, second, third = run_with_transport(handler, main)
    complete = (2, "봉준호", True)
    assert first != complete
    assert second == complete
    # The complete answer stays, so a later failure does not matter.
    assert third == complete


def test_rate_limit_is_remembered_instead_of_asked_again(settings: Settings) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(429, headers={"Retry-After": "14"})

    async def main(client: httpx.AsyncClient) -> list[int]:
        provider = online_provider(settings, client)
        waits = []
        for query in ("인셉션", "마션"):
            with pytest.raises(CatalogProviderRateLimitError) as caught:
                await provider.search(query, 1)
            waits.append(caught.value.retry_after)
        return waits

    assert run_with_transport(handler, main) == [14, 14]
    # The second search never reached the network.
    assert calls <= 2


def test_search_fails_only_when_every_source_fails(settings: Settings) -> None:
    with pytest.raises(CatalogProviderUnavailableError):
        run_with_transport(
            lambda _: httpx.Response(500),
            lambda client: online_provider(settings, client).search("괴물", 1),
        )


def test_verify_checks_all_suggestions_in_three_requests(settings: Settings) -> None:
    calls: Counter[str] = Counter()

    def handler(request: httpx.Request) -> httpx.Response:
        calls[request.url.host] += 1
        if request.url.host == "ko.wikipedia.org":
            assert "괴물 (2023년 영화)" in request.url.params["titles"]
            return pages_response(
                {
                    "괴물 (2023년 영화)": "Q114",
                    "그녀 (2013년 영화)": "Q788822",
                    "엽기적인 그녀": "Q483166",
                },
                redirects=[{"from": "그녀 (영화)", "to": "그녀 (2013년 영화)"}],
            )
        if request.url.host == "en.wikipedia.org":
            return pages_response({"Her (film)": "Q788822"})
        return sparql_response(request)

    candidates = [
        TitleCandidate(("괴물",), "고레에다 히로카즈", 2023),
        TitleCandidate(("Her", "그녀"), "Spike Jonze", 2013),
        TitleCandidate(("엽기적인 그녀",), "곽재용", 2001),
        TitleCandidate(("없는 영화",), "아무개", 2020),
    ]
    matches = run_with_transport(
        handler, lambda client: online_provider(settings, client).verify(candidates)
    )
    assert [match.provider_id if match else None for match in matches] == [
        "Q114",
        "Q788822",
        "Q483166",
        None,
    ]
    assert sum(calls.values()) == 3


def test_verify_rejects_a_namesake_from_another_year(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "ko.wikipedia.org":
            return pages_response({"괴물": "Q182218"})
        if request.url.host == "www.wikidata.org":
            return film_search_response({"Q182218": ("괴물", "2006년 영화")})
        return sparql_response(request)

    matches = run_with_transport(
        handler,
        lambda client: online_provider(settings, client).verify(
            [TitleCandidate(("괴물",), "고레에다 히로카즈", 2023)]
        ),
    )
    assert matches == [None]


def test_verify_prefers_the_director_to_a_close_year() -> None:
    details = {
        "Q1": FilmDetail("피아니스트", years={2002}, directors=["로만 폴란스키"], sitelinks=80),
        "Q2": FilmDetail("피아니스트", years={2001}, directors=["미하엘 하네케"], sitelinks=50),
    }
    candidate = TitleCandidate(("피아니스트",), "미하엘 하네케", 2001)
    found = WikidataMovieProvider._pick_match(candidate, ["Q1", "Q2"], details, require_title=True)
    assert found == "Q2"


def test_ranking_puts_the_exact_title_before_famous_or_korean_mentions() -> None:
    la_la_land = FilmDetail(label="라라랜드", sitelinks=100)
    korean_mention = FilmDetail(label="어떤 한국 영화", sitelinks=90, countries={"Q884"})
    obscure_exact = FilmDetail(label="라라랜드", sitelinks=2)

    def rank(detail: FilmDetail) -> int:
        return WikidataMovieProvider._rank("라라 랜드", detail, True)

    assert rank(la_la_land) > rank(obscure_exact) > rank(korean_mention)


@pytest.mark.parametrize(
    ("page_title", "expected"),
    [
        ("괴물 (2006년 영화)", "괴물"),
        ("그녀 (영화)", "그녀"),
        ("극장판 짱구는 못말려", "극장판 짱구는 못말려"),
        ("1987 (숫자)", "1987 (숫자)"),
    ],
)
def test_film_note_is_removed_from_titles(page_title: str, expected: str) -> None:
    assert WikidataMovieProvider._clean_page_title(page_title) == expected


MONSTER = IndexedFilm("Q182218", "괴물", None, 2006, ("봉준호",), True, 60)
INTERSTELLAR = IndexedFilm(
    "Q13417189", "인터스텔라", "Interstellar", 2014, ("크리스토퍼 놀런",), False, 98
)


def no_network(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"unexpected request to {request.url.host}")


def test_index_search_never_touches_the_network(settings: Settings) -> None:
    provider = WikidataMovieProvider(settings, index=FilmIndex([MONSTER, INTERSTELLAR]))
    result = provider.search_index("인터스")
    assert [(item.title, item.subtitle, item.detail) for item in result.items] == [
        ("인터스텔라", "Interstellar", "크리스토퍼 놀런")
    ]
    assert result.has_more is True
    # Consonants alone and single letters only make sense against the index.
    assert provider.search_index("ㅇㅌㅅ").has_more is False
    assert provider.search_index("괴").has_more is False
    assert provider.search_index("ㅠㅠ").has_more is False
    assert provider.search_index("괴ㅁ").has_more is False


def test_online_results_are_added_below_the_index_results(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "query.wikidata.org":
            return sparql_response(request)
        if request.url.host == "ko.wikipedia.org":
            return pages_response({"괴물 (2006년 영화)": "Q182218", "괴물 (2023년 영화)": "Q114"})
        return film_search_response({})

    result = run_with_transport(
        handler,
        lambda client: WikidataMovieProvider(settings, client, FilmIndex([MONSTER])).search(
            "괴물", 1
        ),
    )
    assert [item.provider_id for item in result.items] == ["Q182218", "Q114"]
    assert result.has_more is False


def test_verify_answers_known_films_without_a_request(settings: Settings) -> None:
    matches = run_with_transport(
        no_network,
        lambda client: WikidataMovieProvider(
            settings, client, FilmIndex([MONSTER, INTERSTELLAR])
        ).verify(
            [
                TitleCandidate(("괴물",), "봉준호", 2006),
                TitleCandidate(("Interstellar",), "Christopher Nolan", 2014),
            ],
            needed=2,
        ),
    )
    assert [match.title if match else None for match in matches] == ["괴물", "인터스텔라"]


def test_verify_keeps_known_films_when_the_network_fails(settings: Settings) -> None:
    matches = run_with_transport(
        lambda _: httpx.Response(500),
        lambda client: WikidataMovieProvider(settings, client, FilmIndex([MONSTER])).verify(
            [TitleCandidate(("괴물",), "봉준호", 2006), TitleCandidate(("컨택트",), None, 2016)]
        ),
    )
    assert [match.title if match else None for match in matches] == ["괴물", None]
