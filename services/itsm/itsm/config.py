"""Settings and feature flags.

Every value comes from the environment (see ``.env.example``). Production refuses to start with
development shortcuts switched on, so mock integrations can never be used silently in production.
"""
from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: Literal["development", "test", "staging", "production"] = "development"

    # Postgres for ITSM only. Never point this at another system's database.
    database_url: str = "postgresql://postgres@127.0.0.1:5433/itsm_dev"
    db_app_role: str = "itsm_app"
    db_pool_max: int = 10

    # Identity: EMS signs short-lived tokens for its users (ADR-002).
    itsm_jwt_secret: str = Field(default="", repr=False)
    itsm_jwt_issuer: str = "dreamshift-ems"
    itsm_jwt_audience: str = "dreamshift-itsm"
    itsm_jwt_max_ttl_seconds: int = 600
    allow_dev_tokens: bool = False

    ems_base_url: str = "http://localhost:3000"
    itsm_public_base_url: str = "http://localhost:3000/itsm"
    ticket_reference_prefix: str = "DS"
    reopen_window_days: int = 14

    # Feature flags (all off by default).
    enable_itsm: bool = False
    enable_ems_messaging: bool = False
    enable_ai_assistant: bool = False
    enable_knowledge_sync: bool = False
    enable_external_integrations: bool = False
    enable_real_email_delivery: bool = False

    @model_validator(mode="after")
    def _guard_production(self) -> "Settings":
        if self.app_env == "production":
            if self.allow_dev_tokens:
                raise ValueError("ALLOW_DEV_TOKENS must be false in production")
            if len(self.itsm_jwt_secret) < 32:
                raise ValueError("ITSM_JWT_SECRET must be at least 32 characters in production")
        return self

    @property
    def is_dev(self) -> bool:
        return self.app_env in ("development", "test")


@lru_cache
def get_settings() -> Settings:
    return Settings()
