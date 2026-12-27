"""Build `app/data/films.tsv`, the film list that answers searches without a network call.

The list holds every Wikidata film with a Korean Wikipedia article. Wikidata is CC0, so the
file can be shipped with the app. Run it again now and then to pick up new releases:

    python scripts/build_film_index.py --cache-dir <folder>

Wikidata answers one release period per request. Raw answers are kept in the cache folder, so
an interrupted run continues where it stopped.
"""

import argparse
import json
import logging
import re
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings

SPARQL_URL = "https://query.wikidata.org/sparql"
OUTPUT = Path(__file__).resolve().parents[1] / "app" / "data" / "films.tsv"
COLUMNS = ("id", "title", "original_title", "year", "directors", "korean", "sitelinks")
SOUTH_KOREA = "Q884"
PAUSE_SECONDS = 2.0
ATTEMPTS = 4

# Early decades have few films, so one request covers several years.
PERIODS = [
    (1890, 1930),
    (1930, 1940),
    (1940, 1950),
    (1950, 1955),
    (1955, 1960),
    *((year, year + 1) for year in range(1960, 2028)),
]
NOTE = re.compile(r"\s*\((?:[^()]*영화|\d{4}년|소설|만화|애니메이션|비디오|OVA)\)$")
# Wikidata also counts music videos, filmed plays and television as films.
NOT_A_FILM = re.compile(
    r"\([^()]*(?:노래|음반|드라마|미니시리즈|연극|광고|프로그램|게임|밈|DVD|파일럿|시리즈)\)$"
)

QUERY = """
SELECT ?item (SAMPLE(?t) AS ?title) (MIN(?y) AS ?year) (SAMPLE(?s) AS ?sitelinks)
       (GROUP_CONCAT(DISTINCT ?o; separator="|") AS ?original)
       (GROUP_CONCAT(DISTINCT ?name; separator="|") AS ?directors)
       (GROUP_CONCAT(DISTINCT ?c; separator="|") AS ?countries) WHERE {{
  hint:Query hint:optimizer "None".
  ?item wdt:P577 ?date. hint:Prior hint:rangeSafe true.
  FILTER(?date >= "{start}-01-01T00:00:00Z"^^xsd:dateTime
         && ?date < "{end}-01-01T00:00:00Z"^^xsd:dateTime)
  ?page schema:about ?item; schema:isPartOf <https://ko.wikipedia.org/>; schema:name ?t.
  ?item wdt:P31/wdt:P279* wd:Q11424; wikibase:sitelinks ?s.
  BIND(YEAR(?date) AS ?y)
  OPTIONAL {{ ?item wdt:P1476 ?o. }}
  OPTIONAL {{
    ?item wdt:P57 ?director.
    OPTIONAL {{ ?director rdfs:label ?ko. FILTER(LANG(?ko) = "ko") }}
    OPTIONAL {{ ?director rdfs:label ?en. FILTER(LANG(?en) = "en") }}
    BIND(COALESCE(?ko, ?en) AS ?name)
  }}
  OPTIONAL {{ ?item wdt:P495 ?country. BIND(STRAFTER(STR(?country), "entity/") AS ?c) }}
}} GROUP BY ?item
"""

logger = logging.getLogger("build_film_index")


def fetch(client: httpx.Client, start: int, end: int, cache_dir: Path) -> list[dict[str, str]]:
    cache_file = cache_dir / f"{start}-{end}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))
    for attempt in range(1, ATTEMPTS + 1):
        started_at = time.perf_counter()
        try:
            response = client.get(
                SPARQL_URL, params={"query": QUERY.format(start=start, end=end), "format": "json"}
            )
            if response.status_code == 200:
                rows = [
                    {key: cell["value"] for key, cell in binding.items()}
                    for binding in response.json()["results"]["bindings"]
                ]
                cache_file.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
                logger.info(
                    "%d-%d: %d films in %.1fs",
                    start,
                    end,
                    len(rows),
                    time.perf_counter() - started_at,
                )
                time.sleep(PAUSE_SECONDS)
                return rows
            wait = int(response.headers.get("retry-after", 0)) or 15 * attempt
            logger.warning("%d-%d: HTTP %d, waiting %ds", start, end, response.status_code, wait)
        except (httpx.HTTPError, ValueError) as error:
            wait = 15 * attempt
            logger.warning("%d-%d: %s, waiting %ds", start, end, type(error).__name__, wait)
        time.sleep(wait)
    raise SystemExit(f"Wikidata did not answer for {start}-{end}. Run the script again to resume.")


def split(value: str | None) -> list[str]:
    return [part.strip() for part in (value or "").split("|") if part.strip()]


def clean(value: str) -> str:
    return " ".join(value.split())


def merge(periods: list[list[dict[str, str]]]) -> list[tuple[str, ...]]:
    films: dict[str, dict[str, object]] = {}
    for rows in periods:
        for row in rows:
            if NOT_A_FILM.search(row["title"]):
                continue
            item_id = row["item"].rsplit("/", 1)[-1]
            year = int(row["year"])
            known = films.get(item_id)
            if known:
                # A film shows up once per year it was released in. The first year is its year.
                known["year"] = min(int(str(known["year"])), year)
                continue
            title = clean(NOTE.sub("", row["title"])) or clean(row["title"])
            original = next(
                (clean(name) for name in split(row.get("original")) if clean(name) != title), ""
            )
            films[item_id] = {
                "title": title,
                "original": original,
                "year": year,
                "directors": "|".join(clean(name) for name in split(row.get("directors"))[:2]),
                "korean": "1" if SOUTH_KOREA in split(row.get("countries")) else "",
                "sitelinks": row.get("sitelinks", "0"),
            }
    return [
        (item_id, *(str(value) for value in film.values()))
        for item_id, film in sorted(films.items(), key=lambda entry: int(entry[0][1:]))
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    arguments = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    arguments.cache_dir.mkdir(parents=True, exist_ok=True)

    headers = {
        "User-Agent": get_settings().wikimedia_user_agent,
        "Accept": "application/sparql-results+json",
        "Accept-Encoding": "gzip",
    }
    with httpx.Client(timeout=65.0, headers=headers) as client:
        periods = [fetch(client, start, end, arguments.cache_dir) for start, end in PERIODS]

    films = merge(periods)
    lines = ["\t".join(COLUMNS), *("\t".join(film) for film in films)]
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    logger.info("Wrote %d films to %s", len(films), arguments.output)


if __name__ == "__main__":
    main()
