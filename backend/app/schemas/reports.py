from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

MOVIE_ROLES = {
    "movie_primary_genre": "self_reported_genre",
    "movie_life_movie": "core_positive_preference",
    "movie_life_movie_pitch": "user_expression",
    "movie_recent_favorite": "recent_positive_preference",
    "movie_outside_taste": "taste_expansion",
    "movie_not_for_me": "negative_boundary",
    "movie_favorite_character": "character_attachment",
    "movie_memorable_quote": "memory_fragment",
    "movie_friend_recommendation": "social_recommendation",
    "movie_friend_intention": "recommendation_intent",
    "movie_additional_favorites": "additional_positive_preference",
}

MUSIC_ROLES = {
    "music_primary_genre": "self_reported_genre",
    "music_favorite_artist": "favorite_artist",
    "music_primary_context": "listening_context",
    "music_decisive_element": "listening_priority",
    "music_recent_repeat": "recent_core_preference",
    "music_last_played": "weak_recent_signal",
    "music_drive_first_song": "social_context_choice",
    "music_study_song": "focus_context_choice",
    "music_way_home_song": "transition_context_choice",
    "music_additional_favorites": "additional_positive_preference",
}

# All the text of one request together. A long set of real answers has a few thousand characters. The
# limits of the single fields add up to about 70,000, and Claude charges for every one of them.
MAX_ANSWER_CHARACTERS = 8000


class AnswerContent(BaseModel):
    # `manual` is a title the user typed because the catalog was down or did not have it.
    provider: Literal["wikidata", "itunes", "manual"]
    provider_id: str = Field(min_length=1, max_length=100)
    item_type: Literal["movie", "artist", "track"]
    title: str = Field(min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=200)
    detail: str | None = Field(default=None, max_length=300)
    release_year: int | None = Field(default=None, ge=1800, le=2200)

    @property
    def characters(self) -> int:
        return sum(
            len(text or "") for text in (self.provider_id, self.title, self.subtitle, self.detail)
        )


class ReportAnswer(BaseModel):
    question_id: str = Field(min_length=1, max_length=80)
    role: str = Field(min_length=1, max_length=80)
    options: list[Annotated[str, Field(min_length=1, max_length=100)]] = Field(
        default_factory=list, max_length=20
    )
    contents: list[AnswerContent] = Field(default_factory=list, max_length=5)
    user_text: str | None = Field(default=None, max_length=300)
    skip_reason: Literal["forgot", "no_music", "no_specific_song"] | None = None
    skipped: bool = False

    @property
    def has_content(self) -> bool:
        """A reason for skipping counts: not listening to music while studying is an answer."""
        return bool(self.options or self.contents or self.user_text or self.skip_reason)

    @property
    def characters(self) -> int:
        return (
            sum(map(len, self.options))
            + sum(content.characters for content in self.contents)
            + len(self.user_text or "")
        )


class AnalyzeRequest(BaseModel):
    theme: Literal["movie", "music"]
    answers: list[ReportAnswer] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def validate_question_contract(self) -> "AnalyzeRequest":
        expected = MOVIE_ROLES if self.theme == "movie" else MUSIC_ROLES
        seen: set[str] = set()
        for answer in self.answers:
            if answer.question_id in seen:
                raise ValueError(f"duplicate question_id: {answer.question_id}")
            seen.add(answer.question_id)
            if expected.get(answer.question_id) != answer.role:
                raise ValueError(f"invalid question role: {answer.question_id}")
        if set(expected) != seen:
            raise ValueError("all theme questions must be included")
        if sum(answer.characters for answer in self.answers) > MAX_ANSWER_CHARACTERS:
            raise ValueError("answers are too long")
        return self


class CardEvidence(BaseModel):
    question_id: str
    observation: str = Field(min_length=3, max_length=200)


class CardAxis(BaseModel):
    left: str = Field(min_length=1, max_length=30)
    right: str = Field(min_length=1, max_length=30)
    score: int = Field(ge=0, le=100)


class CardCharacter(BaseModel):
    name: str = Field(min_length=2, max_length=30)
    emoji: str = Field(min_length=1, max_length=8)
    tagline: str = Field(min_length=5, max_length=80)
    keywords: list[Annotated[str, Field(min_length=1, max_length=20)]] = Field(
        min_length=3, max_length=3
    )
    visual_id: Literal["cat", "fox", "robot", "alien", "bear", "unicorn"]


FallbackReason = Literal[
    "not_configured", "timeout", "rate_limited", "unavailable", "invalid_output"
]


class ReportProvenance(BaseModel):
    """Where the card came from. Set by the server and never part of the model's schema."""

    generated_by: Literal["claude", "fallback"] = "claude"
    fallback_reason: FallbackReason | None = None


class MovieCard(BaseModel):
    """What Claude writes. It fills the fields from top to bottom, so the answers it builds on
    come first, then the finding, and the name last. `MusicCard` follows the same order.

    Claude counts characters only roughly. The page shows an observation or a highlight of any
    length, so those have much more room than the prompt asks for. A few characters too many used to
    cost the whole card and another four seconds."""

    theme: Literal["movie"] = "movie"
    evidence: list[CardEvidence] = Field(min_length=2, max_length=2)
    highlight: str = Field(min_length=10, max_length=240)
    one_liner: str = Field(min_length=10, max_length=100)
    character: CardCharacter
    axes: list[CardAxis] = Field(min_length=5, max_length=5)
    score: int = Field(ge=0, le=100)
    representative_title: str = Field(min_length=1, max_length=200)
    palette_id: Literal["electric_blue", "coral_night", "lime_cinema", "violet_dusk"]


