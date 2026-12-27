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


class AnswerContent(BaseModel):
    # `manual` is a title the user typed because the catalog was down or did not have it.
    provider: Literal["wikidata", "itunes", "manual"]
    provider_id: str = Field(min_length=1, max_length=100)
    item_type: Literal["movie", "artist", "track"]
    title: str = Field(min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=200)
    detail: str | None = Field(default=None, max_length=300)
    release_year: int | None = Field(default=None, ge=1800, le=2200)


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
        return self


class CardEvidence(BaseModel):
    question_id: str
    observation: str = Field(min_length=3, max_length=90)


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
    theme: Literal["movie"] = "movie"
    score: int = Field(ge=0, le=100)
    grade: str = Field(min_length=1, max_length=10)
    character: CardCharacter
    one_liner: str = Field(min_length=10, max_length=100)
    axes: list[CardAxis] = Field(min_length=5, max_length=5)
    highlight: str = Field(min_length=10, max_length=140)
    evidence: list[CardEvidence] = Field(min_length=2, max_length=2)
    representative_title: str = Field(min_length=1, max_length=200)
    palette_id: Literal["electric_blue", "coral_night", "lime_cinema", "violet_dusk"]


class MusicCard(BaseModel):
    theme: Literal["music"] = "music"
    character: CardCharacter
    one_liner: str = Field(min_length=10, max_length=100)
    rarity_percent: int = Field(ge=1, le=50)
    axes: list[CardAxis] = Field(min_length=5, max_length=5)
    highlight: str = Field(min_length=10, max_length=140)
    evidence: list[CardEvidence] = Field(min_length=2, max_length=2)
    representative_title: str = Field(min_length=1, max_length=200)
    palette_id: Literal["midnight_violet", "neon_lime", "sunset_pop", "silver_wave"]
    taste_age: int = Field(ge=10, le=70)
    taste_age_label: str = Field(min_length=3, max_length=50)
    teto_percent: int = Field(ge=0, le=100)
    egen_percent: int = Field(ge=0, le=100)
    energy_reason: str = Field(min_length=5, max_length=100)

    @model_validator(mode="after")
    def validate_energy_balance(self) -> "MusicCard":
        if self.teto_percent + self.egen_percent != 100:
            raise ValueError("teto_percent and egen_percent must total 100")
        return self


class MovieCardReport(MovieCard, ReportProvenance):
    """Movie card as returned by the API."""


class MusicCardReport(MusicCard, ReportProvenance):
    """Music card as returned by the API."""


class RecommendationCandidate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    creator: str | None = Field(default=None, max_length=120)
    release_year: int | None = Field(default=None, ge=1800, le=2200)
    reason: str = Field(min_length=5, max_length=80)
    origin: Literal["korea", "global"]
    genre: str = Field(min_length=1, max_length=50)
    display_title: str = Field(
        min_length=1,
        max_length=120,
        description=(
            "카드 표시 제목. 국내 음악의 외국어 제목은 필요할 때만 자연스러운 한국어 뜻, "
            "해외 음악은 title과 완전히 동일, 영화는 공식 한국 개봉명"
        ),
    )


class RecommendationDraft(BaseModel):
    input_market: Literal["korea", "global", "mixed"]
    # 후보 개수 부족은 전체 JSON 파싱 실패가 아니라 보정/부분 결과 조건이다.
    # 항목 자체의 필드는 엄격하게 유지하고 최종 응답은 검증된 상위 3개만 쓴다.
    candidates: list[RecommendationCandidate] = Field(default_factory=list, max_length=6)


class VerifiedRecommendation(RecommendationCandidate):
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


ReportResponse = MovieCardReport | MusicCardReport
