import asyncio
import html
import logging
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import unquote, urlparse

import httpx

from app.core.cache import TtlCache
from app.core.config import Settings
from app.core.hangul import is_initials_query
from app.core.http import get_http_client
from app.providers.cooldown import Cooldown, retry_after_seconds
from app.providers.errors import (
    CatalogProviderError,
    CatalogProviderRateLimitError,
    CatalogProviderUnavailableError,
)
from app.providers.film_index import FilmIndex, IndexedFilm, get_film_index
from app.providers.matching import (
    TitleCandidate,
    contains_hangul,
    normalize_title,
    same_creator,
    same_title,
)
from app.schemas.catalog import (
    CatalogAttribution,
    CatalogImageCredit,
    CatalogItem,
    CatalogSearchResponse,
)

logger = logging.getLogger(__name__)

_CACHE_TTL_SECONDS = 6 * 60 * 60.0
# A degraded answer (no director or year) should not stay around for hours.
_PARTIAL_CACHE_TTL_SECONDS = 30.0
# The film-only search already returned usable titles by then, so stop waiting for details.
_DETAIL_BUDGET_SECONDS = 5.0
_IMAGE_CREDIT_BUDGET_SECONDS = 2.0
_MAX_CANDIDATES = 40
_MAX_RESULTS = 12
_MAX_INDEX_RESULTS = 8

_HTML_TAG = re.compile(r"<[^>]+>")
_WIKIDATA_ID = re.compile(r"^Q\d+$")
_FILM_NOTE = re.compile(r"\s*\((?:[^()]*영화|\d{4}년)\)$")
_YEAR_IN_TEXT = re.compile(r"\b(1[89]\d{2}|20\d{2})(?=년|\b)")

# Film, feature film, animated film, animated feature, short film, TV film, documentary.
_FILM_CLASSES = "|".join(
    f"P31={item}"
    for item in ("Q11424", "Q24869", "Q202866", "Q29168811", "Q24862", "Q506240", "Q93204")
)
_KOREAN_PAGE_NAMES = ("{title} ({year}년 영화)", "{title} (영화)", "{title}")
_ENGLISH_PAGE_NAMES = ("{title} ({year} film)", "{title} (film)", "{title}")

_ATTRIBUTION = CatalogAttribution(
    provider="wikidata",
    label="Wikidata · Wikimedia Commons",
    notice="영화 정보는 Wikidata(CC0)에서 가져와요. 이미지는 라이선스를 확인한 것만 보여드려요.",
    url="https://www.wikidata.org/",
)

_cache: TtlCache[str, CatalogSearchResponse] = TtlCache(
    ttl_seconds=_CACHE_TTL_SECONDS, max_entries=500
)
_cooldown = Cooldown()


@dataclass(slots=True)
class FilmDetail:
    label: str
    korean_title: str | None = None
    description: str | None = None
    years: set[int] = field(default_factory=set)
    directors: list[str] = field(default_factory=list)
    original_titles: list[str] = field(default_factory=list)
    countries: set[str] = field(default_factory=set)
    sitelinks: int = 0
    image_url: str | None = None

    @property
    def title(self) -> str:
        """Prefer the Korean Wikipedia title: it follows the Korean release title."""
        return self.korean_title or self.label

    @property
    def names(self) -> list[str]:
        return [self.title, self.label, *self.original_titles]

    @property
    def year(self) -> int | None:
        return min(self.years, default=None)


