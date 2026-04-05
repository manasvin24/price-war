from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve .env from the project root (one level above backend/)
_ENV_FILE = Path(__file__).parent.parent / ".env"


class Settings(BaseSettings):
    GROK_API_KEYS: str
    GROK_BASE_URL: str = "https://api.x.ai/v1"
    GROK_MODEL_FAST: str = "grok-4-1-fast-non-reasoning"
    GROK_MODEL_REASONING: str = "grok-4-1-fast-reasoning"

    FIRECRAWL_API_KEYS: str

    VAPI_API_KEY: str = ""
    VAPI_ASSISTANT_ID: str = ""
    VAPI_PHONE_NUMBER_ID: str = ""
    TEST_PHONE_OVERRIDE: str = ""  # When set, all outbound calls dial this number instead

    BROWSER_USE_MAX_SESSIONS: int = 3
    CHROME_CDP_PORT: int = 9222

    DATABASE_PATH: str = "backend/data/pricewar.db"

    DARK_PATTERNS_KB_PATH: str = ""
    SHIELD_MAX_PAGE_CHARS: int = 6000
    SHIELD_RAG_TOP_K: int = 8
    SHIELD_SCAM_MARKDOWN_MAX: int = 8000
    SHIELD_SCAM_HTML_MAX_CHARS: int = 60000
    SHIELD_SCAM_RAW_HTML_MAX_CHARS: int = 40000
    SHIELD_SCAM_KEYWORD_PROMPT_LIMIT: int = 120

    REX_MAX_NEGOTIATION_ATTEMPTS: int = 3

    RETAILER_PHONES: str = "{}"

    # ── Email / SMTP ───────────────────────────────────────────────
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""        # Gmail address used to SEND confirmation emails
    SMTP_PASS: str = ""        # Gmail App Password (not account password)
    CONFIRM_EMAIL: str = ""    # Where confirmation emails are SENT TO (your personal inbox)
    CHECKOUT_BASE_URL: str = "http://localhost:8000"  # Public base URL for confirm links

    # Shared root .env may include frontend + auth keys; backend ignores them unless used.
    VITE_CLERK_PUBLISHABLE_KEY: str = ""
    CLERK_SECRET_KEY: str = ""
    CLERK_ISSUER: str = ""
    PW_EXTENSION_KEY: str = Field(
        default="",
        description="Bearer token for Chrome extension when Clerk JWT verification is enabled.",
    )

    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
