import httpx
import pytest
from conftest import run_with_transport

from app.core.config import Settings
from app.providers import itunes
from app.providers.errors import CatalogProviderRateLimitError, CatalogProviderUnavailableError
from app.providers.itunes import ItunesMusicProvider, MusicEntity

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
    # Apple lends its covers to promote its store, not to a quiz.
    assert track.image_url is None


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
    assert (second.title, second.detail) == ("I.U.", None)


@pytest.mark.parametrize(
    ("entity", "failing"), [("track", "lookup"), ("artist", "lookup"), ("artist", "song")]
)
def test_an_incomplete_answer_is_not_kept_for_an_hour(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, entity: MusicEntity, failing: str
) -> None:
    now = 0.0
    is_failing = True
    monkeypatch.setattr(itunes._cache, "_clock", lambda: now)

    def handler(request: httpx.Request) -> httpx.Response:
        is_lookup = request.url.path == "/lookup"
        kind = "lookup" if is_lookup else request.url.params["entity"]
        if is_failing and kind == failing:
            return httpx.Response(500)
        if is_lookup:
            return korean_store(request)
        if kind == "musicArtist":
            return results({"artistId": 1, "artistName": "IU", "primaryGenreName": "K-Pop"})
        return results(THROUGH_THE_NIGHT)

    async def main(client: httpx.AsyncClient) -> list[str]:
        nonlocal now, is_failing
        provider = ItunesMusicProvider(settings, client)
        titles = []
        for now, is_failing in ((0.0, True), (60.0, False), (1800.0, True)):
            titles.append((await provider.search("아이유", entity, 15)).items[0].title)
        return titles

    korean = "밤편지" if entity == "track" else "아이유"
    first, second, third = run_with_transport(handler, main)
    assert first != korean
    assert [second, third] == [korean, korean]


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


def test_the_songs_of_several_artists_take_one_lookup(settings: Settings) -> None:
    def song(track_id: int, title: str, artist_id: int = 1, **more: object) -> dict[str, object]:
        names = {"trackId": track_id, "trackName": title, "artistId": artist_id}
        return {**GOOD_DAY, **names, "artistName": "IU" if artist_id == 1 else "GRAY", **more}

    rows = [
        {"wrapperType": "artist", "artistId": 1, "artistName": "IU"},
        song(102, "Good Day"),
        song(110, "Good Day (Japanese Version)"),
        song(111, "Loud", trackExplicitness="explicit"),
        song(112, "Good Day (Karaoke Version)"),
        song(101, "Through the Night"),
        song(120, "Someone Else's Song", 3),
        song(130, "Just Like the Rain", 2, primaryGenreName="K-Pop"),
    ]
    artists = {
        "아이유": [
            {"artistId": 1, "artistName": "IU"},
            {"artistId": 9, "artistName": "IU Tribute"},
        ],
        "GRAY": [{"artistId": 2, "artistName": "GRAY"}],
        "없는 가수": [],
    }
    lookups: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        params = request.url.params
        if request.url.path == "/search":
            # Asked for one, Apple names somebody else than it puts first in a longer list.
            assert int(params["limit"]) > 1
            return results(*artists[params["term"]])
        lookups.append(params["id"])
        return korean_store(request) if params["country"] == "KR" else results(*rows)

    songs = run_with_transport(
        handler, lambda client: ItunesMusicProvider(settings, client).songs_by([*artists])
    )
    assert {name: [song.track.title for song in own] for name, own in songs.items()} == {
        "아이유": ["좋은 날", "밤편지"],
        "GRAY": ["Just Like the Rain"],
    }
    assert [song.genre for song in songs["GRAY"]] == ["K-Pop"]
    assert lookups == ["1,2", "102,101,130"]


@pytest.mark.parametrize("answer", [httpx.Response(500), httpx.Response(200, json={"results": []})])
def test_a_list_of_songs_needs_at_least_one_artist(
    answer: httpx.Response, settings: Settings
) -> None:
    with pytest.raises(CatalogProviderUnavailableError):
        run_with_transport(
            lambda _: answer,
            lambda client: ItunesMusicProvider(settings, client).songs_by(["아이유"]),
        )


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

    async def main(client: httpx.AsyncClient) -> tuple[list[str], str]:
        provider = ItunesMusicProvider(settings, client)
        found = await provider.search("한 페이지가 될 수 있게 DAY6", "track", 15)
        other = await provider.search("Time of Our Life", "track", 15)
        return [item.title for item in found.items], other.items[0].title

    titles, title_for_english_query = run_with_transport(handler, main)
    assert titles == ["한 페이지가 될 수 있게", "한 페이지가 될 수 있게", "Zombie"]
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
        # Songs about karaoke rooms, as Apple lists them.
        ("노래방에서", "장범준", "장범준 3집"),
        ("노래방", "Lim Young Woong", "트로트의 신"),
        ("Karaoke", "Drake", "Thank Me Later"),
        ("Karaoke", "Zamgolbers", "Karaoke - Single"),
        ("Coin karaoke", "21univ.", "Coin karaoke - Single"),
        ("Breakfast At Yanghwa-Ro", "Mreek", "코인노래방"),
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
        ("Let It Go (Karaoke)", "Backtracks Band", "Karaoke Summer Hits 2014 Vol.4"),
        ("Ditto (Originally Performed by NewJeans) [Piano Karaoke Version]", "Sing2Piano", "Ditto"),
        ("Karaoke - Don't Know Why", "Various Artists", "Contemporary Female Pop - Vol.1"),
        ("Through the Night(49492)", "KY Noraebang", "Teen Female Sentimental Vol.1"),
        ("거위의 꿈", "노래방 인기 발라드", "애창가요 발라드 메들리 2집"),
        ("노래방에서 (노래방 버전)", "누군가", "노래방에서"),
    ],
)
def test_filter_drops_backing_tracks_and_covers(track: str, artist: str, album: str) -> None:
    raw = {"trackName": track, "artistName": artist, "collectionName": album}
    assert ItunesMusicProvider._is_obvious_non_original(raw)
