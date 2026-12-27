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
from app.providers.matching import TitleCandidate, mismatch, normalize_title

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


_BRACKETS = str.maketrans("", "", "()[]")


def _search_keys(text: str) -> str:
    return to_keys(normalize_title(text))


def _spellings(film: IndexedFilm) -> set[tuple[str, str]]:
    """The title and the original title, also with the text that normalising drops.

    `암살자(들)` is typed as `암살자` or `암살자들`, `(500) Days of Summer` with or without the number.
    """
    title, original = film.title, film.original_title or ""
    return {(title, original), (title.translate(_BRACKETS), original.translate(_BRACKETS))}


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
        self._size = len(ordered)
        self._entries = [
            _Entry(
                film=film,
                title_keys=_search_keys(title),
                word_starts=_word_starts(title),
                original_keys=_search_keys(original),
                initials=to_initials(normalize_title(title)),
            )
            for film in ordered
            for title, original in _spellings(film)
        ]
        self._by_id = {film.item_id: film for film in ordered}
        self._by_name: dict[str, list[IndexedFilm]] = {}
        for entry in self._entries:
            for keys in {entry.title_keys, entry.original_keys} - {""}:
                self._by_name.setdefault(keys, []).append(entry.film)

    def __len__(self) -> int:
        return self._size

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

    def get(self, item_id: str) -> IndexedFilm | None:
        return self._by_id.get(item_id)

    def search(self, query: str, limit: int) -> list[IndexedFilm]:
        if is_initials_query(query):
            return self._search_initials(to_initials(query), limit)
        wanted = _search_keys(query)
        if not wanted:
            return []
        return self._best(
            (
                (weight * entry.film.popularity, entry.film)
                for entry in self._entries
                if (weight := self._match_weight(wanted, entry))
            ),
            limit,
        )

    def find(self, candidate: TitleCandidate) -> IndexedFilm | None:
        """Find one exact film. The year or the director has to agree to rule out namesakes."""
        fitting = [
            (difference, film)
            for title in candidate.titles
            for film in self._by_name.get(_search_keys(title), [])
            if (difference := mismatch(candidate, film.directors, [film.year])) is not None
        ]
        # Films are sorted by popularity, and `min` keeps the first of equals.
        return min(fitting, key=lambda pair: pair[0])[1] if fitting else None

    def _search_initials(self, wanted: str, limit: int) -> list[IndexedFilm]:
        return self._best(
            (
                (
                    (_WHOLE_INITIALS if entry.initials == wanted else 1) * entry.film.popularity,
                    entry.film,
                )
                for entry in self._entries
                if entry.initials.startswith(wanted)
            ),
            limit,
        )

    @staticmethod
    def _best(scored: Iterable[tuple[float, IndexedFilm]], limit: int) -> list[IndexedFilm]:
        ordered = sorted(scored, key=lambda pair: -pair[0])
        # A film with two spellings can match twice.
        return list(dict.fromkeys(film for _, film in ordered[: 2 * limit]))[:limit]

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
