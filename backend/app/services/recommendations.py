"""What to watch or listen to next. Claude chooses, and a real catalog has the last word.

The two themes go in opposite directions. Claude Haiku knows films: we found every title it named,
so it names films and they are looked up. Of the songs it named we found fewer than half. It does
know artists, so it names those, and then chooses from the songs that Apple has of them.
"""

import re
import time
from collections.abc import Callable, Sequence
from typing import Protocol

from pydantic import BaseModel

from app.core.config import Settings
from app.core.text import clip
from app.prompts.recommendations import ARTIST_PROMPT, FILM_PROMPT, SONG_PROMPT
from app.providers.film_index import get_film_index
from app.providers.itunes import CatalogSong, ItunesMusicProvider
from app.providers.matching import TitleCandidate, normalize_title, same_title
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogItem
from app.schemas.reports import (
    AnalyzeRequest,
    AnswerContent,
    ArtistDraft,
    FilmDraft,
    FilmSuggestion,
    Origin,
    SongChoice,
    SongDraft,
    VerifiedRecommendation,
)
from app.services.report_analysis import build_analysis_payload

SHOWN = 3


class Ask(Protocol):
    async def __call__[T: BaseModel](self, system: str, content: str, shape: type[T]) -> T: ...


# The name of a step, when it started, and what came out of it.
Note = Callable[[str, float, str], None]


async def suggest_films(
    request: AnalyzeRequest,
    confirmed: list[VerifiedRecommendation],
    *,
    ask: Ask,
    note: Note,
    settings: Settings,
) -> None:
    """Adds to `confirmed`, so what is there by then can be shown when the time runs out."""
    picked = _picked(request)
    market = _market(picked)
    payload = build_analysis_payload(request) + _film_rules(picked, market)
    suggested: list[FilmSuggestion] = []
    for _ in range(2):
        draft = await ask(FILM_PROMPT, payload + _ask_for_others(suggested, confirmed), FilmDraft)
        started_at = time.perf_counter()
        films = [film for film in draft.films if market in (None, film.origin)]
        matches = await WikidataMovieProvider(settings).verify(
            [
                TitleCandidate(
                    titles=tuple(dict.fromkeys((film.title, film.display_title))),
                    creator=film.creator,
                    release_year=film.release_year,
                )
                for film in films
            ]
        )
        picked_ids = {content.provider_id for content in picked}
        seen = _series(*(content.title for content in picked))
        for item in confirmed:
            seen |= _series(item.display_title, item.title)
        known = len(confirmed)
        for film, match in zip(films, matches, strict=True):
            if match is None or match.provider_id in picked_ids:
                continue
            series = _series(match.title, match.original_title)
            if series & seen:
                continue
            seen |= series
            confirmed.append(_to_recommendation(match, film, film.origin))
        found = sum(match is not None for match in matches)
        note(
            "catalog",
            started_at,
            f"{len(films)} films of the right origin, {found} found, {len(confirmed) - known} new",
        )
        if len(confirmed) >= SHOWN:
            return
        suggested += draft.films


async def suggest_songs(
    request: AnalyzeRequest,
    confirmed: list[VerifiedRecommendation],
    *,
    ask: Ask,
    note: Note,
    settings: Settings,
) -> None:
    payload = build_analysis_payload(request)
    draft = await ask(ARTIST_PROMPT, payload, ArtistDraft)

    started_at = time.perf_counter()
    picked = _picked(request)
    heard = {
        normalize_title(content.title if content.item_type == "artist" else content.subtitle or "")
        for content in picked
    }
    seen = {normalize_title(content.title) for content in picked if content.item_type == "track"}
    artists = draft.in_market
    songs = await ItunesMusicProvider(settings).songs_by([artist.name for artist in artists])
    # Claude may write IU where the visitor picked 아이유. Apple's spelling is the visitor's.
    listed = [
        (song, artist.origin)
        for artist in artists
        for song in songs.get(artist.name, [])
        if not _names(artist.name, song.track.subtitle) & heard
        and not _names(song.track.title, song.track.original_title) & seen
    ]
    note("catalog", started_at, f"{len(artists)} artists of the right origin, {len(listed)} songs")
    if not listed:
        return

    lines = "\n".join(
        f"{number}. {song.track.title} — {song.track.subtitle} "
        f"({song.track.release_year or '연도 모름'}, {song.genre or '장르 모름'})"
        for number, (song, _) in enumerate(listed, 1)
    )
    choices = await ask(SONG_PROMPT, f"{payload}\n\n<songs>\n{lines}\n</songs>", SongDraft)
    others: list[VerifiedRecommendation] = []
    for choice in choices.songs:
        if (found := _find_song(choice, listed)) is None:
            continue
        track, origin = found
        shown = [item for item in (*confirmed, *others) if item.creator == track.subtitle]
        if any(item.display_title == track.title for item in shown):
            continue
        # A second song of the same artist only fills a gap.
        (others if shown else confirmed).append(_to_recommendation(track, choice, origin))
    confirmed += others


