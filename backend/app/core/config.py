import re
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

_CONTACT = re.compile(r"https?://\S+|[^\s@()]+@[^\s@()]+\.[^\s@()]+")


class Settings(BaseSettings):
    app_env: str = "development"
    app_name: str = "Taste Report API"
    api_prefix: str = "/api"
    frontend_origins: str = "http://localhost:5173"
    anthropic_api_key: str | None = None
    anthropic_model: str = "claude-haiku-5-5"
    # This one sentence costs three times as much as the card and recommendations together. It is the
    # first to stop when half of a budget is gone, see SHARES in app/core/ai_guard.py.
    fan_line_enabled: bool = True
    # Haiku wrote lines that fit any fan. This one short request is worth the better model.
    fan_line_model: str = "claude-sonnet-5-6"
    analysis_effort: str = "low"
    analysis_max_retries: int = 0
    # Limits for the bill, see app/core/ai_guard.py. `AI_ENABLED=false` switches Claude off.
    ai_enabled: bool = True
    ai_daily_budget_usd: float = 1.0
    ai_monthly_budget_usd: float = 10.0
    # One quiz makes three requests. Phones of one carrier, or a school, can share an address.
    ai_hourly_requests_per_ip: int = 60
    # About 66 quizzes. Without a limit for the day, one address could use up the budget of everyone.
    ai_daily_requests_per_ip: int = 200
    # Proxies in front of the server that add to X-Forwarded-For. Vercel and Cloud Run are one.
    trusted_proxy_hops: int = 1
    wikimedia_user_agent: str = "TasteReport/0.1 (local-development)"
    catalog_timeout_seconds: float = 8.0
    catalog_max_retries: int = 1

    # An .env from an older example may name settings that are gone. Without "ignore" it stops the
    # server from starting.
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]

    @property
    def wikimedia_contact_configured(self) -> bool:
        """Wikimedia allows 200 requests a minute with a contact in the UA, and 10 without."""
        user_agent = self.wikimedia_user_agent
        return bool(_CONTACT.search(user_agent)) and "your-project.example" not in user_agent


@lru_cache
def get_settings() -> Settings:
    return Settings()
