"""What to watch or listen to next.

Claude names candidates, a catalog says which of them exist, and from those Claude chooses and
writes the reasons. One request for all of it did not work with Haiku. We found fewer than half of the
songs it named, and its films were often the ones that the visitor had picked. It does know artists,
so it names those, and the songs come from the catalog.
"""

import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.text import clip
from app.prompts.recommendations import (
    ARTIST_PROMPT,
    FILM_CHOICE_PROMPT,
    FILM_PROMPT,
    REASON_REMINDER,
    SONG_CHOICE_PROMPT,
)
from app.providers.film_index import get_film_index
from app.providers.itunes import ItunesMusicProvider
from app.providers.matching import TitleCandidate, normalize_title, same_title
from app.providers.wikidata import WikidataMovieProvider
from app.schemas.catalog import CatalogItem
from app.schemas.reports import (
    AnalyzeRequest,
    AnswerContent,
    ArtistDraft,
    Choice,
    ChoiceDraft,
    FilmDraft,
    FilmIdea,
    Origin,
    VerifiedRecommendation,
)
from app.services.report_analysis import build_analysis_payload

SHOWN = 3


class Ask(Protocol):
    async def __call__[T: BaseModel](self, system: str, content: str, shape: type[T]) -> T: ...


# The name of a step, when it started, and what came out of it.
Note = Callable[[str, float, str], None]


@dataclass(frozen=True, slots=True)
class _Candidate:
    """A work that exists and that the visitor did not pick."""

    work: CatalogItem
    origin: Origin
    genre: str | None = None

    def __str__(self) -> str:
        by = self.work.detail if self.work.item_type == "movie" else self.work.subtitle
        facts = ", ".join(str(fact) for fact in (self.work.release_year, self.genre) if fact)
        return f"{self.work.title} — {by or '만든 사람 모름'}" + (f" ({facts})" if facts else "")


async def suggest(
    request: AnalyzeRequest, *, ask: Ask, note: Note, settings: Settings
) -> list[VerifiedRecommendation]:
    is_film = request.theme == "movie"
    find = _find_films if is_film else _find_songs
    listed = await find(request, ask=ask, note=note, settings=settings)
    if not listed:
        return []

    lines = "\n".join(f"{number}. {candidate}" for number, candidate in enumerate(listed, 1))
    draft = await ask(
        FILM_CHOICE_PROMPT if is_film else SONG_CHOICE_PROMPT,
        f"{build_analysis_payload(request)}\n\n<works>\n{lines}\n</works>\n\n{REASON_REMINDER}",
        ChoiceDraft,
    )
    chosen: list[VerifiedRecommendation] = []
    others: list[VerifiedRecommendation] = []
    for choice in draft.choices:
        if (candidate := _find_choice(choice, listed)) is None:
            continue
        try:
            item = _to_recommendation(candidate, choice)
        except ValidationError:  # no reason, or one that does not fit the page
            continue
        by_the_same = [one for one in (*chosen, *others) if one.creator == item.creator]
        if any(one.display_title == item.display_title for one in by_the_same):
            continue
        # A second work of the same director or artist only fills a gap, and so does an odd reason.
        odd = _mistakes_the_reader(item.reason, _picked(request))
        (others if by_the_same or odd else chosen).append(item)
    return [*chosen, *others][:SHOWN]


async def _find_films(
    request: AnalyzeRequest, *, ask: Ask, note: Note, settings: Settings
) -> list[_Candidate]:
    picked = _picked(request)
    picked_ids = {content.provider_id for content in picked}
    seen = _series(*(content.title for content in picked))
    market = _market(picked)
    listed: list[_Candidate] = []
    named: list[str] = []
    for _ in range(2):
        rules = _film_rules(picked, named, market)
        draft = await ask(FILM_PROMPT, build_analysis_payload(request) + rules, FilmDraft)
        started_at = time.perf_counter()
        matches = await WikidataMovieProvider(settings).verify(
            [
                TitleCandidate(titles, film.creator, film.release_year)
                for film in draft.films
                if (titles := _titles(film))
            ]
        )
        for match in matches:
            if match is None or match.provider_id in picked_ids:
                continue
            series = _series(match.title, match.original_title)
            # Films that the list does not have lack a Korean article, so they are hardly Korean.
            film = get_film_index().get(match.provider_id)
            origin: Origin = "korea" if film and film.is_korean else "global"
            if series & seen or market not in (None, origin):
                continue
            seen |= series
            listed.append(_Candidate(match, origin))
        found = sum(match is not None for match in matches)
        note(
            "catalog",
            started_at,
            f"{found} of {len(matches)} films found, {len(listed)} to choose from",
        )
        if len(listed) >= SHOWN:
            break
        named += [_titles(film)[-1] for film in draft.films if _titles(film)]
    return listed


