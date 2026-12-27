"""Rule-based card used when Claude cannot answer in time.

The card has two jobs. It must never fail, so every sentence is clipped to its schema limit.
It must still be about this person, so genres and choices move the axes, and the axes pick
the character. It never claims more than the answers say, and the API marks it `fallback`.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from statistics import median

from app.core.text import clip
from app.schemas.reports import (
    AnalyzeRequest,
    CardAxis,
    CardCharacter,
    CardEvidence,
    FallbackReason,
    MovieCardReport,
    MusicCardReport,
    ReportAnswer,
    ReportResponse,
)

Scores = tuple[float, float, float, float, float]

NEUTRAL: Scores = (50, 50, 50, 50, 50)
_ONE_LINER_LIMIT = 100
_OBSERVATION_LIMIT = 90
_KEYWORD_LIMIT = 20


@dataclass(frozen=True, slots=True)
class Axis:
    left: str
    right: str
    left_highlight: str
    right_highlight: str


@dataclass(frozen=True, slots=True)
class Archetype:
    """A character and the point on the five axes where it feels right."""

    center: Scores
    name: str
    emoji: str
    visual_id: str
    palette_id: str
    tagline: str
    keywords: tuple[str, str]
    phrase: str


MOVIE_AXES = (
    Axis(
        "사건 추진",
        "감정의 여운",
        "이야기가 앞으로 치고 나가는 속도를 즐기는 선택이 많았어요.",
        "줄거리보다 장면이 남기는 감정에 더 오래 머무는 선택이 많았어요.",
    ),
    Axis(
        "인물 중심",
        "세계·아이디어",
        "사건의 크기보다 그 안에 있는 사람을 따라가는 선택이 많았어요.",
        "인물만큼이나 새로운 세계의 규칙과 발상에 끌리는 선택이 많았어요.",
    ),
    Axis(
        "익숙한 안정감",
        "낯선 실험성",
        "좋아하는 결을 알고 있고, 그 안에서 편안하게 고르는 편이에요.",
        "익숙한 길에서 한 발짝 벗어난 영화에도 기꺼이 표를 끊는 편이에요.",
    ),
    Axis(
        "현실 밀착",
        "상상 확장",
        "정말 있을 법한 이야기의 무게를 가까이서 보는 선택이 많았어요.",
        "현실에 없는 풍경일수록 마음이 빨리 열리는 선택이 많았어요.",
    ),
    Axis(
        "명확한 결말",
        "열린 해석",
        "마지막에 시원하게 정리되는 이야기에서 만족을 얻는 편이에요.",
        "끝난 뒤에도 생각할 거리가 남는 이야기에 점수를 더 주는 편이에요.",
    ),
)

MUSIC_AXES = (
    Axis(
        "익숙함",
        "탐험성",
        "새 노래를 찾기보다 손에 익은 노래를 오래 아끼는 편이에요.",
        "늘 듣던 곳에서 조금 벗어난 노래에도 귀를 여는 편이에요.",
    ),
    Axis(
        "몰입형",
        "배경형",
        "노래를 틀어 두기보다 노래 안으로 들어가서 듣는 편이에요.",
        "하루의 장면마다 어울리는 배경음을 깔아 두는 편이에요.",
    ),
    Axis(
        "감정 중심",
        "사운드 중심",
        "소리의 화려함보다 노래가 건네는 감정에 먼저 반응하는 편이에요.",
        "가사보다 먼저 리듬과 소리의 질감에 몸이 반응하는 편이에요.",
    ),
    Axis(
        "일관형",
        "전환형",
        "상황이 바뀌어도 좋아하는 결을 꾸준히 지키는 편이에요.",
        "같은 하루 안에서도 순간에 맞춰 노래의 역할을 바꾸는 편이에요.",
    ),
    Axis(
        "개인 감상형",
        "함께 듣기형",
        "혼자 이어폰을 꽂는 순간에 가장 어울리는 선곡이 많았어요.",
        "누군가와 같이 들을 때 더 빛나는 선곡이 많았어요.",
    ),
)

MOVIE_GENRE_SCORES: Mapping[str, Scores] = {
    "드라마": (80, 18, 44, 20, 62),
    "코미디": (40, 28, 24, 36, 20),
    "로맨스": (86, 16, 30, 34, 44),
    "액션": (10, 42, 28, 60, 16),
    "스릴러·미스터리": (26, 54, 60, 38, 68),
    "범죄": (22, 34, 48, 16, 44),
    "SF": (36, 84, 66, 88, 64),
    "판타지": (48, 74, 50, 94, 34),
    "공포": (28, 58, 72, 62, 60),
    "애니메이션": (62, 44, 38, 84, 32),
    "다큐멘터리": (54, 46, 60, 4, 60),
}
OTHER_MOVIE_GENRE: Scores = (54, 50, 74, 50, 58)

MUSIC_GENRE_SCORES: Mapping[str, Scores] = {
    "발라드": (28, 32, 12, 28, 24),
    "팝": (40, 52, 46, 54, 62),
    "힙합·랩": (56, 40, 64, 50, 58),
    "R&B·소울": (56, 42, 38, 42, 30),
    "록": (46, 24, 62, 42, 58),
    "댄스·일렉트로닉": (58, 54, 84, 58, 82),
    "재즈": (68, 62, 64, 44, 32),
    "클래식": (48, 46, 62, 28, 18),
    "포크·어쿠스틱": (42, 46, 22, 34, 26),
    "트로트": (20, 48, 26, 26, 76),
    "장르를 잘 모르겠어요": (50, 56, 44, 68, 48),
}
OTHER_MUSIC_GENRE: Scores = (74, 48, 52, 60, 42)

# How much one answer moves each axis.
CONTEXT_SHIFTS: Mapping[str, Scores] = {
    "이동할 때": (0, 6, 0, 4, 0),
    "공부·작업할 때": (0, 14, 0, 0, -4),
    "운동할 때": (0, 4, 10, 0, 0),
    "집안일 할 때": (0, 12, 0, 0, 0),
    "혼자 쉴 때": (0, -6, -2, 0, -10),
    "잠들기 전": (0, 4, -8, 0, -10),
    "친구들과 있을 때": (0, 0, 4, 0, 18),
    "음악에만 집중할 때": (4, -18, 0, 0, -6),
    "그때그때 달라요": (0, 0, 0, 14, 0),
}
PRIORITY_SHIFTS: Mapping[str, Scores] = {
    "가사": (0, -8, -14, 0, -4),
    "목소리·음색": (0, -4, -8, 0, 0),
    "멜로디": (0, 0, -4, 0, 0),
    "비트·리듬": (0, 0, 14, 0, 4),
    "악기·사운드": (4, -4, 16, 0, 0),
    "전체적인 분위기": (0, 8, 0, 4, 0),
    "유행·화제성": (4, 0, 0, 6, 8),
    "익숙함": (-14, 0, 0, -6, 0),
    "그냥 좋으면 들어요": (0, 0, 0, 8, 0),
}

MOVIE_ARCHETYPES = (
    Archetype(
        (84, 18, 42, 24, 60),
        "엔딩 크레딧 지킴이",
        "🎞️",
        "fox",
        "coral_night",
        "불이 켜진 뒤에도 남은 감정을 천천히 정리하고 일어나는 관객이에요.",
        ("여운 보관", "인물 몰입"),
        "마음에 남은 장면을 오래 간직하는 취향이에요.",
    ),
    Archetype(
        (36, 82, 64, 88, 62),
        "설정집 탐독가",
        "🛸",
        "alien",
        "electric_blue",
        "새로운 세계의 규칙을 발견할 때 가장 눈이 반짝이는 관객이에요.",
        ("세계관 탐험", "상상 확장"),
        "처음 보는 세계의 규칙을 읽어 내는 취향이에요.",
    ),
    Archetype(
        (24, 46, 56, 26, 60),
        "단서 수집 탐정",
        "🔍",
        "cat",
        "violet_dusk",
        "지나가는 소품 하나도 놓치지 않고 이야기의 빈칸을 채우는 관객이에요.",
        ("단서 수집", "반전 대기"),
        "이야기의 빈칸을 직접 채우는 취향이에요.",
    ),
    Archetype(
        (12, 40, 28, 58, 18),
        "오프닝 5분 점화러",
        "💥",
        "robot",
        "lime_cinema",
        "첫 장면부터 속도가 붙는 영화에 바로 시동이 걸리는 관객이에요.",
        ("빠른 시동", "시원한 결말"),
        "첫 장면부터 속도가 붙는 이야기를 고르는 취향이에요.",
    ),
    Archetype(
        (62, 24, 26, 36, 28),
        "해피엔딩 저금통",
        "🍿",
        "bear",
        "coral_night",
        "웃고 설렌 장면을 모아 두었다가 지친 날 꺼내 보는 관객이에요.",
        ("따뜻한 마무리", "다시 보기"),
        "웃고 설렌 장면을 차곡차곡 모으는 취향이에요.",
    ),
    Archetype(
        (54, 60, 44, 92, 34),
        "꿈속 티켓 수집가",
        "🎠",
        "unicorn",
        "violet_dusk",
        "현실에는 없는 풍경 앞에서 마음이 가장 빨리 열리는 관객이에요.",
        ("꿈같은 풍경", "동심 충전"),
        "현실 밖의 풍경으로 떠나는 취향이에요.",
    ),
    Archetype(
        (56, 34, 56, 8, 58),
        "현실 기록 관찰자",
        "📽️",
        "cat",
        "lime_cinema",
        "정말 있었을 법한 이야기의 무게를 가볍게 넘기지 않는 관객이에요.",
        ("현실 관찰", "사람 이야기"),
        "있을 법한 이야기를 가까이서 들여다보는 취향이에요.",
    ),
    Archetype(
        (28, 58, 76, 60, 62),
        "불 꺼진 객석의 모험가",
        "🕯️",
        "alien",
        "electric_blue",
        "다들 눈을 가리는 순간에 오히려 눈을 크게 뜨는 관객이에요.",
        ("낯선 긴장감", "장르 모험"),
        "낯선 긴장감 쪽으로 먼저 걸어가는 취향이에요.",
    ),
)

MUSIC_ARCHETYPES = (
    Archetype(
        (30, 40, 22, 42, 28),
        "감정 온도를 맞추는 DJ",
        "🎧",
        "cat",
        "midnight_violet",
        "지금 필요한 온도를 알아채고 알맞은 한 곡을 꺼내는 DJ예요.",
        ("감정 온도", "상황별 선곡"),
        "그날의 온도에 맞는 한 곡을 찾아내는 취향이에요.",
    ),
    Archetype(
        (38, 18, 8, 30, 18),
        "가사 한 줄 밑줄러",
        "✍️",
        "fox",
        "silver_wave",
        "노래가 끝나도 가사 한 줄을 오래 붙잡고 있는 리스너예요.",
        ("가사 밑줄", "깊은 몰입"),
        "가사 한 줄에 오래 머무는 취향이에요.",
    ),
    Archetype(
        (54, 44, 86, 54, 66),
        "비트 먼저 점화러",
        "⚡",
        "robot",
        "neon_lime",
        "첫 마디가 떨어지기도 전에 고개부터 끄덕이는 리스너예요.",
        ("리듬 우선", "에너지 충전"),
        "리듬이 시작되는 순간을 놓치지 않는 취향이에요.",
    ),
    Archetype(
        (30, 50, 44, 46, 84),
        "뒷좌석 떼창 담당",
        "🚗",
        "bear",
        "sunset_pop",
        "다 같이 따라 부를 한 곡을 가장 빨리 찾아내는 리스너예요.",
        ("떼창 예약", "함께 듣기"),
        "여럿이 함께 부를 순간을 아는 취향이에요.",
    ),
    Archetype(
        (76, 46, 58, 68, 46),
        "플레이리스트 탐험가",
        "🛰️",
        "alien",
        "neon_lime",
        "추천 목록의 끝까지 내려가서 낯선 이름을 눌러 보는 리스너예요.",
        ("새 이름 발견", "장르 횡단"),
        "낯선 노래 쪽으로 한 칸 더 내려가 보는 취향이에요.",
    ),
    Archetype(
        (12, 32, 36, 18, 38),
        "한 곡 반복 재생러",
        "🔁",
        "bear",
        "silver_wave",
        "마음에 든 한 곡을 닳도록 들어도 여전히 처음처럼 좋아하는 리스너예요.",
        ("무한 반복", "오래 아끼기"),
        "좋아하는 한 곡을 끝까지 아끼는 취향이에요.",
    ),
    Archetype(
        (54, 86, 50, 44, 28),
        "작업실 BGM 큐레이터",
        "☕",
        "cat",
        "silver_wave",
        "튀지 않으면서 하루를 받쳐 주는 소리를 기막히게 골라내는 리스너예요.",
        ("배경음 장인", "집중 모드"),
        "하루의 배경을 고르게 깔아 주는 취향이에요.",
    ),
    Archetype(
        (48, 28, 68, 50, 82),
        "무대 맨 앞줄 응원단",
        "🎤",
        "unicorn",
        "sunset_pop",
        "노래를 듣는 순간 이미 무대 앞까지 달려가 있는 리스너예요.",
        ("무대 체질", "텐션 상승"),
        "듣는 자리를 공연장으로 바꾸는 취향이에요.",
    ),
)

# People hear the most new music around nineteen, so the median release year hints at an "age".
_PEAK_LISTENING_AGE = 19


def build_fallback_report(
    request: AnalyzeRequest,
    reason: FallbackReason = "unavailable",
    *,
    current_year: int | None = None,
) -> ReportResponse:
    answers = {answer.question_id: answer for answer in request.answers}
    if request.theme == "movie":
        return _movie_report(answers, reason)
    return _music_report(answers, reason, current_year or datetime.now(UTC).year)


def _movie_report(answers: Mapping[str, ReportAnswer], reason: FallbackReason) -> MovieCardReport:
    genres = answers["movie_primary_genre"].options
    genre_names = _names(answers["movie_primary_genre"])
    scores = _shift(
        _average([MOVIE_GENRE_SCORES.get(genre, OTHER_MOVIE_GENRE) for genre in genres]),
        [
            (6, 0, 0, 0, 2) if answers["movie_life_movie_pitch"].user_text else NEUTRAL_SHIFT,
            (0, 0, 9, 0, 0) if answers["movie_outside_taste"].contents else (0, 0, -5, 0, 0),
            (0, -9, 0, 0, 0) if answers["movie_favorite_character"].contents else NEUTRAL_SHIFT,
            (6, 0, 0, 0, 3) if answers["movie_memorable_quote"].contents else NEUTRAL_SHIFT,
            (0, 0, 7, 0, 0) if len(genres) >= 5 else NEUTRAL_SHIFT,
        ],
    )
    archetype = _closest(scores, MOVIE_ARCHETYPES)
    favorite = _first_title(answers, "movie_life_movie", "movie_recent_favorite")
    genre_label = _genre_label(genre_names, "장르 밖 취향")
    outside = _first_title(answers, "movie_outside_taste")

    evidence = [
        _observation(
            "movie_life_movie",
            favorite if answers["movie_life_movie"].contents else None,
            "‘{}’ 한 편을 인생 영화로 골랐어요.",
            "인생 영화는 이번 답변에서 비워 두었어요.",
        ),
        _observation(
            "movie_outside_taste",
            outside,
            "평소 장르 밖에서는 ‘{}’ 한 편이 의외로 좋았다고 했어요.",
        )
        if outside
        else _observation(
            "movie_primary_genre",
            " · ".join(genre_names[:3]) or None,
            "좋아하는 장르로 ‘{}’ 쪽을 직접 골랐어요.",
            "보기에 없는 장르를 좋아한다고 답했어요."
            if genres
            else "좋아하는 장르는 이번 답변에서 비워 두었어요.",
        ),
    ]
    answered = sum(answer.has_content for answer in answers.values())
    score = _clarity(scores, answered)
    return MovieCardReport(
        generated_by="fallback",
        fallback_reason=reason,
        score=score,
        grade=grade_for(score),
        character=_character(archetype, genre_label),
        one_liner=_one_liner(favorite, archetype.phrase),
        axes=_axes(MOVIE_AXES, scores),
        highlight=_highlight(MOVIE_AXES, scores),
        evidence=evidence,
        representative_title=favorite or "나의 영화 선택",
        palette_id=archetype.palette_id,
    )


def _music_report(
    answers: Mapping[str, ReportAnswer], reason: FallbackReason, current_year: int
) -> MusicCardReport:
    genres = answers["music_primary_genre"].options
    contexts = answers["music_primary_context"].options
    priorities = answers["music_decisive_element"].options
    tracks = [
        content
        for answer in answers.values()
        for content in answer.contents
        if content.item_type == "track"
    ]
    artists = [track.subtitle for track in tracks if track.subtitle]
    repeats = len(artists) - len(set(artists))

    scores = _shift(
        _average([MUSIC_GENRE_SCORES.get(genre, OTHER_MUSIC_GENRE) for genre in genres]),
        [
            *(CONTEXT_SHIFTS.get(context, NEUTRAL_SHIFT) for context in contexts),
            *(PRIORITY_SHIFTS.get(priority, NEUTRAL_SHIFT) for priority in priorities),
            (-min(repeats, 4) * 3, 0, 0, -min(repeats, 4) * 4, 0),
        ],
    )
    archetype = _closest(scores, MUSIC_ARCHETYPES)
    favorite = _first_title(
        answers, "music_recent_repeat", "music_way_home_song", "music_drive_first_song"
    )
    genre_label = _genre_label(_names(answers["music_primary_genre"]), "장르 자유석")
    priority = next(iter(_names(answers["music_decisive_element"])), None)

    evidence = [
        _observation(
            "music_recent_repeat",
            _first_title(answers, "music_recent_repeat"),
            "요즘 많이 듣는 노래로 ‘{}’ 한 곡을 먼저 골랐어요.",
            "요즘 많이 듣는 노래는 이번 답변에서 비워 두었어요.",
        ),
        _observation(
            "music_decisive_element",
            priority,
            "기준을 따지기보다 ‘{}’라고 답했어요."
            if priority == "그냥 좋으면 들어요"
            else "노래를 들을 때 ‘{}’ 쪽을 눈여겨본다고 답했어요.",
            "보기에 없는 기준으로 노래를 고른다고 답했어요."
            if priorities
            else "노래를 고르는 기준은 이번 답변에서 비워 두었어요.",
        ),
    ]
    teto = _clamp(50 + (scores[2] - 50) * 0.6 + (scores[4] - 50) * 0.35, 12, 88)
    taste_age, taste_age_label = _taste_age(
        [track.release_year for track in tracks if track.release_year], current_year
    )
    energy = "비트와 직진하는 힘" if teto >= 50 else "감정과 여운"
    return MusicCardReport(
        generated_by="fallback",
        fallback_reason=reason,
        character=_character(archetype, genre_label),
        one_liner=_one_liner(favorite, archetype.phrase),
        rarity_percent=_clamp(38 - len(genres) * 4 - (scores[0] - 50) * 0.35, 4, 45),
        axes=_axes(MUSIC_AXES, scores),
        highlight=_highlight(MUSIC_AXES, scores),
        evidence=evidence,
        representative_title=favorite or "나의 플레이리스트",
        palette_id=archetype.palette_id,
        taste_age=taste_age,
        taste_age_label=taste_age_label,
        teto_percent=teto,
        egen_percent=100 - teto,
        energy_reason=clip(
            f"고른 장르({clip(genre_label, 20)})와 듣는 기준을 합치면 {energy} 쪽이 조금 더 커요.",
            100,
        ),
    )


NEUTRAL_SHIFT: Scores = (0, 0, 0, 0, 0)


def _average(rows: Sequence[Scores]) -> Scores:
    if not rows:
        return NEUTRAL
    return tuple(sum(column) / len(rows) for column in zip(*rows, strict=True))


def _shift(base: Scores, shifts: Sequence[Scores]) -> Scores:
    # Keep off the very ends: five answers cannot prove an absolute.
    return tuple(
        min(max(value + sum(column), 6), 94)
        for value, column in zip(base, zip(*shifts, strict=True), strict=True)
    )


def _closest(scores: Scores, archetypes: Sequence[Archetype]) -> Archetype:
    return min(
        archetypes,
        key=lambda item: sum(
            (score - center) ** 2 for score, center in zip(scores, item.center, strict=True)
        ),
    )


def _axes(axes: Sequence[Axis], scores: Scores) -> list[CardAxis]:
    return [
        CardAxis(left=axis.left, right=axis.right, score=round(score))
        for axis, score in zip(axes, scores, strict=True)
    ]


def _highlight(axes: Sequence[Axis], scores: Scores) -> str:
    axis, score = max(zip(axes, scores, strict=True), key=lambda pair: abs(pair[1] - 50))
    return axis.right_highlight if score >= 50 else axis.left_highlight


def _character(archetype: Archetype, genre_label: str) -> CardCharacter:
    return CardCharacter(
        name=archetype.name,
        emoji=archetype.emoji,
        tagline=archetype.tagline,
        keywords=[clip(genre_label, _KEYWORD_LIMIT), *archetype.keywords],
        visual_id=archetype.visual_id,
    )


def _one_liner(title: str | None, phrase: str) -> str:
    if not title:
        return phrase
    room = _ONE_LINER_LIMIT - len(phrase) - len("‘’에서 시작해 ")
    return f"‘{clip(title, room)}’에서 시작해 {phrase}"


def _observation(
    question_id: str, value: str | None, template: str, empty: str = "이번 답변에서 비워 두었어요."
) -> CardEvidence:
    # The value always sits in quotes before a fixed noun. Korean particles change with the
    # last letter ("을/를"), and a fixed noun keeps them right for any title.
    room = _OBSERVATION_LIMIT - len(template.format(""))
    return CardEvidence(
        question_id=question_id,
        observation=template.format(clip(value, room)) if value else empty,
    )


def _first_title(answers: Mapping[str, ReportAnswer], *question_ids: str) -> str | None:
    return next(
        (answers[key].contents[0].title for key in question_ids if answers[key].contents), None
    )


def _names(answer: ReportAnswer) -> list[str]:
    """The picked options, with the words of the visitor in place of "기타", which says nothing."""
    names = [answer.user_text if option.startswith("기타") else option for option in answer.options]
    return [name for name in names if name]


def _genre_label(names: Sequence[str], other_label: str) -> str:
    """Use the first genre as a keyword."""
    return next((name for name in names if name != "장르를 잘 모르겠어요"), other_label)


def _clarity(scores: Scores, answered: int) -> int:
    spread = sum(abs(score - 50) for score in scores) / len(scores)
    return _clamp(50 + answered * 2.2 + spread * 0.7, 60, 96)


def grade_for(score: int) -> str:
    for minimum, grade in ((90, "S"), (82, "A+"), (74, "A"), (66, "B+")):
        if score >= minimum:
            return grade
    return "B"


def _taste_age(years: Sequence[int], current_year: int) -> tuple[int, str]:
    if not years:
        return 24, "플레이리스트가 천천히 자라는 나이"
    middle = median(years)
    age = _clamp(_PEAK_LISTENING_AGE + current_year - middle, 15, 68)
    labels = (
        (current_year - 1, "신곡 알림부터 켜 두는 나이"),
        (2015, "스트리밍 보관함이 두둑한 나이"),
        (2005, "MP3에 담던 노래를 아직 외우는 나이"),
        (1995, "CD 가사집을 넘겨 본 듯한 나이"),
    )
    label = next((text for since, text in labels if middle >= since), "테이프를 되감던 시절의 나이")
    return age, label


def _clamp(value: float, low: int, high: int) -> int:
    return min(max(round(value), low), high)
