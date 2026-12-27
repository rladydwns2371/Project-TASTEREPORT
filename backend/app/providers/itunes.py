import asyncio
import re
from collections.abc import Mapping, Sequence
from typing import Any, Literal

import httpx

from app.core.cache import PARTIAL_TTL_SECONDS, TtlCache
from app.core.config import Settings
from app.core.http import get_http_client
from app.providers.cooldown import Cooldown, retry_after_seconds
from app.providers.errors import (
    CatalogProviderError,
    CatalogProviderRateLimitError,
    CatalogProviderUnavailableError,
)
from app.providers.matching import (
    TitleCandidate,
    contains_hangul,
    normalize_title,
    same_creator,
    same_title,
)
from app.schemas.catalog import CatalogAttribution, CatalogItem, CatalogSearchResponse

MusicEntity = Literal["artist", "track"]
RawResult = dict[str, Any]

_CACHE_TTL_SECONDS = 60 * 60.0
_MAX_ARTISTS = 8
_TRACKS_PER_CANDIDATE = 10
_SONGS_PER_ARTIST = 3
# iTunes documents about 20 calls a minute and sends no Retry-After with its 403.
_BLOCK_SECONDS = 20

_ATTRIBUTION = CatalogAttribution(
    provider="itunes",
    label="Apple iTunes Search",
    notice="곡 정보와 앨범 아트는 Apple iTunes Search API에서 가져와요. 한국어 제목은 Apple 한국 스토어 표기예요.",
    url="https://www.apple.com/itunes/",
)

# Each rule needs a context word. Bare words removed real songs: "MR" matched
# "Mr. Brightside", "cover" matched the album "Discovery", "piano" matched "Piano Man".
_NON_ORIGINAL = re.compile(
    r"""
    \binstrumental\b | \binst\.?(?=\W|$) | \bminus\ one\b
    | \bcover(?:ed)?\ (?:by|version|ver)\b | \bcovers\b | [(\[][^)\]]*\bcover\b[^)\]]*[)\]]
    | \bpiano\ (?:version|ver|cover|collection|karaoke|\d+) | \b(?:k-?pop|ost|jazz|lullaby)\ piano\b
    | 반주 | (?<![가-힣])커버 | 피아노\s*(?:버전|연주|커버|곡집)
    | (?<![가-힣])(?:엠알|금영|태진)(?![가-힣])
    """,
    re.IGNORECASE | re.VERBOSE,
)
# Backing tracks are tagged with a bare upper-case MR. "Mr." is a title, so case matters.
_BACKING_TRACK = re.compile(r"(?:^|[\s(\[])MR(?=$|[\s)\]])")
# A karaoke room is also something to sing about: "노래방" by 임영웅, "Karaoke" by Drake. The word only
# counts as a tag next to a title, or in the name of whoever made the track.
_KARAOKE_TAG = re.compile(
    r"""
    [(\[][^)\]]*\bkaraoke\b | \bkaraoke\ (?:version|ver|original)\b
    | ^karaoke\s*[-–:] | [-–]\s*karaoke\b
    | 노래방\s*(?:용|버전|반주|mr\b|[)\]])
    """,
    re.IGNORECASE | re.VERBOSE,
)
_KARAOKE_MAKER = re.compile(r"\bkaraoke\b|\bnoraebang\b|노래방", re.IGNORECASE)
_ARTWORK_SIZE = re.compile(r"/\d+x\d+bb\.(jpg|png|webp)$")

_cache: TtlCache[tuple[str, MusicEntity, int], CatalogSearchResponse] = TtlCache(
    ttl_seconds=_CACHE_TTL_SECONDS, max_entries=500
)
_cooldown = Cooldown()


