"""Compare Korean text the way it is typed, key by key.

A syllable is still changing while it is being typed: on the way to `인터스텔라` the input reads
`인텃`. As whole syllables the two do not match. As keys they do, because `ㅇㅣㄴㅌㅓㅅ` is the start
of `ㅇㅣㄴㅌㅓㅅㅡㅌㅔㄹㄹㅏ`.
"""

_SYLLABLE_BASE = 0xAC00
_SYLLABLE_LAST = 0xD7A3
_INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
_VOWELS = [
    "ㅏ",
    "ㅐ",
    "ㅑ",
    "ㅒ",
    "ㅓ",
    "ㅔ",
    "ㅕ",
    "ㅖ",
    "ㅗ",
    "ㅗㅏ",
    "ㅗㅐ",
    "ㅗㅣ",
    "ㅛ",
    "ㅜ",
    "ㅜㅓ",
    "ㅜㅔ",
    "ㅜㅣ",
    "ㅠ",
    "ㅡ",
    "ㅡㅣ",
    "ㅣ",
]
_FINALS = [
    "",
    *(
        [
            "ㄱ",
            "ㄲ",
            "ㄱㅅ",
            "ㄴ",
            "ㄴㅈ",
            "ㄴㅎ",
            "ㄷ",
            "ㄹ",
            "ㄹㄱ",
            "ㄹㅁ",
            "ㄹㅂ",
            "ㄹㅅ",
            "ㄹㅌ",
            "ㄹㅍ",
            "ㄹㅎ",
            "ㅁ",
            "ㅂ",
            "ㅂㅅ",
            "ㅅ",
            "ㅆ",
            "ㅇ",
            "ㅈ",
            "ㅊ",
            "ㅋ",
            "ㅌ",
            "ㅍ",
            "ㅎ",
        ]
    ),
]

# Some keyboards join two consonants that also share a final position, so `ㄱㅅㅊ` arrives as `ㄳㅊ`.
_SPLIT_CONSONANTS = str.maketrans(
    dict(zip("ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ", (keys for keys in _FINALS if len(keys) == 2), strict=True))
)

# Spellings that sound the same. `어벤져스` and `어벤저스`, `매트릭스` and `메트릭스` should both work.
_SAME_SOUND_VOWEL = {"ㅐ": "ㅔ", "ㅒ": "ㅖ", "ㅗㅐ": "ㅜㅔ", "ㅗㅣ": "ㅜㅔ"}
_VOWEL_AFTER_J = {"ㅑ": "ㅏ", "ㅕ": "ㅓ", "ㅛ": "ㅗ", "ㅠ": "ㅜ", "ㅖ": "ㅔ", "ㅒ": "ㅔ"}

# Unicode normalisation turns the letters of the keyboard into these combining forms.
_JAMO_KEYS = (
    {chr(0x1100 + index): key for index, key in enumerate(_INITIALS)}
    | {chr(0x1161 + index): key for index, key in enumerate(_VOWELS)}
    | {chr(0x11A7 + index): key for index, key in enumerate(_FINALS) if key}
)


def _split(character: str) -> tuple[str, str, str] | None:
    code = ord(character)
    if not _SYLLABLE_BASE <= code <= _SYLLABLE_LAST:
        return None
    offset = code - _SYLLABLE_BASE
    return _INITIALS[offset // 588], _VOWELS[offset % 588 // 28], _FINALS[offset % 28]


def to_keys(text: str) -> str:
    """Spell text as the keys that type it, with same-sounding vowels folded together."""
    keys: list[str] = []
    for character in text:
        parts = _split(character)
        if parts is None:
            keys.append(_JAMO_KEYS.get(character, character))
            continue
        initial, vowel, final = parts
        if initial in "ㅈㅉㅊ":
            vowel = _VOWEL_AFTER_J.get(vowel, vowel)
        keys += (initial, _SAME_SOUND_VOWEL.get(vowel, vowel), final)
    return "".join(keys)


def to_initials(text: str) -> str:
    """Reduce every syllable to its first consonant: `인터스텔라` becomes `ㅇㅌㅅㅌㄹ`."""
    return "".join(parts[0] if (parts := _split(ch)) else ch for ch in _compact(text))


def is_initials_query(text: str) -> bool:
    """True for a query typed as consonants only, such as `ㅇㅌㅅㅌㄹ` or `ㅌㅇㅌㄴ2`."""
    compact = _compact(text)
    consonants = sum("ㄱ" <= character <= "ㅎ" for character in compact)
    return consonants >= 2 and all("ㄱ" <= ch <= "ㅎ" or ch.isdigit() for ch in compact)


def drop_loose_letters(text: str) -> str:
    """Remove letters that are not part of a syllable, such as `ㅠㅠ` or the last one of `인터ㅅ`."""
    return "".join(character for character in text if not "ㄱ" <= character <= "ㅣ")


def _compact(text: str) -> str:
    return "".join(text.split()).translate(_SPLIT_CONSONANTS)