def _picked(request: AnalyzeRequest) -> list[AnswerContent]:
    return [content for answer in request.answers for content in answer.contents]


def _names(*titles: str | None) -> set[str]:
    return {key for title in titles if title and (key := normalize_title(title))}


def _series(*titles: str | None) -> set[str]:
    """`범죄도시 4` is a 범죄도시, and both `어벤져스: 엔드게임` and `어벤져스: 인피니티 워` are 어벤져스.
    Whoever picked one of them has most likely seen the others."""
    return _names(
        *(
            re.sub(r"\s*\d+$", "", title.partition(":")[0].rstrip()) or title
            for title in titles
            if title
        )
    )


def _market(picked: Sequence[AnswerContent]) -> Origin | None:
    """Whoever picked only Korean films, or none at all, gets suggestions of the same kind."""
    films = [get_film_index().get(content.provider_id) for content in picked]
    kinds = {film.is_korean if film else None for film in films}
    if kinds == {True}:
        return "korea"
    return "global" if kinds == {False} else None


def _film_rules(picked: Sequence[AnswerContent], market: Origin | None) -> str:
    """Goes to the end of the request. As a rule in the system prompt it was overlooked, and
    somebody who had picked ten films was offered three of them again."""
    mix: dict[Origin | None, str] = {
        "korea": "고른 영화가 모두 한국 영화이니, 추천도 모두 한국 영화(origin은 korea)로 고릅니다.",
        "global": "고른 영화가 모두 해외 영화이니, 추천도 모두 해외 영화(origin은 global)로 고릅니다.",
        None: "한국 영화와 해외 영화를 섞어 고릅니다.",
    }
    lines = ["넣지 않는 영화:"]
    if titles := ", ".join(dict.fromkeys(content.title for content in picked)):
        lines.append(f"- 이미 고른 영화: {titles}")
        lines.append("- 고른 영화와 같은 시리즈나 같은 세계관의 다른 영화")
    lines.append("- 이미 봤을 영화: 천만 관객을 넘긴 한국 영화, 아카데미 작품상을 받은 영화")
    return "\n".join(["\n", *lines, mix[market]])


def _ask_for_others(
    suggested: Sequence[FilmSuggestion], confirmed: Sequence[VerifiedRecommendation]
) -> str:
    """Without the names Claude would suggest the same films again."""
    if not suggested:
        return ""
    titles = ", ".join(film.display_title for film in suggested)
    return (
        f"\n앞서 적은 영화 가운데 {len(confirmed)}편만 쓸 수 있었습니다. 이 영화들도 빼고, 실제로 "
        f"있다고 확신하는 다른 영화로 다섯 편을 새로 적습니다: {titles}"
    )


def _find_song(
    choice: SongChoice, listed: Sequence[tuple[CatalogSong, Origin]]
) -> tuple[CatalogItem, Origin] | None:
    """The reason was written for the title, so the title decides when the number is another."""
    named = [
        (number, song.track, origin)
        for number, (song, origin) in enumerate(listed, 1)
        if same_title(song.track.title, choice.title)
    ]
    # Two artists can have a song of the same name. Then the number tells them apart.
    named.sort(key=lambda entry: entry[0] != choice.number)
    return named[0][1:] if named else None


def _to_recommendation(
    match: CatalogItem, written: FilmSuggestion | SongChoice, origin: Origin
) -> VerifiedRecommendation:
    """Facts come from the catalog. Only the reason, the origin and the genre come from Claude."""
    if match.item_type == "movie":
        credit = match.image_credit
        creator = match.detail
        credit_label = clip(f"{credit.creator} · {credit.license}", 300) if credit else None
        credit_url = str(credit.source_url) if credit else None
    else:
        creator = match.subtitle
        credit_label = "Apple iTunes" if match.image_url else None
        credit_url = str(match.external_url) if match.image_url and match.external_url else None
    return VerifiedRecommendation(
        title=clip(match.original_title or match.title, 120),
        display_title=clip(match.title, 120),
        creator=clip(creator, 120) if creator else None,
        release_year=match.release_year,
        reason=written.reason,
        origin=origin,
        genre=written.genre,
        image_url=str(match.image_url) if match.image_url else None,
        external_url=str(match.external_url) if match.external_url else None,
        image_credit_label=credit_label,
        image_credit_url=credit_url,
    )
