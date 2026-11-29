class AnalysisError(Exception):
    """Base error for report analysis failures."""


class AnalysisNotConfiguredError(AnalysisError):
    """Claude API credentials are missing."""


class AnalysisRateLimitError(AnalysisError):
    """Claude rejected the request because of a usage limit."""


class AnalysisTimeoutError(AnalysisError):
    """Claude did not respond inside the configured timeout."""


class AnalysisUnavailableError(AnalysisError):
    """Claude is temporarily unavailable."""


class AnalysisInvalidOutputError(AnalysisError):
    """Claude returned a result that failed domain validation."""
