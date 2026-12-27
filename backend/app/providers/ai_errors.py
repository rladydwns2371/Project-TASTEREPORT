from app.schemas.reports import FallbackReason


class AnalysisError(Exception):
    """Base error for report analysis failures."""

    reason: FallbackReason = "unavailable"


class AnalysisNotConfiguredError(AnalysisError):
    """Claude API credentials are missing or rejected."""

    reason: FallbackReason = "not_configured"


class AnalysisRateLimitError(AnalysisError):
    """Claude rejected the request because of a usage limit."""

    reason: FallbackReason = "rate_limited"


class AnalysisTimeoutError(AnalysisError):
    """Claude did not respond inside the configured timeout."""

    reason: FallbackReason = "timeout"


class AnalysisUnavailableError(AnalysisError):
    """Claude is temporarily unavailable."""


class AnalysisInvalidOutputError(AnalysisError):
    """Claude returned a result that failed domain validation."""

    reason: FallbackReason = "invalid_output"