class WikidataMovieProvider:
    search_url = "https://www.wikidata.org/w/api.php"
    korean_wikipedia_url = "https://ko.wikipedia.org/w/api.php"
    english_wikipedia_url = "https://en.wikipedia.org/w/api.php"
    sparql_url = "https://query.wikidata.org/sparql"
    commons_url = "https://commons.wikimedia.org/w/api.php"

    def __init__(
        self,
        settings: Settings,
        client: httpx.AsyncClient | None = None,
        index: FilmIndex | None = None,
    ) -> None:
        self.settings = settings
        self._client = client
        self._index = index if index is not None else get_film_index()

    def search_index(self, query: str) -> CatalogSearchResponse:
        """Answer from memory. `has_more` says that `search` could still find other films."""
        films = self._index.search(query, _MAX_INDEX_RESULTS)
        return CatalogSearchResponse(
            items=[self._from_index(film) for film in films],
            page=1,
            has_more=self._is_searchable_online(query),
            attribution=_ATTRIBUTION,
        )

    async def search(self, query: str, page: int) -> CatalogSearchResponse:
        """Add films from the network below the ones from the index.

        The index results keep their place, so nothing moves under a finger about to tap.
        """
        known = self.search_index(query)
        if not self._is_searchable_online(query):
            return known
        online = await self._search_online(" ".join(query.split()))
        found = {item.provider_id: item for item in online.items}
        items = []
        for item in known.items:
            same = found.pop(item.provider_id, None)
            if same and same.image_url:
                image = {"image_url": same.image_url, "image_credit": same.image_credit}
                item = item.model_copy(update=image)
            items.append(item)
        return CatalogSearchResponse(
            items=[*items, *found.values()], page=page, has_more=False, attribution=_ATTRIBUTION
        )

    @staticmethod
    def _is_searchable_online(query: str) -> bool:
        return len(normalize_title(query)) >= 2 and not is_initials_query(query)

    async def _search_online(self, query: str) -> CatalogSearchResponse:
        cache_key = query.casefold()
        cached = _cache.get(cache_key)
        if cached:
            return cached
        _cooldown.raise_if_active()

        # Title prefixes cover half-typed queries, the film-only search covers common words
        # such as "Her". Neither depends on the other, so they run side by side.
        prefix_search = (
            self._search_korean_titles(query)
            if contains_hangul(query)
            else self._search_labels(query)
        )
        results = await asyncio.gather(
            prefix_search, self._search_films(query), return_exceptions=True
        )
        prefix_ids, films = self._keep_successful(results, defaults=([], {}))
        candidate_ids = self._interleave(prefix_ids, list(films))[:_MAX_CANDIDATES]

        is_partial = False
        details: dict[str, FilmDetail] = {}
        if candidate_ids:
            try:
                async with asyncio.timeout(_DETAIL_BUDGET_SECONDS if films else None):
                    details = await self._fetch_film_details(candidate_ids)
            except (TimeoutError, CatalogProviderError):
                if not films:
                    raise
                # Titles and one-line descriptions are enough to pick from, so show those.
                logger.warning("Film details unavailable, returning titles only")
                details = films
                is_partial = True

        ranked_ids = sorted(
            details, key=lambda item_id: -self._rank(query, details[item_id], item_id in films)
        )[:_MAX_RESULTS]
        credits = await self._fetch_image_credits_in_budget(
            {item_id: details[item_id] for item_id in ranked_ids}
        )
        result = CatalogSearchResponse(
            items=[
                self._to_item(item_id, details[item_id], credits.get(item_id))
                for item_id in ranked_ids
            ],
            page=1,
            has_more=False,
            attribution=_ATTRIBUTION,
        )
        _cache.set(
            cache_key, result, ttl_seconds=_PARTIAL_CACHE_TTL_SECONDS if is_partial else None
        )
        return result

    async def verify(
        self, candidates: Sequence[TitleCandidate], *, needed: int = 3
    ) -> list[CatalogItem | None]:
        """Confirm suggested films, first from the index and then with a few batch requests."""
        known = [self._index.find(candidate) for candidate in candidates]
        results = [self._from_index(film) if film else None for film in known]
        missing = [index for index, item in enumerate(results) if item is None]
        confirmed = len(results) - len(missing)
        if missing and confirmed < needed:
            try:
                online = await self._verify_online(
                    [candidates[index] for index in missing], needed=needed - confirmed
                )
            except CatalogProviderError:
                if not confirmed:
                    raise
                # Two confirmed films are better than an error page.
                return results
            for index, item in zip(missing, online, strict=True):
                results[index] = item
        return results

    async def _verify_online(
        self, candidates: Sequence[TitleCandidate], *, needed: int
    ) -> list[CatalogItem | None]:
        """Wikipedia resolves up to 50 page titles at once, so five suggestions cost the same
        three requests as one. Only when too few are confirmed do we look the rest up by name.
        """
        _cooldown.raise_if_active()
        ids_by_candidate = await self._resolve_page_titles(candidates)
        details = await self._fetch_film_details(_unique(ids_by_candidate))
        matches = [
            self._pick_match(candidate, ids, details, require_title=False)
            for candidate, ids in zip(candidates, ids_by_candidate, strict=True)
        ]

        confirmed = sum(match is not None for match in matches)
        missing = [index for index, match in enumerate(matches) if match is None]
        if confirmed < needed and missing:
            retried = missing[: needed - confirmed + 1]
            searches = await asyncio.gather(
                *(self._search_films(candidates[index].titles[0]) for index in retried),
                return_exceptions=True,
            )
            found = [list(result)[:5] if isinstance(result, dict) else [] for result in searches]
            if any(found):
                extra = await self._fetch_film_details(_unique(found))
                details |= extra
                for index, ids in zip(retried, found, strict=True):
                    matches[index] = self._pick_match(
                        candidates[index], ids, extra, require_title=True
                    )

        chosen = {item_id: details[item_id] for item_id in matches if item_id}
        credits = await self._fetch_image_credits_in_budget(chosen)
        return [
            self._to_item(item_id, details[item_id], credits.get(item_id)) if item_id else None
            for item_id in matches
        ]

    async def _search_labels(self, query: str) -> list[str]:
        """Match the start of Wikidata labels.

        `language=ko` already falls back to English labels, so a second English request
        would only repeat this one.
        """
        payload = await self._request_json(
            self.search_url,
            params={
                "action": "wbsearchentities",
                "search": query,
                "language": "ko",
                "uselang": "ko",
                "type": "item",
                "limit": 30,
                "format": "json",
            },
        )
        raw_results = payload.get("search", [])
        if not isinstance(raw_results, list):
            raise CatalogProviderUnavailableError("Wikidata returned an invalid search result")
        return [
            str(raw["id"])
            for raw in raw_results
            if isinstance(raw, dict) and _WIKIDATA_ID.fullmatch(str(raw.get("id", "")))
        ]

    async def _search_films(self, query: str) -> dict[str, FilmDetail]:
        """Full-text search limited to films, with a Korean label and description."""
        payload = await self._request_json(
            self.search_url,
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": f"haswbstatement:{_FILM_CLASSES} {query}",
                "gsrlimit": 20,
                "prop": "entityterms",
                "wbetterms": "label|description",
                "uselang": "ko",
                "format": "json",
                "formatversion": 2,
            },
        )
        films: dict[str, FilmDetail] = {}
        for page in sorted(self._pages(payload), key=lambda page: int(page.get("index", 0))):
            item_id = str(page.get("title", ""))
            terms = page.get("entityterms")
            if not _WIKIDATA_ID.fullmatch(item_id) or not isinstance(terms, dict):
                continue
            label = self._first_text(terms.get("label"))
            if not label:
                continue
            description = self._first_text(terms.get("description"))
            year = _YEAR_IN_TEXT.search(description or "")
            films[item_id] = FilmDetail(
                label=label,
                description=description,
                years={int(year.group(1))} if year else set(),
            )
        return films

    async def _search_korean_titles(self, query: str) -> list[str]:
        """Match the start of Korean Wikipedia titles, which follow Korean release titles."""
        payload = await self._request_json(
            self.korean_wikipedia_url,
            params={
                "action": "query",
                "generator": "prefixsearch",
                "gpssearch": query,
                "gpsnamespace": 0,
                "gpslimit": 20,
                "prop": "pageprops",
                "ppprop": "wikibase_item",
                "redirects": 1,
                "format": "json",
                "formatversion": 2,
            },
        )
        pages = sorted(self._pages(payload), key=lambda page: int(page.get("index", 0)))
        return [item_id for page in pages if (item_id := self._linked_item(page))]

    async def _resolve_page_titles(self, candidates: Sequence[TitleCandidate]) -> list[list[str]]:
        lookups = [
            self._lookup_pages(self.korean_wikipedia_url, _KOREAN_PAGE_NAMES, candidates),
            self._lookup_pages(self.english_wikipedia_url, _ENGLISH_PAGE_NAMES, candidates),
        ]
        results = await asyncio.gather(*lookups, return_exceptions=True)
        empty: list[list[str]] = [[] for _ in candidates]
        korean, english = self._keep_successful(results, defaults=(empty, empty))
        return [
            list(dict.fromkeys([*korean_ids, *english_ids]))
            for korean_ids, english_ids in zip(korean, english, strict=True)
        ]

    async def _lookup_pages(
        self, url: str, patterns: Sequence[str], candidates: Sequence[TitleCandidate]
    ) -> list[list[str]]:
        is_korean = url == self.korean_wikipedia_url
        names_by_candidate = [
            [
                pattern.format(title=title, year=candidate.release_year)
                for title in dict.fromkeys(candidate.titles)
                if is_korean or not contains_hangul(title)
                for pattern in patterns
                if candidate.release_year or "{year}" not in pattern
            ]
            for candidate in candidates
        ]
        names = _unique(names_by_candidate)[:50]
        if not names:
            return [[] for _ in candidates]
        payload = await self._request_json(
            url,
            params={
                "action": "query",
                "titles": "|".join(names),
                "redirects": 1,
                "prop": "pageprops",
                "ppprop": "wikibase_item",
                "format": "json",
                "formatversion": 2,
            },
        )
        query = payload.get("query")
        query = query if isinstance(query, dict) else {}
        renamed = {
            str(step.get("from")): str(step.get("to"))
            for group in ("normalized", "redirects")
            for step in query.get(group, [])
            if isinstance(step, dict)
        }
        item_by_page = {
            str(page.get("title", "")): item_id
            for page in self._pages(payload)
            if (item_id := self._linked_item(page))
        }

        def resolve(name: str) -> str | None:
            for _ in range(3):
                name = renamed.get(name, name)
            return item_by_page.get(name)

        return [
            [item_id for name in candidate_names if (item_id := resolve(name))]
            for candidate_names in names_by_candidate
        ]

    async def _fetch_film_details(self, item_ids: Sequence[str]) -> dict[str, FilmDetail]:
        if not item_ids:
            return {}
        values = " ".join(f"wd:{item_id}" for item_id in item_ids)
        query = f"""
SELECT ?item ?itemLabel ?itemDescription ?koTitle ?date ?image ?originalTitle ?directorLabel
       ?country ?sitelinks WHERE {{
  VALUES ?item {{ {values} }}
  ?item wdt:P31/wdt:P279* wd:Q11424.
  OPTIONAL {{ ?item wdt:P577 ?date. }}
  OPTIONAL {{ ?item wdt:P18 ?image. }}
  OPTIONAL {{ ?item wdt:P1476 ?originalTitle. }}
  OPTIONAL {{ ?item wdt:P57 ?director. }}
  OPTIONAL {{ ?item wdt:P495 ?country. }}
  OPTIONAL {{ ?item wikibase:sitelinks ?sitelinks. }}
  OPTIONAL {{
    ?koPage schema:about ?item; schema:isPartOf <https://ko.wikipedia.org/>; schema:name ?koTitle.
  }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "ko,en". }}
}}
""".strip()
        payload = await self._request_json(
            self.sparql_url,
            params={"query": query, "format": "json"},
            accept="application/sparql-results+json",
        )
        results = payload.get("results")
        bindings = results.get("bindings", []) if isinstance(results, dict) else None
        if not isinstance(bindings, list):
            raise CatalogProviderUnavailableError("Wikidata returned invalid film details")

        details: dict[str, FilmDetail] = {}
        for binding in bindings:
            if not isinstance(binding, dict):
                continue
            item_id = self._binding_value(binding, "item").rsplit("/", 1)[-1]
            label = self._binding_value(binding, "itemLabel")
            if not _WIKIDATA_ID.fullmatch(item_id) or not label:
                continue
            detail = details.setdefault(item_id, FilmDetail(label=label))
            detail.description = self._binding_value(binding, "itemDescription") or None
            korean_title = self._binding_value(binding, "koTitle")
            if korean_title:
                detail.korean_title = self._clean_page_title(korean_title)
            date = self._binding_value(binding, "date")
            if len(date) >= 4 and date[:4].isdigit():
                detail.years.add(int(date[:4]))
            director = self._binding_value(binding, "directorLabel")
            if director and director not in detail.directors:
                detail.directors.append(director)
            original_title = self._binding_value(binding, "originalTitle")
            if original_title and original_title not in detail.original_titles:
                detail.original_titles.append(original_title)
            country = self._binding_value(binding, "country").rsplit("/", 1)[-1]
            if _WIKIDATA_ID.fullmatch(country):
                detail.countries.add(country)
            sitelinks = self._binding_value(binding, "sitelinks")
            if sitelinks.isdigit():
                detail.sitelinks = max(detail.sitelinks, int(sitelinks))
            detail.image_url = detail.image_url or self._binding_value(binding, "image") or None
        return details

    async def _fetch_image_credits_in_budget(
        self, details: Mapping[str, FilmDetail]
    ) -> dict[str, CatalogImageCredit]:
        """Images are optional. A slow or failing Commons must not hold back the film list."""
        if _cooldown.remaining_seconds:
            return {}
        try:
            async with asyncio.timeout(_IMAGE_CREDIT_BUDGET_SECONDS):
                return await self._fetch_image_credits(details)
        except (TimeoutError, CatalogProviderError):
            return {}

    async def _fetch_image_credits(
        self, details: Mapping[str, FilmDetail]
    ) -> dict[str, CatalogImageCredit]:
        filenames = {
            item_id: filename
            for item_id, detail in details.items()
            if detail.image_url and (filename := self._commons_filename(detail.image_url))
        }
        if not filenames:
            return {}

        payload = await self._request_json(
            self.commons_url,
            params={
                "action": "query",
                "format": "json",
                "prop": "imageinfo",
                "iiprop": "url|extmetadata",
                "iiurlwidth": 500,
                "titles": "|".join(f"File:{name}" for name in filenames.values()),
            },
        )
        query = payload.get("query")
        pages = query.get("pages", {}) if isinstance(query, dict) else {}
        if not isinstance(pages, dict):
            return {}

        by_filename: dict[str, tuple[str, CatalogImageCredit]] = {}
        for page_data in pages.values():
            if not isinstance(page_data, dict):
                continue
            title = str(page_data.get("title", ""))
            image_info = page_data.get("imageinfo", [])
            if not title.startswith("File:") or not isinstance(image_info, list) or not image_info:
                continue
            info = image_info[0]
            metadata = info.get("extmetadata", {}) if isinstance(info, dict) else {}
            license_name = self._metadata_value(metadata, "LicenseShortName")
            source_url = str(info.get("descriptionurl", ""))
            thumb_url = str(info.get("thumburl", ""))
            if not license_name or not source_url or not thumb_url:
                continue
            creator = self._clean_credit(self._metadata_value(metadata, "Artist"))
            credit = CatalogImageCredit(
                creator=creator or "저작자 정보는 원본 페이지 참고",
                license=license_name,
                source_url=source_url,
                license_url=self._metadata_value(metadata, "LicenseUrl") or None,
            )
            by_filename[title[5:].replace("_", " ")] = (thumb_url, credit)

        credits: dict[str, CatalogImageCredit] = {}
        for item_id, filename in filenames.items():
            matched = by_filename.get(filename.replace("_", " "))
            if matched:
                details[item_id].image_url = matched[0]
                credits[item_id] = matched[1]
        return credits

    async def _request_json(
        self,
        url: str,
        *,
        params: Mapping[str, str | int],
        accept: str = "application/json",
    ) -> dict[str, Any]:
        _cooldown.raise_if_active()
        client = self._client or get_http_client()
        headers = {
            "User-Agent": self.settings.wikimedia_user_agent,
            "Api-User-Agent": self.settings.wikimedia_user_agent,
            "Accept": accept,
            "Accept-Encoding": "gzip, deflate",
        }
        attempts = self.settings.catalog_max_retries + 1
        for attempt in range(attempts):
            try:
                response = await client.get(
                    url,
                    params=params,
                    headers=headers,
                    timeout=self.settings.catalog_timeout_seconds,
                )
                if response.status_code == 429:
                    seconds = retry_after_seconds(response)
                    _cooldown.start(seconds)
                    raise CatalogProviderRateLimitError(
                        "Wikimedia rate limit exceeded", retry_after=seconds
                    )
                response.raise_for_status()
                data = response.json()
                if not isinstance(data, dict):
                    raise CatalogProviderUnavailableError("Wikimedia returned invalid JSON")
                return data
            except httpx.TimeoutException as error:
                # Someone is waiting for this list. Waiting the full timeout twice is worse
                # than an error they can act on.
                raise CatalogProviderUnavailableError("Wikimedia request timed out") from error
            except (httpx.TransportError, httpx.HTTPStatusError, ValueError) as error:
                if attempt == attempts - 1:
                    raise CatalogProviderUnavailableError("Wikimedia request failed") from error
                await asyncio.sleep(0.2 * (attempt + 1))
        raise CatalogProviderUnavailableError("Wikimedia request failed")

    @staticmethod
    def _keep_successful(results: Sequence[Any], *, defaults: tuple[Any, ...]) -> tuple[Any, ...]:
        """Use whichever parallel lookup worked, and fail only when all of them did."""
        failures = [result for result in results if isinstance(result, BaseException)]
        for failure in failures:
            if not isinstance(failure, CatalogProviderError):
                raise failure
        if failures and len(failures) == len(results):
            raise next(
                (item for item in failures if isinstance(item, CatalogProviderRateLimitError)),
                failures[0],
            )
        return tuple(
            default if isinstance(result, BaseException) else result
            for result, default in zip(results, defaults, strict=True)
        )

    @staticmethod
    def _interleave(first: Sequence[str], second: Sequence[str]) -> list[str]:
        """Alternate two ranked lists so a cap never drops the best hits of either one."""
        merged: dict[str, None] = {}
        for index in range(max(len(first), len(second))):
            for source in (first, second):
                if index < len(source):
                    merged.setdefault(source[index])
        return list(merged)

    @staticmethod
    def _rank(query: str, detail: FilmDetail, is_text_match: bool) -> int:
        """Title match decides first, then how widely the film is documented."""
        wanted = normalize_title(query)
        names = [normalize_title(name) for name in detail.names]
        if wanted and wanted in names:
            score = 400
        elif wanted and any(name.startswith(wanted) for name in names):
            score = 300
        elif wanted and any(wanted in name for name in names):
            score = 200
        else:
            score = 100 if is_text_match else 0
        score += min(detail.sitelinks, 80)
        if contains_hangul(query) and "Q884" in detail.countries:
            score += 25
        return score

    @staticmethod
    def _pick_match(
        candidate: TitleCandidate,
        item_ids: Sequence[str],
        details: Mapping[str, FilmDetail],
        *,
        require_title: bool,
    ) -> str | None:
        """Reject namesakes: the year or the director has to agree when we know either."""

        def fits(detail: FilmDetail) -> bool:
            if require_title and not any(
                same_title(name, title) for name in detail.names for title in candidate.titles
            ):
                return False
            same_director = any(
                same_creator(director, candidate.creator) for director in detail.directors
            )
            if candidate.release_year and detail.years:
                close = any(abs(year - candidate.release_year) <= 1 for year in detail.years)
                return close or same_director
            return same_director or not candidate.creator or not detail.directors

        return next(
            (
                item_id
                for item_id in item_ids
                if (detail := details.get(item_id)) is not None and fits(detail)
            ),
            None,
        )

    @staticmethod
    def _from_index(film: IndexedFilm) -> CatalogItem:
        return CatalogItem(
            provider="wikidata",
            provider_id=film.item_id,
            item_type="movie",
            title=film.title,
            original_title=film.original_title,
            subtitle=film.original_title,
            detail=", ".join(film.directors) or None,
            release_year=film.year,
            external_url=f"https://www.wikidata.org/wiki/{film.item_id}",
        )

    @staticmethod
    def _to_item(
        item_id: str, detail: FilmDetail, credit: CatalogImageCredit | None
    ) -> CatalogItem:
        original_title = next(
            (
                name
                for name in [*detail.original_titles, detail.label]
                if name.casefold() != detail.title.casefold()
            ),
            None,
        )
        return CatalogItem(
            provider="wikidata",
            provider_id=item_id,
            item_type="movie",
            title=detail.title,
            original_title=original_title,
            subtitle=original_title,
            detail=", ".join(detail.directors[:2]) or detail.description,
            release_year=detail.year,
            image_url=detail.image_url if credit else None,
            image_credit=credit,
            external_url=f"https://www.wikidata.org/wiki/{item_id}",
        )

    @staticmethod
    def _pages(payload: Mapping[str, Any]) -> list[dict[str, Any]]:
        query = payload.get("query")
        pages = query.get("pages", []) if isinstance(query, dict) else []
        return [page for page in pages if isinstance(page, dict)] if isinstance(pages, list) else []

    @staticmethod
    def _linked_item(page: Mapping[str, Any]) -> str | None:
        properties = page.get("pageprops")
        item_id = str(properties.get("wikibase_item", "")) if isinstance(properties, dict) else ""
        return item_id if _WIKIDATA_ID.fullmatch(item_id) else None

    @staticmethod
    def _first_text(values: Any) -> str | None:
        return str(values[0]) if isinstance(values, list) and values else None

    @staticmethod
    def _clean_page_title(title: str) -> str:
        """Turn `괴물 (2006년 영화)` into `괴물`. The year is shown in its own column."""
        return _FILM_NOTE.sub("", title) or title

    @staticmethod
    def _binding_value(binding: dict[str, Any], key: str) -> str:
        raw = binding.get(key)
        return str(raw.get("value", "")) if isinstance(raw, dict) else ""

    @staticmethod
    def _commons_filename(image_url: str) -> str | None:
        path = unquote(urlparse(image_url).path)
        marker = "/Special:FilePath/"
        return path.split(marker, 1)[1] if marker in path else None

    @staticmethod
    def _metadata_value(metadata: Any, key: str) -> str:
        if not isinstance(metadata, dict) or not isinstance(metadata.get(key), dict):
            return ""
        return str(metadata[key].get("value", ""))

    @staticmethod
    def _clean_credit(value: str) -> str:
        return " ".join(html.unescape(_HTML_TAG.sub(" ", value)).split())


def _unique(groups: Iterable[Iterable[str]]) -> list[str]:
    return list(dict.fromkeys(value for group in groups for value in group))
