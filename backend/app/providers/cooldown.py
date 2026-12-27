import math
import time
from collections.abc import Callable

import httpx

from app.providers.errors import CatalogProviderRateLimitError

DEFAULT_RETRY_AFTER_SECONDS = 5
MAX_RETRY_AFTER_SECONDS = 120


class Cooldown:
    """Remember a provider's rate limit so we stop calling it until the limit is over.

    Requests sent during the block would only fail and could extend it.
    """

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._until = 0.0

    @property
    def remaining_seconds(self) -> int:
        return max(0, math.ceil(self._until - self._clock()))

    def start(self, seconds: int) -> None:
        self._until = max(self._until, self._clock() + seconds)

    def raise_if_active(self) -> None:
        remaining = self.remaining_seconds
        if remaining > 0:
            raise CatalogProviderRateLimitError(retry_after=remaining)

    def clear(self) -> None:
        self._until = 0.0


def retry_after_seconds(response: httpx.Response) -> int:
    """Read `Retry-After`. Only the seconds form is used by our providers."""
    raw = response.headers.get("retry-after", "").strip()
    seconds = int(raw) if raw.isdigit() else DEFAULT_RETRY_AFTER_SECONDS
    return min(max(seconds, 1), MAX_RETRY_AFTER_SECONDS)
