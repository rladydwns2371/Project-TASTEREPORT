"""Keeps the bill for Claude within limits, whoever calls the public API and however often.

The counts live in this process. One server therefore keeps to the budget exactly, several servers
have one budget each, and a restart starts from zero. The spend limit in the Anthropic Console is the
last line of defence and has to be set as well.
"""

import logging
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from datetime import UTC, datetime, timedelta, timezone
from ipaddress import IPv6Address, ip_address
from typing import Literal

from starlette.requests import Request

from app.core.config import Settings, get_settings
from app.providers.ai_errors import AnalysisNotConfiguredError, AnalysisRateLimitError

logger = logging.getLogger(__name__)

Step = Literal["card", "recommendations", "fan_line"]

# Dollars for a million tokens of input and output, for prompts of up to 100,000 tokens.
# https://platform.claude.com/docs/en/about-claude/pricing (read on 2026-12-29)
PRICES = {"claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-6": (2.00, 10.00)}
# A model without an entry is counted as an expensive one, so a new setting cannot hide its cost.
UNKNOWN_PRICE = (8.00, 40.00)

# How much of a budget may be gone before a step stops. The extras go first and the card goes last:
# one fan line costs as much as three visitors' cards and recommendations.
SHARES: dict[Step, float] = {"fan_line": 0.5, "recommendations": 0.85, "card": 1.0}

KOREA = timezone(timedelta(hours=9))
HOUR_SECONDS = 3600.0
DAY_SECONDS = 24 * HOUR_SECONDS
MAX_VISITORS = 20_000


def cost_of(model: str, input_tokens: int, output_tokens: int) -> float:
    input_price, output_price = PRICES.get(model, UNKNOWN_PRICE)
    return (input_tokens * input_price + output_tokens * output_price) / 1_000_000


class AiGuard:
    def __init__(
        self,
        *,
        clock: Callable[[], float] = time.monotonic,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._clock = clock
        self._now = now
        self.clear()

    def clear(self) -> None:
        self._day = self._month = ""
        self.spent_today = self.spent_this_month = 0.0
        self._warned: set[str] = set()
        self._visits: OrderedDict[str, deque[float]] = OrderedDict()

    def admit(self, settings: Settings, step: Step, visitor: str | None) -> None:
        """Raises one of the errors that already lead to the rule-based card."""
        if not settings.ai_enabled:
            raise AnalysisNotConfiguredError
        self._turn_page()
        share = SHARES[step]
        if (
            self.spent_today >= settings.ai_daily_budget_usd * share
            or self.spent_this_month >= settings.ai_monthly_budget_usd * share
        ):
            self._warn(step)
            raise AnalysisRateLimitError("AI budget is used up")
        if visitor and not self._count_visit(
            visitor, settings.ai_hourly_requests_per_ip, settings.ai_daily_requests_per_ip
        ):
            raise AnalysisRateLimitError("too many AI requests from one address")

    def reserve(self, settings: Settings, model: str, prompt: str, max_tokens: int) -> float:
        """Counts the highest possible price before the request leaves. Otherwise a crowd that
        arrives in the same second would pass while nothing has been spent yet."""
        self._turn_page()
        # Korean text comes to about one token for each character, and English to fewer.
        amount = cost_of(model, len(prompt), max_tokens)
        if (
            self.spent_today + amount > settings.ai_daily_budget_usd
            or self.spent_this_month + amount > settings.ai_monthly_budget_usd
        ):
            raise AnalysisRateLimitError("AI budget cannot cover another request")
        self._add(amount)
        return amount

    def settle(self, reserved: float, actual: float) -> None:
        """Replaces the reservation. A request with an unknown price keeps it."""
        self._add(actual - reserved)

    def _add(self, amount: float) -> None:
        self.spent_today = max(0.0, self.spent_today + amount)
        self.spent_this_month = max(0.0, self.spent_this_month + amount)

    def _turn_page(self) -> None:
        today = self._now().astimezone(KOREA)
        day, month = today.strftime("%Y-%m-%d"), today.strftime("%Y-%m")
        if day != self._day:
            self._day, self.spent_today, self._warned = day, 0.0, set()
        if month != self._month:
            self._month, self.spent_this_month = month, 0.0

    def _warn(self, step: Step) -> None:
        """Once a day for each step, so that a log alert stays readable."""
        if step not in self._warned:
            self._warned.add(step)
            logger.error(
                "AI budget stopped step=%s spent_today_usd=%.3f spent_this_month_usd=%.3f",
                step,
                self.spent_today,
                self.spent_this_month,
            )

    def _count_visit(self, visitor: str, hourly: int, daily: int) -> bool:
        now = self._clock()
        visits = self._visits.setdefault(visitor, deque())
        self._visits.move_to_end(visitor)
        while len(self._visits) > MAX_VISITORS:
            self._visits.popitem(last=False)
        while visits and visits[0] <= now - DAY_SECONDS:
            visits.popleft()
        in_the_last_hour = sum(visit > now - HOUR_SECONDS for visit in visits)
        if in_the_last_hour >= hourly or len(visits) >= daily:
            return False
        visits.append(now)
        return True


guard = AiGuard()


def one_household(address: str) -> str:
    """A home or a phone gets a whole /64 of IPv6 addresses and can use a new one for every request,
    so the network counts as one visitor. Anything else stays as it is."""
    try:
        parsed = ip_address(address)
    except ValueError:
        return address
    if not isinstance(parsed, IPv6Address):
        return address
    if parsed.ipv4_mapped:
        return str(parsed.ipv4_mapped)
    return f"{IPv6Address(int(parsed) >> 64 << 64)}/64"


def visitor_address(request: Request) -> str | None:
    """The address that the nearest trusted proxy saw. It is kept in memory only and never logged.

    Visitors can send an `X-Forwarded-For` of their own. A proxy adds to the right end of it, so the
    entries are counted from there.
    """
    hops = get_settings().trusted_proxy_hops
    forwarded = [
        part.strip()
        for part in request.headers.get("x-forwarded-for", "").split(",")
        if part.strip()
    ]
    if hops > 0 and len(forwarded) >= hops:
        return one_household(forwarded[-hops])
    return one_household(request.client.host) if request.client else None