class ItunesMusicProvider:
    base_url = "https://itunes.apple.com"

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self._client = client

    async def search(self, query: str, entity: MusicEntity, limit: int) -> CatalogSearchResponse:
        query = " ".join(query.split())
        cache_key = (query.casefold(), entity, limit)
        cached = _cache.get(cache_key)
        if cached:
            return cached
        _cooldown.raise_if_active()

        items, is_partial = (
            await self._search_artists(query)
            if entity == "artist"
            else await self._search_tracks(query, limit)
        )
        result = CatalogSearchResponse(
            items=items, page=1, has_more=False, attribution=_ATTRIBUTION
        )
        _cache.set(cache_key, result, ttl_seconds=PARTIAL_TTL_SECONDS if is_partial else None)
        return result

    async def verify(self, candidates: Sequence[TitleCandidate]) -> list[CatalogItem | None]:
        """Confirm suggested songs: the title and the artist both have to be in the catalog."""
        _cooldown.raise_if_active()
        searches = await asyncio.gather(
            *(
                self._search_songs(
                    f"{candidate.titles[0]} {candidate.creator or ''}".strip(),
                    limit=_TRACKS_PER_CANDIDATE,
                )
                for candidate in candidates
            ),
            return_exceptions=True,
        )
        failures = [result for result in searches if isinstance(result, BaseException)]
        for failure in failures:
            if not isinstance(failure, CatalogProviderError):
                raise failure
        if failures and len(failures) == len(searches):
            raise failures[0]
        songs = [[] if isinstance(result, BaseException) else result for result in searches]
        korean = await self._korean_details([raw for group in songs for raw in group]) or {}
        return await asyncio.gather(
            *(
                self._confirm(candidate, group, korean)
                for candidate, group in zip(candidates, songs, strict=True)
            )
        )

    async def _confirm(
        self,
        candidate: TitleCandidate,
        songs: Sequence[RawResult],
        korean: Mapping[Any, RawResult],
    ) -> CatalogItem | None:
        shared_titles = self._shared_korean_titles(songs, korean)
        wanted = {title.casefold() for title in candidate.titles}

        def is_other_version(raw: RawResult) -> bool:
            """`Dynamite (Holiday Remix)` is the same song, but `Dynamite` is the one that was meant."""
            versions = (raw, korean.get(raw.get("trackId"), {}))
            return all(str(item.get("trackName")).casefold() not in wanted for item in versions)

        unreadable: list[tuple[RawResult, str]] = []
        for raw in sorted(songs, key=is_other_version):
            local = korean.get(raw.get("trackId"), {})
            name = str(raw.get("trackName") or "")
            names = [
                name,
                str(local.get("trackName") or ""),
                *shared_titles.get(normalize_title(name), []),
            ]
            matched = next(
                (item for item in names for title in candidate.titles if same_title(item, title)),
                None,
            )
            if not matched:
                continue
            artists = [str(item["artistName"]) for item in (raw, local) if item.get("artistName")]
            if not candidate.creator or any(
                same_creator(artist, candidate.creator) for artist in artists
            ):
                return self._to_track(raw, korean, known_as=matched)
            is_korean = contains_hangul(candidate.creator)
            if all(contains_hangul(artist) != is_korean for artist in artists):
                unreadable.append((raw, matched))

        if not candidate.creator or not unreadable:
            return None
        # Apple calls `트와이스` `TWICE`. Two scripts cannot be compared, but its artist search
        # understands both. The name of a cover artist leads to somebody else.
        artist_id = await self._find_artist_id(candidate.creator)
        return next(
            (
                self._to_track(raw, korean, known_as=matched)
                for raw, matched in unreadable
                if artist_id and raw.get("artistId") == artist_id
            ),
            None,
        )

    async def _find_artist_id(self, name: str) -> Any:
        try:
            artists = await self._get_results(
                "/search", {"term": name, "entity": "musicArtist", "limit": 1, "lang": "ko_kr"}
            )
        except CatalogProviderError:
            return None
        return artists[0].get("artistId") if artists else None

    async def _search_tracks(self, query: str, limit: int) -> tuple[list[CatalogItem], bool]:
        """Return the songs, and whether the Korean names are missing."""
        songs = await self._search_songs(query, limit=limit)
        korean = await self._korean_details(songs)
        is_partial = korean is None
        korean = korean or {}
        shared_titles = self._shared_korean_titles(songs, korean)
        wanted = normalize_title(query)
        items: dict[str, CatalogItem] = {}
        for raw in songs:
            known_as = next(
                (
                    title
                    for title in shared_titles.get(normalize_title(str(raw.get("trackName"))), [])
                    if normalize_title(title) in wanted
                ),
                None,
            )
            item = self._to_track(raw, korean, known_as)
            if item:
                items.setdefault(item.provider_id, item)
        return list(items.values()), is_partial

    async def _search_artists(self, query: str) -> tuple[list[CatalogItem], bool]:
        """Show each artist with one of their songs, so namesakes can be told apart.

        The artist endpoint returns a name and a genre only. A song search on the same name
        fills in a title, an album cover and the Korean spelling of the name. The second value
        says whether any of that is missing.
        """
        artists_call = self._get_results(
            "/search",
            {"term": query, "entity": "musicArtist", "limit": _MAX_ARTISTS, "lang": "ko_kr"},
        )
        songs_call = self._search_songs(query, limit=50, by_artist=True)
        artists, songs = await asyncio.gather(artists_call, songs_call, return_exceptions=True)
        if isinstance(artists, BaseException):
            raise artists
        is_partial = isinstance(songs, BaseException)
        if is_partial:
            songs = []

        songs_by_artist: dict[Any, list[RawResult]] = {}
        for raw in songs:
            songs_by_artist.setdefault(raw.get("artistId"), []).append(raw)
        top_songs = {
            raw["artistId"]: songs_by_artist.get(raw["artistId"], [])[:_SONGS_PER_ARTIST]
            for raw in artists
            if raw.get("artistId")
        }
        korean = await self._korean_details([raw for group in top_songs.values() for raw in group])
        is_partial = is_partial or korean is None
        korean = korean or {}

        items: list[CatalogItem] = []
        for raw in artists:
            artist_id, name = raw.get("artistId"), raw.get("artistName")
            if not artist_id or not name:
                continue
            # Prefer a song the Korean store knows, so its title is one the user can recognise.
            song = min(
                top_songs[artist_id], key=lambda raw: raw.get("trackId") not in korean, default=None
            )
            track = self._to_track(song, korean) if song else None
            # A joint release carries several names, so only a solo credit may rename the artist.
            # The two endpoints disagree on case (`Jannabi`, `JANNABI`).
            is_solo = song is not None and same_title(song.get("artistName"), str(name))
            korean_name = track.subtitle if track and is_solo else None
            title = korean_name or str(name)
            items.append(
                CatalogItem(
                    provider="itunes",
                    provider_id=str(artist_id),
                    item_type="artist",
                    title=title,
                    original_title=str(name) if str(name) != title else None,
                    subtitle=str(raw.get("primaryGenreName") or "아티스트"),
                    detail=track.title if track else None,
                    image_url=track.image_url if track else None,
                    external_url=raw.get("artistLinkUrl") or raw.get("artistViewUrl"),
                )
            )
        # Artists with a song we can show come first. The sort is stable, so Apple's order
        # decides the rest.
        items.sort(
            key=lambda item: (
                item.detail is None,
                self._korean_artist_rank(item) if contains_hangul(query) else 0,
            )
        )
        return items, is_partial

    async def _search_songs(
        self, term: str, *, limit: int, by_artist: bool = False
    ) -> list[RawResult]:
        params: dict[str, str | int] = {
            "term": term,
            "entity": "song",
            "limit": limit,
            "explicit": "No",
            "lang": "ko_kr",
        }
        if by_artist:
            params["attribute"] = "artistTerm"
        songs = await self._get_results("/search", params)
        return [raw for raw in songs if not self._is_obvious_non_original(raw)]

    async def _korean_details(self, songs: Sequence[RawResult]) -> dict[Any, RawResult] | None:
        """Look the same track ids up in the Korean store for Korean titles and names.

        Searching the Korean store returns nothing, but looking an id up works. Without this
        step a search for `밤편지` answers with `Through the Night`. Returns `None` when the
        store did not answer: the English names are still correct, only less familiar.
        """
        track_ids = list(dict.fromkeys(raw["trackId"] for raw in songs if raw.get("trackId")))
        if not track_ids:
            return {}
        try:
            results = await self._get_results(
                "/lookup",
                {"id": ",".join(map(str, track_ids[:150])), "country": "KR", "lang": "ko_kr"},
            )
        except CatalogProviderError:
            return None
        return {raw["trackId"]: raw for raw in results if raw.get("trackId")}

    async def _get_results(self, path: str, params: Mapping[str, str | int]) -> list[RawResult]:
        # Searches use the US store: it resolves Korean queries, the Korean one returns nothing.
        payload = await self._request(path, params={"country": "US", "media": "music", **params})
        results = payload.get("results", [])
        if not isinstance(results, list):
            raise CatalogProviderUnavailableError("iTunes returned an invalid result list")
        return [raw for raw in results if isinstance(raw, dict)]

    async def _request(self, path: str, *, params: Mapping[str, str | int]) -> dict[str, Any]:
        _cooldown.raise_if_active()
        client = self._client or get_http_client()
        attempts = self.settings.catalog_max_retries + 1
        for attempt in range(attempts):
            try:
                response = await client.get(
                    f"{self.base_url}{path}",
                    params=params,
                    timeout=self.settings.catalog_timeout_seconds,
                )
                if response.status_code in {403, 429}:
                    has_header = "retry-after" in response.headers
                    seconds = retry_after_seconds(response) if has_header else _BLOCK_SECONDS
                    _cooldown.start(seconds)
                    raise CatalogProviderRateLimitError(
                        "iTunes rate limit exceeded", retry_after=seconds
                    )
                response.raise_for_status()
                data = response.json()
                if not isinstance(data, dict):
                    raise CatalogProviderUnavailableError("iTunes returned invalid JSON")
                return data
            except httpx.TimeoutException as error:
                raise CatalogProviderUnavailableError("iTunes request timed out") from error
            except (httpx.TransportError, httpx.HTTPStatusError, ValueError) as error:
                if attempt == attempts - 1:
                    raise CatalogProviderUnavailableError("iTunes request failed") from error
                await asyncio.sleep(0.15 * (attempt + 1))
        raise CatalogProviderUnavailableError("iTunes request failed")

    @classmethod
    def _to_track(
        cls, raw: RawResult, korean: Mapping[Any, RawResult], known_as: str | None = None
    ) -> CatalogItem | None:
        track_id, name, artist = raw.get("trackId"), raw.get("trackName"), raw.get("artistName")
        if not track_id or not name or not artist:
            return None
        local = korean.get(track_id, {})
        title = str(local.get("trackName") or known_as or name)
        album = local.get("collectionName") or raw.get("collectionName")
        release_date = raw.get("releaseDate")
        year = release_date[:4] if isinstance(release_date, str) else ""
        return CatalogItem(
            provider="itunes",
            provider_id=str(track_id),
            item_type="track",
            title=title,
            original_title=str(name) if str(name) != title else None,
            subtitle=str(local.get("artistName") or artist),
            detail=str(album) if album else None,
            release_year=int(year) if len(year) == 4 and year.isdigit() else None,
            image_url=cls._large_artwork(raw.get("artworkUrl100")),
            external_url=local.get("trackViewUrl") or raw.get("trackViewUrl"),
        )

    @staticmethod
    def _large_artwork(url: Any) -> str | None:
        """Ask for 600px covers. The API links to 100px ones, which look blurred on phones."""
        return _ARTWORK_SIZE.sub(r"/600x600bb.\1", url) if isinstance(url, str) else None

    @staticmethod
    def _shared_korean_titles(
        songs: Sequence[RawResult], korean: Mapping[Any, RawResult]
    ) -> dict[str, list[str]]:
        """Map an English title to the Korean titles its other releases carry.

        The Korean store misses some original releases but has a live or cover version, which
        still tells us that `Time of Our Life` is `한 페이지가 될 수 있게`. Different songs can
        share an English title, so callers must check the Korean title before using it.
        """
        shared: dict[str, list[str]] = {}
        for raw in songs:
            title = str(korean.get(raw.get("trackId"), {}).get("trackName") or "")
            if contains_hangul(title):
                shared.setdefault(normalize_title(str(raw.get("trackName"))), []).append(title)
        return shared

    @staticmethod
    def _is_obvious_non_original(raw: Any) -> bool:
        if not isinstance(raw, dict):
            return False
        track, artist, album = (
            str(raw.get(key) or "") for key in ("trackName", "artistName", "collectionName")
        )
        if _KARAOKE_TAG.search(track) or _KARAOKE_MAKER.search(artist):
            return True
        return any(
            _NON_ORIGINAL.search(text) or _BACKING_TRACK.search(text)
            for text in (track, artist, album)
        )

    @staticmethod
    def _korean_artist_rank(item: CatalogItem) -> int:
        """0 for a Korean genre, 1 for a Korean name, 2 for anything else."""
        genre = item.subtitle or ""
        if "K-Pop" in genre or "한국" in genre:
            return 0
        return 1 if contains_hangul(item.title) else 2
