from collections import Counter

import httpx
import pytest
from conftest import run_with_transport

from app.core.config import Settings
from app.providers.errors import CatalogProviderRateLimitError
from app.providers.itunes import ItunesMusicProvider
from app.providers.matching import TitleCandidate

THROUGH_THE_NIGHT = {
    "artistId": 1,
    "trackId": 101,
    "trackName": "Through the Night",
    "artistName": "IU",
    "collectionName": "Palette",
    "releaseDate": "2017-03-24T12:00:00Z",
    "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg",
    "trackViewUrl": "https://music.apple.com/us/song/101",
}
GOOD_DAY = {**THROUGH_THE_NIGHT, "trackId": 102, "trackName": "Good Day", "collectionName": "Real"}
KOREAN = {
    101: {**THROUGH_THE_NIGHT, "trackName": "밤편지", "artistName": "아이유"},
    102: {**GOOD_DAY, "trackName": "좋은 날", "artistName": "아이유"},
}


def results(*rows: object) -> httpx.Response:
    return httpx.Response(200, json={"resultCount": len(rows), "results": list(rows)})


def korean_store(request: httpx.Request) -> httpx.Response:
    assert request.url.params["country"] == "KR"
    ids = [int(value) for value in request.url.params["id"].split(",")]
    return results(*(KOREAN[track_id] for track_id in ids if track_id in KOREAN))


