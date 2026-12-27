"""Shared rules for deciding whether two catalog titles mean the same work."""

import re
import unicodedata
from collections.abc import Collection
from dataclasses import dataclass

_BRACKETS = re.compile(r"\([^)]*\)|\[[^]]*]")


@dataclass(frozen=True, slots=True)
class TitleCandidate:
    """A work suggested by the model that still has to be found in a real catalog."""

    titles: tuple[str, ...]
    creator: str | None = None
    release_year: int | None = None


def contains_hangul(value: str) -> bool:
    return any("가" <= character <= "힣" for character in value)


def normalize_title(value: str) -> str:
    """Fold case, accents, spacing, punctuation and bracketed notes.

    Letters of every script are kept. Dropping them would turn all Japanese or Chinese
    titles into the same empty string.
    """
    without_notes = _BRACKETS.sub("", value)
    source = without_notes if without_notes.strip() else value
    decomposed = unicodedata.normalize("NFKD", source)
    # Only Latin accents go. Japanese voicing marks change the letter, so they stay.
    without_accents = "".join(ch for ch in decomposed if not "\u0300" <= ch <= "\u036f")
    folded = unicodedata.normalize("NFC", without_accents).casefold()
    return "".join(ch for ch in folded if ch.isalnum())


def same_title(left: str | None, right: str | None) -> bool:
    if not left or not right:
        return False
    normalized = normalize_title(left)
    return bool(normalized) and normalized == normalize_title(right)


def same_creator(left: str | None, right: str | None) -> bool:
    """Match `크러쉬` with `크러쉬 & 자이언티`, but never match on an empty name."""
    if not left or not right:
        return False
    first, second = normalize_title(left), normalize_title(right)
    return bool(first and second) and (first in second or second in first)


def mismatch(
    candidate: TitleCandidate, creators: Collection[str], years: Collection[int]
) -> tuple[bool, int] | None:
    """Compare works that share a title. The smallest value fits best, `None` is a namesake.

    The creator counts before the year. `피아니스트` by Haneke came out a year before the more
    famous one by Polanski, so a year that is allowed to be off by one would pick the wrong film.
    """
    is_other = not any(same_creator(creator, candidate.creator) for creator in creators)
    if candidate.release_year and years:
        gap = min(abs(year - candidate.release_year) for year in years)
        is_confirmed = gap <= 1
    else:
        gap = 0
        is_confirmed = not candidate.creator or not creators
    return (is_other, gap) if is_confirmed or not is_other else None
