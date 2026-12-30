"""Cut the web fonts down to the letters that the interface itself uses.

The full fonts arrive from their CDNs in about 30 files of 25 KB each. The files made here hold
every fixed text of the app, so a first visit needs nothing else. Letters that are missing, for
example in a film title, still come from the CDN: `unicode-range` in `fonts.css` tells the browser
which file has which letter. The files may therefore be out of date without any text breaking.

Run it again after changing texts:

    pip install fonttools brotli
    python scripts/subset_fonts.py
"""

from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FRONTEND = Path(__file__).resolve().parent.parent
STYLES = FRONTEND / "src" / "styles"

# Pretendard reserves its name for the original files, so the cut versions carry their own names.
# `axes` fixes an axis of a variable font to one value, or limits it to a range.
FONTS = {
    # Posters: the headline of the home page, the name of a character, drawn covers.
    "Taste Display": {
        "url": (
            "https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans"
            "/BlackHanSans-Regular.ttf"
        ),
        "axes": {},
        "weight": "400",
    },
    "Taste Body": {
        "url": (
            "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard"
            "/dist/public/variable/PretendardVariable.ttf"
        ),
        "axes": {"wght": (400, 800)},
        "weight": "400 800",
    },
    # Numbers, grades and the wordmark. It has no Korean, so it needs no complete font behind it.
    "Taste Figures": {
        "url": (
            "https://raw.githubusercontent.com/google/fonts/main/ofl/archivo"
            "/Archivo%5Bwdth,wght%5D.ttf"
        ),
        "axes": {"wght": 800, "wdth": 62},
        "weight": "400 900",
        "is_latin": True,
    },
}


def used_letters() -> list[int]:
    """Letters in the code of the app and in the card that the server writes without AI."""
    sources = [
        *(path for path in (FRONTEND / "src").rglob("*.ts*") if ".test." not in path.name),
        FRONTEND / "index.html",
        FRONTEND / "about.html",
        FRONTEND.parent / "backend" / "app" / "services" / "fallback_report.py",
    ]
    letters = {letter for path in sources for letter in path.read_text(encoding="utf-8")}
    letters |= set(map(chr, range(0x20, 0x7F)))
    # Every Korean word starts as a single consonant while it is being typed into a search field.
    letters |= set(map(chr, range(0x3131, 0x3164)))
    # Emoji are drawn by the system.
    return sorted(
        ord(letter) for letter in letters if letter.isprintable() and ord(letter) < 0x1F000
    )


def to_unicode_range(codes: list[int]) -> str:
    ranges: list[list[int]] = []
    for code in codes:
        if ranges and code == ranges[-1][1] + 1:
            ranges[-1][1] = code
        else:
            ranges.append([code, code])
    return ", ".join(
        f"U+{first:X}" if first == last else f"U+{first:X}-{last:X}" for first, last in ranges
    )


def build(
    name: str,
    url: str,
    axes: dict[str, float | tuple[int, int]],
    weight: str,
    codes: list[int],
    is_latin: bool = False,
) -> str:
    if is_latin:
        codes = [code for code in codes if code < 0x7F]
    with urlopen(url, timeout=60) as response:
        font = TTFont(BytesIO(response.read()))
    if axes:
        font = instantiateVariableFont(font, axes)

    options = Options()
    options.flavor = "woff2"
    options.layout_features = ["ccmp", "kern", "liga", "locl", "mark", "mkmk", "tnum"]
    options.name_IDs = ["*"]
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=codes)
    subsetter.subset(font)

    for name_id in (1, 3, 4, 6, 16, 25):
        if font["name"].getDebugName(name_id):
            value = name.replace(" ", "") if name_id in (6, 25) else name
            font["name"].setName(value, name_id, 3, 1, 0x409)
    present = sorted(set(codes) & set(font.getBestCmap()))

    file = f"{name.lower().replace(' ', '-')}.woff2"
    font.flavor = "woff2"
    font.save(STYLES / "fonts" / file)
    size = (STYLES / "fonts" / file).stat().st_size
    print(f"{file}: {len(present)} letters, {size / 1024:.0f} KB")
    return (
        f"@font-face {{\n  font-family: '{name}';\n  font-style: normal;\n"
        f"  font-weight: {weight};\n  font-display: swap;\n"
        f"  src: url('./fonts/{file}') format('woff2');\n"
        f"  unicode-range: {to_unicode_range(present)};\n}}\n"
    )


def main() -> None:
    codes = used_letters()
    (STYLES / "fonts").mkdir(parents=True, exist_ok=True)
    rules = [build(name, codes=codes, **source) for name, source in FONTS.items()]
    header = "/* Made by scripts/subset_fonts.py. Do not edit by hand. */\n"
    (STYLES / "fonts.css").write_text(header + "\n".join(rules), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