async def _find_songs(
    request: AnalyzeRequest, *, ask: Ask, note: Note, settings: Settings
) -> list[_Candidate]:
    draft = await ask(ARTIST_PROMPT, build_analysis_payload(request), ArtistDraft)
    started_at = time.perf_counter()
    picked = _picked(request)
    heard = {
        normalize_title(content.title if content.item_type == "artist" else content.subtitle or "")
        for content in picked
    }
    seen = _names(*(content.title for content in picked if content.item_type == "track"))
    artists = draft.in_market
    songs = await ItunesMusicProvider(settings).songs_by([artist.name for artist in artists])
    # Claude may write IU where the visitor picked 아이유. Apple's spelling is the visitor's.
    listed = [
        _Candidate(song.track, artist.origin, song.genre)
        for artist in artists
        for song in songs.get(artist.name, [])
        if not _names(artist.name, song.track.subtitle) & heard
        and not _names(song.track.title, song.track.original_title) & seen
    ]
    note(
        "catalog",
        started_at,
        f"{len(artists)} artists of the right origin, {len(listed)} songs to choose from",
    )
    return listed


def _picked(request: AnalyzeRequest) -> list[AnswerContent]:
    return [content for answer in request.answers for content in answer.contents]


def _titles(film: FilmIdea) -> tuple[str, ...]:
    """The original title and the Korean one. Claude may give the same twice, or leave one empty."""
    return tuple(dict.fromkeys(filter(None, (film.title.strip(), film.display_title.strip()))))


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


def _film_rules(
    picked: Sequence[AnswerContent], named: Sequence[str], market: Origin | None
) -> str:
    """Goes to the end of the request. As a rule in the system prompt it was overlooked, and
    somebody who had picked ten films was offered three of them again."""
    mix: dict[Origin | None, str] = {
        "korea": "고른 영화가 모두 한국 영화이니, 열 편도 모두 한국 영화로 적습니다.",
        "global": "고른 영화가 모두 해외 영화이니, 열 편도 모두 해외 영화로 적습니다.",
        None: "한국 영화와 해외 영화를 섞어 적습니다.",
    }
    lines = [mix[market]]
    if titles := ", ".join(dict.fromkeys([*(content.title for content in picked), *named])):
        lines.append(f"이미 본 영화이니 같은 시리즈와 세계관까지 빼고 적습니다: {titles}")
    return "\n\n" + "\n".join(lines)


def _find_choice(choice: Choice, listed: Sequence[_Candidate]) -> _Candidate | None:
    """The reason was written for the title, so the title decides when the number is another."""
    fitting = [
        (number, candidate)
        for number, candidate in enumerate(listed, 1)
        if same_title(candidate.work.title, choice.title)
    ]
    # Two artists can have a song of the same name. Then the number tells them apart.
    return min(fitting, key=lambda entry: entry[0] != choice.number)[1] if fitting else None


def _mistakes_the_reader(reason: str, picked: Sequence[AnswerContent]) -> bool:
    """Now and then Haiku takes the visitor for the singer they picked (`백예린님이 고르셨으니`) or
    speaks about them (`이 사람과 닿아 있어요`)."""
    singers = {one.title if one.item_type == "artist" else one.subtitle for one in picked}
    return "이 사람" in reason or any(
        f"{singer}님{particle}" in reason
        for singer in singers
        if singer
        for particle in ("이", "은", "도", "께서")
    )


def _to_recommendation(candidate: _Candidate, choice: Choice) -> VerifiedRecommendation:
    """Facts come from the catalog. Only the reason and the genre come from Claude."""
    work = candidate.work
    if work.item_type == "movie":
        credit = work.image_credit
        creator = work.detail
        credit_label = clip(f"{credit.creator} · {credit.license}", 300) if credit else None
        credit_url = str(credit.source_url) if credit else None
    else:
        creator = work.subtitle
        credit_label = "Apple iTunes" if work.image_url else None
        credit_url = str(work.external_url) if work.image_url and work.external_url else None
    return VerifiedRecommendation(
        title=clip(work.original_title or work.title, 120),
        display_title=clip(work.title, 120),
        creator=clip(creator, 120) if creator else None,
        release_year=work.release_year,
        reason=choice.reason,
        origin=candidate.origin,
        genre=choice.genre,
        image_url=str(work.image_url) if work.image_url else None,
        external_url=str(work.external_url) if work.external_url else None,
        image_credit_label=credit_label,
        image_credit_url=credit_url,
    )
