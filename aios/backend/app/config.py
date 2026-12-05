"""Runtime configuration for the AI Company OS backend.

Every secret is read from the environment; nothing is hard-coded. See
``aios/.env.example`` for the full template with explanations.
"""
from __future__ import annotations

import os
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore"
    )

    # ---- core -----------------------------------------------------------
    app_name: str = "AI Company OS"
    env: Literal["dev", "staging", "prod"] = "dev"
    debug: bool = False
    api_prefix: str = "/api"

    # repr=False on every field that can hold a credential: a Settings dump
    # in a log or a traceback must not carry the secret with it.
    database_url: str = Field(
        default="postgresql+psycopg://aios:aios@127.0.0.1:5432/aios", repr=False
    )
    redis_url: str | None = Field(default="redis://127.0.0.1:6379/0", repr=False)

    # ---- auth -----------------------------------------------------------
    # MUST be set in staging/prod. In dev a deterministic value keeps logins
    # stable across reloads; `validate_runtime()` refuses it outside dev.
    jwt_secret: str = Field(default="dev-only-insecure-secret-change-me", repr=False)
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 12 * 60
    # Off unless deliberately switched on. While it is on, anyone who can reach
    # the API can claim the first owner account, so the safe state is the
    # default state. `scripts/manage.py init` creates the owner directly
    # against the database and does not need this, so the ordinary first setup
    # never turns it on at all.
    allow_bootstrap_owner: bool = False

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ---- AI providers ---------------------------------------------------
    anthropic_api_key: str | None = Field(default=None, repr=False)
    openai_api_key: str | None = Field(default=None, repr=False)
    gemini_api_key: str | None = Field(default=None, repr=False)
    higgsfield_api_key: str | None = Field(default=None, repr=False)

    anthropic_model: str = "claude-sonnet-5-5"
    openai_model: str = "gpt-5.1"
    gemini_model: str = "gemini-3-pro"
    embedding_provider: Literal["openai", "hash"] = "hash"
    openai_embedding_model: str = "text-embedding-3-small"

    # Which provider the agent runtime prefers. ``auto`` picks the first
    # provider that actually has a key, and falls back to the deterministic
    # offline engine when none do.
    default_provider: Literal["auto", "anthropic", "openai", "gemini", "offline"] = "auto"
    llm_timeout_seconds: float = 120.0
    llm_max_retries: int = 2

    # ---- money ----------------------------------------------------------
    currency: str = "QAR"
    usd_to_qar: float = 3.64  # QAR is pegged to USD at 3.64
    daily_spend_limit_qar: float = 50.0
    monthly_spend_limit_qar: float = 750.0
    hard_stop_on_budget: bool = True

    # ---- safety ---------------------------------------------------------
    # Classes of action that can never run without a human decision.
    require_approval_for: str = (
        "spend,subscription,generation_credits,publish,ads,price_change,"
        "external_comms,production_change,data_delete,share_sensitive"
    )
    max_agent_runs_per_task: int = 3
    scheduler_enabled: bool = False  # owner switches this on explicitly
    emergency_stop: bool = False

    @field_validator("cors_origins")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def approval_kinds(self) -> set[str]:
        return {k.strip() for k in self.require_approval_for.split(",") if k.strip()}

    def validate_runtime(self) -> list[str]:
        """Return a list of fatal misconfigurations (empty means healthy)."""
        problems: list[str] = []
        if self.env != "dev":
            if self.jwt_secret.startswith("dev-only"):
                problems.append("JWT_SECRET must be set outside dev")
            # The placeholder in .env.example is long enough to pass a length
            # check, so copying that file and forgetting this line would
            # otherwise start a server every session could forge a token for.
            if self.jwt_secret.startswith("change-me"):
                problems.append(
                    "JWT_SECRET is still the .env.example placeholder — "
                    "generate one with `openssl rand -hex 32`"
                )
            if len(self.jwt_secret) < 32:
                problems.append("JWT_SECRET must be at least 32 characters")
            if self.debug:
                problems.append("DEBUG must be false outside dev")
            if self.allow_bootstrap_owner:
                problems.append("ALLOW_BOOTSTRAP_OWNER must be false once an owner exists")
            # A wildcard origin lets any site on the internet make authenticated
            # calls from a signed-in browser. The security scan already reports
            # it, but a scan is read after the fact: outside dev this refuses to
            # start instead.
            if "*" in self.cors_origin_list:
                problems.append(
                    'CORS_ORIGINS must list exact origins outside dev, never "*"'
                )
            if not self.cors_origin_list:
                problems.append("CORS_ORIGINS must list at least one exact origin")
        return problems

    def configured_providers(self) -> list[str]:
        out = []
        if self.anthropic_api_key:
            out.append("anthropic")
        if self.openai_api_key:
            out.append("openai")
        if self.gemini_api_key:
            out.append("gemini")
        return out


@lru_cache
def get_settings() -> Settings:
    return Settings()


def reload_settings() -> Settings:
    get_settings.cache_clear()
    os.environ.setdefault("AIOS_RELOADED", "1")
    return get_settings()
