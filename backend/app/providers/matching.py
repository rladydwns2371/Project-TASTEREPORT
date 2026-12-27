"""Shared rules for deciding whether two catalog titles mean the same work."""

import re
import unicodedata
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
