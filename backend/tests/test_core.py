import httpx
import pytest

from app.core.cache import TtlCache
from app.core.config import Settings
from app.core.text import clip
from app.providers.cooldown import Cooldown, retry_after_seconds
from app.providers.errors import CatalogProviderRateLimitError
from app.providers.matching import normalize_title, same_creator, same_title


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


def test_cache_expires_and_stays_within_its_limit() -> None:
    clock = FakeClock()
    cache: TtlCache[str, int] = TtlCache(ttl_seconds=10, max_entries=2, clock=clock)
    cache.set("a", 1)
    cache.set("b", 2)
    assert cache.get("a") == 1  # `a` is now the most recently used entry
    cache.set("c", 3)
    assert (cache.get("a"), cache.get("b"), cache.get("c")) == (1, None, 3)

    clock.now += 11
    assert cache.get("a") is None
    assert len(cache) == 1


def test_cooldown_counts_down_and_then_allows_requests() -> None:
    clock = FakeClock()
    cooldown = Cooldown(clock)
    cooldown.raise_if_active()
    cooldown.start(14)
    clock.now += 4
    with pytest.raises(CatalogProviderRateLimitError) as caught:
        cooldown.raise_if_active()
    assert caught.value.retry_after == 10
    clock.now += 10
    cooldown.raise_if_active()


@pytest.mark.parametrize(
    ("header", "expected"),
    [("14", 14), ("0", 1), ("99999", 120), ("", 5), ("Wed, 21 Oct 2026 07:28:00 GMT", 5)],
)
def test_retry_after_is_read_and_bounded(header: str, expected: int) -> None:
    response = httpx.Response(429, headers={"Retry-After": header} if header else {})
    assert retry_after_seconds(response) == expected


@pytest.mark.parametrize(
    ("left", "right", "expected"),
    [
        ("라라랜드", "라라 랜드", True),
        ("Amélie", "amelie", True),
        ("Ditto (250 Remix)", "Ditto", True),
        ("기생충", "괴물", False),
        # Titles without Latin or Hangul letters used to be reduced to "" and match each other.
        ("君の名は。", "君の名は", True),
        ("君の名は。", "夜に駆ける", False),
        ("がき", "かき", False),
        ("!!!", "???", False),
        (None, "괴물", False),
    ],
)
def test_same_title(left: str | None, right: str, expected: bool) -> None:
    assert same_title(left, right) is expected


def test_title_made_of_brackets_keeps_its_text() -> None:
    assert normalize_title("(500)") == "500"


def test_same_creator_accepts_joint_releases_only_with_a_name() -> None:
    assert same_creator("크러쉬 & 자이언티", "크러쉬")
    assert not same_creator("아이유", "윤하")
    assert not same_creator("아이유", "")


def test_clip_marks_the_cut_and_respects_the_limit() -> None:
    assert clip("짧은  제목", 10) == "짧은 제목"
    assert clip("가" * 30, 10) == "가" * 9 + "…"


@pytest.mark.parametrize(
    ("user_agent", "expected"),
    [
        ("TasteReport/0.1 (local-development)", False),
        ("TasteReport/0.1 (https://your-project.example)", False),
        ("TasteReport/0.1 (https://taste.example.org)", True),
        ("TasteReport/0.1 (hello@taste.example.org)", True),
    ],
)
def test_wikimedia_contact_detection(user_agent: str, expected: bool) -> None:
    settings = Settings(_env_file=None, wikimedia_user_agent=user_agent)
    assert settings.wikimedia_contact_configured is expected