class MusicCard(BaseModel):
    theme: Literal["music"] = "music"
    evidence: list[CardEvidence] = Field(min_length=2, max_length=2)
    highlight: str = Field(min_length=10, max_length=240)
    one_liner: str = Field(min_length=10, max_length=100)
    character: CardCharacter
    axes: list[CardAxis] = Field(min_length=5, max_length=5)
    rarity_percent: int = Field(ge=1, le=50)
    taste_age: int = Field(ge=10, le=70)
    taste_age_label: str = Field(min_length=3, max_length=50)
    teto_percent: int = Field(ge=0, le=100)
    energy_reason: str = Field(min_length=5, max_length=100)
    representative_title: str = Field(min_length=1, max_length=200)
    palette_id: Literal["midnight_violet", "neon_lime", "sunset_pop", "silver_wave"]


class MovieCardReport(MovieCard, ReportProvenance):
    """Movie card as returned by the API. The server works out the grade from the score."""

    grade: str = Field(min_length=1, max_length=10)


class MusicCardReport(MusicCard, ReportProvenance):
    """Music card as returned by the API. The server fills the other half of the energy."""

    egen_percent: int = Field(ge=0, le=100)

    @model_validator(mode="after")
    def validate_energy_balance(self) -> "MusicCardReport":
        if self.teto_percent + self.egen_percent != 100:
            raise ValueError("teto_percent and egen_percent must total 100")
        return self


Origin = Literal["korea", "global"]


# The drafts ask for a fixed number of works with one field each. The schema of a list cannot ask for
# ten, and Claude mostly stopped at three. It cannot leave out a field. They set no limits, because
# one empty title would cost the other nine. The server passes over what it cannot use.


class FilmIdea(BaseModel):
    title: str
    display_title: str
    # Required, though they can be null: the model may skip a field that has a default, and
    # without the director and the year two films with the same title cannot be told apart.
    creator: str | None
    release_year: int | None


class FilmDraft(BaseModel):
    # Written first, so the films follow from it.
    clue: str
    first: FilmIdea
    second: FilmIdea
    third: FilmIdea
    fourth: FilmIdea
    fifth: FilmIdea
    sixth: FilmIdea
    seventh: FilmIdea
    eighth: FilmIdea
    ninth: FilmIdea
    tenth: FilmIdea

    @property
    def films(self) -> list[FilmIdea]:
        return [value for _, value in self if isinstance(value, FilmIdea)]


class ArtistIdea(BaseModel):
    name: str
    origin: Origin


class ArtistDraft(BaseModel):
    # Claude goes through the picks one by one before it says what they have in common. Asked for
    # that alone, Haiku took a list of Korean artists with English names for a mixed one.
    picked: list[ArtistIdea]
    mix: Origin | Literal["both"]
    first: ArtistIdea
    second: ArtistIdea
    third: ArtistIdea
    fourth: ArtistIdea
    fifth: ArtistIdea
    sixth: ArtistIdea

    @property
    def in_market(self) -> list[ArtistIdea]:
        """Whoever picked only Korean artists, or none at all, gets suggestions of the same kind."""
        artists = [value for _, value in self if isinstance(value, ArtistIdea)]
        origins = {artist.origin for artist in self.picked}
        if len(origins) != 1:
            return artists
        return [artist for artist in artists if artist.origin in origins]


class Choice(BaseModel):
    number: int
    title: str
    reason: str
    genre: str


class ChoiceDraft(BaseModel):
    """One more than the page shows, in case one of them cannot be used."""

    first: Choice
    second: Choice
    third: Choice
    fourth: Choice

    @property
    def choices(self) -> list[Choice]:
        return [self.first, self.second, self.third, self.fourth]


class VerifiedRecommendation(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    display_title: str = Field(min_length=1, max_length=120)
    creator: str | None = Field(default=None, max_length=120)
    release_year: int | None = Field(default=None, ge=1800, le=2200)
    reason: str = Field(min_length=5, max_length=120)
    origin: Origin
    genre: str = Field(min_length=1, max_length=50)
    image_url: str | None = Field(default=None, max_length=1000)
    external_url: str | None = Field(default=None, max_length=1000)
    image_credit_label: str | None = Field(default=None, max_length=300)
    image_credit_url: str | None = Field(default=None, max_length=1000)


class RecommendationResponse(BaseModel):
    items: list[VerifiedRecommendation] = Field(default_factory=list, max_length=3)
    complete: bool
    message: str | None = Field(default=None, max_length=200)
    # False when asking again cannot help, for example without an API key.
    retryable: bool = True


class FanLineDraft(BaseModel):
    """Claude collects what it knows before it writes, so the line rests on something concrete."""

    is_known: bool
    facts: list[str]
    drafts: list[str]
    line: str | None


class FanLineResponse(BaseModel):
    """Both are empty when there is nothing to show."""

    about: str | None = None
    line: str | None = None


ReportResponse = MovieCardReport | MusicCardReport
