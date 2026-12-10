"""
Reads the env files once and then each file imports from here rather than calling os.getenv()

"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR/".env",
        env_file_encoding='utf-8',
        extra='ignore'
    )
    ENVIRONMENT: Literal['dev','prod'] = 'dev'

    DATABASE_URL: SecretStr

    JWT_SECRET: SecretStr
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    ADMIN_TOKEN: SecretStr

    MFAPI_BASE_URL: str = "https://api.mfapi.in/mf"
    NAV_CACHE_DIR: Path = BASE_DIR / "data" / "nav"

    # --- Supabase Storage (only needed once deployed) ---
    SUPABASE_URL: str | None = None
    SUPABASE_SERVICE_ROLE_KEY: SecretStr | None = None
    NAV_BUCKET: str = "nav-csv"

    # --- CORS (later, for the frontend). In .env write it as JSON: ["http://localhost:3000"] ---
    CORS_ORIGINS: list[str] = []

@lru_cache
def get_settings() -> Settings:
    return Settings()

settings = get_settings()