def test_track_search_uses_korean_titles_and_large_covers(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/lookup":
            return korean_store(request)
        assert request.url.params["country"] == "US"
        return results(THROUGH_THE_NIGHT)

    result = run_with_transport(
        handler,
        lambda client: ItunesMusicProvider(settings, client).search("밤편지", "track", 15),
    )
    track = result.items[0]
    assert (track.title, track.original_title, track.subtitle) == (
        "밤편지",
        "Through the Night",
        "아이유",
    )
    assert track.release_year == 2017
    assert str(track.image_url).endswith("/600x600bb.jpg")


def test_track_search_keeps_original_names_when_the_korean_lookup_fails(
    settings: Settings,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500) if request.url.path == "/lookup" else results(GOOD_DAY)

    result = run_with_transport(
        handler,
        lambda client: ItunesMusicProvider(settings, client).search("좋은 날", "track", 15),
    )
    assert result.items[0].title == "Good Day"
    assert result.items[0].original_title is None


def test_artist_search_adds_a_song_so_namesakes_can_be_told_apart(settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/lookup":
            return korean_store(request)
        if request.url.params["entity"] == "musicArtist":
            return results(
                {"artistId": 9, "artistName": "I.U.", "primaryGenreName": "팝"},
                {"artistId": 1, "artistName": "Iu", "primaryGenreName": "K-Pop"},
            )
        return results(THROUGH_THE_NIGHT, GOOD_DAY)

    result = run_with_transport(
        handler,
        lambda client: ItunesMusicProvider(settings, client).search("아이유", "artist", 15),
    )
    first, second = result.items
    assert (first.title, first.original_title, first.detail) == ("아이유", "Iu", "밤편지")
    assert first.image_url is not None
    assert (second.title, second.detail) == ("I.U.", None)


def test_joint_release_does_not_rename_the_artist(settings: Settings) -> None:
    joint = {**THROUGH_THE_NIGHT, "artistName": "IU & SUGA"}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/lookup":
            return results({**joint, "artistName": "아이유 & SUGA"})
        if request.url.params["entity"] == "musicArtist":
            return results({"artistId": 1, "artistName": "IU", "primaryGenreName": "K-Pop"})
        return results(joint)

    result = run_with_transport(
        handler, lambda client: ItunesMusicProvider(settings, client).search("IU", "artist", 15)
    )
    assert result.items[0].title == "IU"


def test_verify_needs_both_the_title_and_the_artist(settings: Settings) -> None:
    calls: Counter[str] = Counter()

    def handler(request: httpx.Request) -> httpx.Response:
        calls[request.url.path] += 1
        if request.url.path == "/lookup":
            return korean_store(request)
        return results(THROUGH_THE_NIGHT, GOOD_DAY)

    matches = run_with_transport(
        handler,
        lambda client: ItunesMusicProvider(settings, client).verify(
            [
                TitleCandidate(("좋은 날",), "아이유"),
                TitleCandidate(("밤편지",), "윤하"),
                TitleCandidate(("없는 노래",), "아이유"),
            ]
        ),
    )
    assert [match.title if match else None for match in matches] == ["좋은 날", None, None]
    # One search per song, but a single lookup for all Korean names.
    assert calls == {"/search": 3, "/lookup": 1}


def test_korean_title_is_borrowed_from_another_release_of_the_song(settings: Settings) -> None:
    original = {
        **GOOD_DAY,
        "trackId": 201,
        "trackName": "Time of Our Life",
        "artistName": "DAY6",
    }
    cover = {**original, "trackId": 202, "artistName": "EJel"}
    unrelated = {**original, "trackId": 203, "trackName": "Zombie"}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/lookup":  # the Korean store only knows the cover
            return results({**cover, "trackName": "한 페이지가 될 수 있게", "artistName": "이젤"})
        return results(original, cover, unrelated)

    async def main(client: httpx.AsyncClient) -> tuple[list[str], list[str | None], str | None]:
        provider = ItunesMusicProvider(settings, client)
        found = await provider.search("한 페이지가 될 수 있게 DAY6", "track", 15)
        matches = await provider.verify([TitleCandidate(("한 페이지가 될 수 있게",), "DAY6")])
        other = await provider.search("Time of Our Life", "track", 15)
        return (
            [item.title for item in found.items],
            [match.provider_id if match else None for match in matches],
            other.items[0].title,
        )

    titles, matched_ids, title_for_english_query = run_with_transport(handler, main)
    assert titles == ["한 페이지가 될 수 있게", "한 페이지가 될 수 있게", "Zombie"]
    assert matched_ids == ["201"]
    # Nothing in this query confirms the Korean title, so the catalog's own title stays.
    assert title_for_english_query == "Time of Our Life"


@pytest.mark.parametrize("status", [403, 429])
def test_both_block_statuses_are_rate_limits(settings: Settings, status: int) -> None:
    with pytest.raises(CatalogProviderRateLimitError) as caught:
        run_with_transport(
            lambda _: httpx.Response(status),
            lambda client: ItunesMusicProvider(settings, client).search("윤하", "track", 15),
        )
    assert caught.value.retry_after == 20


@pytest.mark.parametrize(
    ("track", "artist", "album"),
    [
        ("Mr. Brightside", "The Killers", "Hot Fuss"),
        ("One More Time", "Daft Punk", "Discovery"),
        ("Piano Man", "Billy Joel", "Piano Man"),
        ("Mr. Chu", "Apink", "Pink Blossom - EP"),
        ("디스커버리", "누군가", "디스커버리"),
        ("Ordinary Confession", "LEE Mujin", "Ordinary Confession - Single"),
    ],
)
def test_filter_keeps_real_songs(track: str, artist: str, album: str) -> None:
    raw = {"trackName": track, "artistName": artist, "collectionName": album}
    assert not ItunesMusicProvider._is_obvious_non_original(raw)


@pytest.mark.parametrize(
    ("track", "artist", "album"),
    [
        ("잠깐 시간 될까", "PRUJI M", "K-POP PIANO 10"),
        ("잠깐 시간 될까 (97050)", "KY Noraebang", "Pleasant Rock Music MR"),
        ("사건의 지평선", "뮤직마루", "엠알 베스트 콜렉션 2022, Vol. 14"),
        ("Ditto (Cover)", "Someone", "Ditto - Single"),
        ("좋은 날 (Inst.)", "아이유", "Real"),
        ("밤편지 (Piano Ver.)", "연주자", "밤편지"),
    ],
)
def test_filter_drops_backing_tracks_and_covers(track: str, artist: str, album: str) -> None:
    raw = {"trackName": track, "artistName": artist, "collectionName": album}
    assert ItunesMusicProvider._is_obvious_non_original(raw)
