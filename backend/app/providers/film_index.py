"""Films with a Korean Wikipedia article, searched in memory.

Wikidata needs one to four seconds per search and allows ten requests a minute without a
contact address. Film search is the step people repeat most, so the common case is answered from
this list and the network is only used for films it does not have. `scripts/build_film_index.py`
builds the list from CC0 data.
"""

import csv
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.core.hangul import is_initials_query, to_initials, to_keys
from app.providers.matching import TitleCandidate, normalize_title, same_creator

DATA_FILE = Path(__file__).resolve().parents[1] / "data" / "films.tsv"
# Korean films have fewer Wikipedia editions than their audience here suggests.
_KOREAN_BONUS = 25

# A match counts this many times the film's popularity. Strict steps would put an unknown film
# called 엔드게임 before the one that everybody means.
_WHOLE_TITLE = 10.0
_TITLE_START = 4.0
_ORIGINAL_START = 3.0
_WORD_START = 2.0
_INSIDE = 1.0
_INSIDE_ORIGINAL = 0.5
# Three first consonants say little, so a film that has no others gets only a small advantage.
_WHOLE_INITIALS = 1.5


@dataclass(frozen=True, slots=True)
class IndexedFilm:
    item_id: str
    title: str
    original_title: str | None
    year: int
    directors: tuple[str, ...]
    is_korean: bool
    sitelinks: int

    @property
    def popularity(self) -> int:
        return self.sitelinks + (_KOREAN_BONUS if self.is_korean else 0)


@dataclass(frozen=True, slots=True)
class _Entry:
    film: IndexedFilm
    title_keys: str
    word_starts: frozenset[int]
    original_keys: str
    initials: str


def _search_keys(text: str) -> str:
    return to_keys(normalize_title(text))


def _word_starts(title: str) -> frozenset[int]:
    starts: set[int] = set()
    position = 0
    for word in title.split():
        starts.add(position)
        position += len(_search_keys(word))
    return frozenset(starts)


class FilmIndex:
    def __init__(self, films: Iterable[IndexedFilm]) -> None:
        # Sorting once here keeps films with an equal score in this order.
        ordered = sorted(films, key=lambda film: -film.popularity)
        self._entries = [
            _Entry(
                film=film,
                title_keys=_search_keys(film.title),
                word_starts=_word_starts(film.title),
                original_keys=_search_keys(film.original_title or ""),
                initials=to_initials(normalize_title(film.title)),
            )
            for film in ordered
        ]
        self._by_name: dict[str, list[IndexedFilm]] = {}
        for entry in self._entries:
            for keys in {entry.title_keys, entry.original_keys} - {""}:
                self._by_name.setdefault(keys, []).append(entry.film)

    def __len__(self) -> int:
        return len(self._entries)

    @classmethod
    def from_file(cls, path: Path = DATA_FILE) -> "FilmIndex":
        with path.open(encoding="utf-8", newline="") as file:
            rows = csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE)
            return cls(
                IndexedFilm(
                    item_id=row["id"],
                    title=row["title"],
                    original_title=row["original_title"] or None,
                    year=int(row["year"]),
                    directors=tuple(row["directors"].split("|")) if row["directors"] else (),
                    is_korean=row["korean"] == "1",
                    sitelinks=int(row["sitelinks"]),
                )
                for row in rows
            )

    def search(self, query: str, limit: int) -> list[IndexedFilm]:
        if is_initials_query(query):
            return self._search_initials("".join(query.split()), limit)
        wanted = _search_keys(query)
        if not wanted:
            return []
        scored = [
            (weight * entry.film.popularity, entry.film)
            for entry in self._entries
            if (weight := self._match_weight(wanted, entry))
        ]
        scored.sort(key=lambda pair: -pair[0])
        return [film for _, film in scored[:limit]]

    def find(self, candidate: TitleCandidate) -> IndexedFilm | None:
        """Find one exact film. The year or the director has to agree to rule out namesakes."""
        for title in candidate.titles:
            for film in self._by_name.get(_search_keys(title), []):
                same_director = any(
                    same_creator(director, candidate.creator) for director in film.directors
                )
                if candidate.release_year is None:
                    if same_director or not candidate.creator:
                        return film
                elif same_director or abs(film.year - candidate.release_year) <= 1:
                    return film
        return None

    def _search_initials(self, wanted: str, limit: int) -> list[IndexedFilm]:
        scored = [
            (
                (_WHOLE_INITIALS if entry.initials == wanted else 1) * entry.film.popularity,
                entry.film,
            )
            for entry in self._entries
            if entry.initials.startswith(wanted)
        ]
        scored.sort(key=lambda pair: -pair[0])
        return [film for _, film in scored[:limit]]

    @staticmethod
    def _match_weight(wanted: str, entry: _Entry) -> float:
        if wanted in (entry.title_keys, entry.original_keys):
            return _WHOLE_TITLE
        if entry.title_keys.startswith(wanted):
            return _TITLE_START
        if entry.original_keys.startswith(wanted):
            return _ORIGINAL_START
        position = entry.title_keys.find(wanted)
        if position >= 0:
            return _WORD_START if position in entry.word_starts else _INSIDE
        # Two keys match somewhere inside half of all original titles, so ask for more.
        return _INSIDE_ORIGINAL if len(wanted) >= 3 and wanted in entry.original_keys else 0


@lru_cache
def get_film_index() -> FilmIndex:
    return FilmIndex.from_file()
