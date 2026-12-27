class CatalogProviderError(Exception):
    """Base error for catalog provider failures."""


class CatalogProviderRateLimitError(CatalogProviderError):
    """Provider rejected the request because of its usage limit."""

    def __init__(self, message: str = "rate limited", *, retry_after: int = 5) -> None:
        super().__init__(message)
        # Seconds until a new request makes sense. The UI counts down and retries by itself.
        self.retry_after = max(1, retry_after)


class CatalogProviderUnavailableError(CatalogProviderError):
    """Provider is temporarily unavailable or returned an invalid response."""
