"""Reads the environment once. Every other file imports `settings` instead of calling os.getenv()."""

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = os.environ.get("ENV_FILE") or BASE_DIR / ".env"

NEW_SECRET = 'Make a new one for each with: python -c "import secrets; print(secrets.token_urlsafe(48))"'


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    ENVIRONMENT: Literal["dev", "prod"] = "dev"

    DATABASE_URL: SecretStr

    JWT_SECRET: SecretStr
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    ADMIN_TOKEN: SecretStr

    # Empty lets everybody make an account. To keep Kosh to a few people, list their email addresses with commas between
    # them. People who already have an account can always log in.
    SIGN_UP_EMAILS: str = ""

    # --- Google login. Set the first two, or put the client file from Google in GOOGLE_CLIENT_DIR. ---
    # Without either, the Google button is hidden.
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: SecretStr = SecretStr("")
    GOOGLE_CLIENT_DIR: Path = BASE_DIR / "credentials"
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/auth/google/callback"
    FRONTEND_URL: str = "http://localhost:5173"

    # Logos of fund houses and companies from Brandfetch (free). Without it, only banks and a few companies have one.
    # A client ID, which starts with a 1, not the longer API key of the same site.
    BRANDFETCH_CLIENT_ID: str = ""

    MFAPI_BASE_URL: str = "https://api.mfapi.in/mf"
    YAHOO_BASE_URL: str = "https://query1.finance.yahoo.com"
    AMFI_NAV_URL: str = "https://portal.amfiindia.com/spages/NAVAll.txt"
    # The past NAVs of one fund. mfapi.in is only for whole histories and for when AMFI does not answer
    AMFI_HISTORY_URL: str = "https://www.amfiindia.com/api/nav-history"
    # What each fund holds: open data by Capital Friends (capitalfriends.in), CC BY 4.0
    FUND_DATA_URL: str = "https://raw.githubusercontent.com/jagadeeshkmanne/capital-friends-india-mf-data/main/docs/v1"
    # Funds nobody holds are filled in this many schemes at a time, each time the daily job runs
    FUND_DATA_PER_RUN: int = 150
    # Fund size, smallest amount and launch date of every plan (MIT licence)
    FUND_FACTS_URL: str = "https://raw.githubusercontent.com/InertExpert2911/Mutual_Fund_Data/main/mutual_fund_data.csv"
    # Expense ratios that fund houses report to AMFI (MIT licence)
    EXPENSE_RATIO_URL: str = "https://raw.githubusercontent.com/captn3m0/india-mutual-fund-ter-tracker/main/data.csv"
    # The folder scripts/update_nav_history.py writes to: one {scheme_code}.csv per fund
    NAV_HISTORY_DIR: Path = BASE_DIR / "data" / "nav_history"

    # The server itself refreshes NAVs and posts due SIP purchases every few hours
    ENABLE_SCHEDULER: bool = True
    SCHEDULER_HOURS: float = 6

    # --- Supabase Storage (only needed once deployed) ---
    SUPABASE_URL: str | None = None
    SUPABASE_SERVICE_ROLE_KEY: SecretStr | None = None
    NAV_BUCKET: str = "nav-csv"

    # --- Voice, through the hosted models of Groq, NVIDIA and Google. They back each other up, so one key is enough.
    # Without any the microphone is hidden and typing still works. ---
    NVIDIA_API_KEY: SecretStr = SecretStr("")
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_CHAT_MODEL: str = "nvidia/nemotron-3.5-lightning-30b-a3b"  # finds the details in the words
    # Speech to text: the address of the hosted Parakeet model
    NVIDIA_SPEECH_URL: str = (
        "https://1598d209-5e27-4d3c-8079-4751568b1081.invocation.api.nvcf.nvidia.com/v1/audio/transcriptions"
    )
    NVIDIA_SPEECH_LANGUAGE: str = "en-US"
    VOICE_MAX_SECONDS: int = 30
    VOICE_INVESTMENT_SECONDS: int = 90  # a SIP with its skipped and changed purchases takes longer to tell
    VOICE_PER_DAY: int = 100  # for each user, spoken and written in the chat together
    # For all users together. The free key allows about 40 a minute and one recording takes two.
    NVIDIA_REQUESTS_PER_MINUTE: int = 36

    GROQ_API_KEY: SecretStr = SecretStr("")
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_SPEECH_MODEL: str = "whisper-large-v3"
    GROQ_CHAT_MODEL: str = "openai/gpt-oss-120b"
    # For all users together. The free key allows 10 a minute for each model, and one recording takes one of each.
    GROQ_REQUESTS_PER_MINUTE: int = 18

    GEMINI_API_KEY: SecretStr = SecretStr("")
    GEMINI_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_MODEL: str = "gemini-3.8-flash"  # for the speech and for the details
    # For all users together. Google shows the limit of each key in AI Studio.
    GEMINI_REQUESTS_PER_MINUTE: int = 8

    # --- Email, for family invites and to confirm new accounts. Any SMTP service works: Gmail, Brevo, Amazon SES.
    # While EMAILS_ON is false nothing is sent, whatever else is filled in. In dev the text goes to the log instead. ---
    EMAILS_ON: bool = False
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587  # 465 starts encrypted, any other port turns encryption on first
    SMTP_USER: str = ""
    SMTP_PASSWORD: SecretStr = SecretStr("")
    EMAIL_FROM: str = ""  # the sender people see. Empty uses SMTP_USER

    # Requests a minute for each signed-in user, and for each address without a login
    REQUESTS_PER_MINUTE: int = 300
    GUEST_REQUESTS_PER_MINUTE: int = 60

    # Of these, at most so many that change something or work something out
    WRITES_PER_MINUTE: int = 120

    # --- Several server processes ---
    WEB_CONCURRENCY: int = 1  # the number of processes, which uvicorn reads too
    # Such as redis://redis:6379/0. What the processes know together: the limits above and answers worth keeping.
    # Without it, each process keeps them in its own memory, so there may be only one.
    REDIS_URL: SecretStr = SecretStr("")
    # Connections to the database for all processes together. Supabase's session pooler allows 15 for all programs.
    DB_CONNECTIONS: int = 12
    # Memory for kept answers in each process, when there is no Redis
    CACHE_MEGABYTES: int = 64
    # A request that takes longer is logged as a warning
    SLOW_REQUEST_MS: int = 1000

    # In .env write it as JSON: ["http://localhost:5173"]. The Android app is always allowed: it sends no cookies
    CORS_ORIGINS: list[str] = ["http://localhost:5173"]

    # "none" is needed only when the frontend and the API are deployed on different sites
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"

    @model_validator(mode="after")
    def processes_share(self):
        if self.WEB_CONCURRENCY > 1 and not self.REDIS_URL.get_secret_value():
            raise ValueError("Set REDIS_URL to run several processes, so that they count wrong passwords together")
        if self.DB_CONNECTIONS < self.WEB_CONCURRENCY:
            raise ValueError("DB_CONNECTIONS must be at least WEB_CONCURRENCY, one for each process")
        return self

    @model_validator(mode="after")
    def is_safe_online(self):
        """Better not to start than to be open to everybody: with a known JWT_SECRET anyone can log in as anyone."""
        is_online = self.FRONTEND_URL.startswith("https://")
        if is_online and self.ENVIRONMENT != "prod":
            raise ValueError("Set ENVIRONMENT=prod, because FRONTEND_URL is on the internet")
        if self.ENVIRONMENT == "prod" and self.weak_secrets:
            raise ValueError(f"Too easy to guess: {', '.join(self.weak_secrets)}. {NEW_SECRET}")
        return self

    @property
    def weak_secrets(self) -> list[str]:
        """Those that still have the value of the example, are short, or are the same as the other one."""
        given = {name: getattr(self, name).get_secret_value() for name in ("JWT_SECRET", "ADMIN_TOKEN")}
        is_same = len(set(given.values())) < len(given)
        return [name for name, value in given.items() if is_same or len(value) < 32 or value.startswith("replace-me")]

    @model_validator(mode="after")
    def read_google_client_file(self):
        """Use the file that Google Cloud Console offers for download, if the values are not set."""
        if self.google_enabled:
            return self
        for path in sorted(self.GOOGLE_CLIENT_DIR.glob("*.json")):
            try:
                client = json.loads(path.read_text(encoding="utf-8"))["web"]
                self.GOOGLE_CLIENT_ID, secret = client["client_id"], client["client_secret"]
            except (OSError, ValueError, KeyError, TypeError):
                continue  # some other JSON file
            self.GOOGLE_CLIENT_SECRET = SecretStr(secret)
            break
        return self

    @property
    def sqlalchemy_url(self) -> str:
        """The database URL with the driver named, because SQLAlchemy 2.1 no longer defaults to psycopg2."""
        url = self.DATABASE_URL.get_secret_value()
        for prefix in ("postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg2://" + url.removeprefix(prefix)
        return url

    @property
    def sign_up_emails(self) -> set[str]:
        return {email.strip().lower() for email in self.SIGN_UP_EMAILS.split(",") if email.strip()}

    @property
    def sign_up_open(self) -> bool:
        return not self.sign_up_emails

    @property
    def password_sign_up(self) -> bool:
        """Once strangers can join, a new email address has to be confirmed, and that takes an email."""
        return self.ENVIRONMENT == "dev" or self.email_enabled

    @property
    def google_enabled(self) -> bool:
        return bool(self.GOOGLE_CLIENT_ID and self.GOOGLE_CLIENT_SECRET.get_secret_value())

    @property
    def voice_enabled(self) -> bool:
        return any(key.get_secret_value() for key in (self.NVIDIA_API_KEY, self.GROQ_API_KEY, self.GEMINI_API_KEY))

    @property
    def email_sender(self) -> str:
        return self.EMAIL_FROM.strip() or self.SMTP_USER.strip()

    @property
    def email_enabled(self) -> bool:
        return bool(self.EMAILS_ON and self.SMTP_HOST.strip() and self.email_sender)

    @property
    def cookie_secure(self) -> bool:
        return self.ENVIRONMENT == "prod" or self.COOKIE_SAMESITE == "none"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
