"""Runtime settings resolved from environment variables (zero keys required)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PROFILES_DIR = REPO_ROOT / "profiles"
EVALS_DIR = REPO_ROOT / "evals"
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

DEFAULT_DATABASE_URL = "sqlite:///./aegisjit_demo.db"
DEFAULT_PROFILE_ID = "conductorone-agentic-iga"


@dataclass(frozen=True)
class Settings:
    database_url: str
    llm_mode: str
    default_profile: str
    app_env: str

    @property
    def db_mode(self) -> str:
        return "postgresql" if self.database_url.startswith(("postgresql://", "postgres://")) else "sqlite"


def get_settings(database_url: str | None = None) -> Settings:
    return Settings(
        database_url=database_url or os.getenv("DATABASE_URL") or DEFAULT_DATABASE_URL,
        llm_mode=os.getenv("APP_LLM_MODE", "mock") or "mock",
        default_profile=os.getenv("APP_DEFAULT_PROFILE", DEFAULT_PROFILE_ID) or DEFAULT_PROFILE_ID,
        app_env=os.getenv("APP_ENV", "development"),
    )
