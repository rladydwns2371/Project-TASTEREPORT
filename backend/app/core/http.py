import httpx

_client: httpx.AsyncClient | None = None


def get_http_client() -> httpx.AsyncClient:
    """Share one connection pool between catalog calls.

    A film search talks to three hosts in a row. Reusing connections saves the TCP and TLS
    handshakes on every keystroke after the first one.
    """
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            follow_redirects=True,
            limits=httpx.Limits(
                max_connections=20, max_keepalive_connections=10, keepalive_expiry=60.0
            ),
        )
    return _client


async def close_http_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None
