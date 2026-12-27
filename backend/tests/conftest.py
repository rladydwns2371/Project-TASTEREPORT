import asyncio
from collections.abc import Callable, Coroutine, Iterator
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.providers import itunes, wikidata

Handler = Callable[[httpx.Request], httpx.Response]


@pytest.fixture(autouse=True)
def _reset_provider_state() -> Iterator[None]:
    """Provider caches and cooldowns live for the whole process, so clear them per test."""
    for provider in (itunes, wikidata):
        provider._cache.clear()
        provider._cooldown.clear()
    yield


@pytest.fixture
def settings() -> Settings:
    return Settings(_env_file=None, anthropic_api_key="test-key", catalog_max_retries=0)


def run_with_transport[T](
    handler: Handler, call: Callable[[httpx.AsyncClient], Coroutine[Any, Any, T]]
) -> T:
    """Run a provider call against a fake network, so tests cover the real request code."""

    async def main() -> T:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await call(client)

    return asyncio.run(main())
