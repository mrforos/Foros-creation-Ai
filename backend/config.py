"""Self-initializing environment configuration manager for Foros Creation AI."""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from urllib.parse import urlparse


def _validate_url(raw: str) -> str | None:
    cleaned = (raw or "").strip().rstrip("/")
    if not cleaned:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return cleaned


@dataclass(frozen=True)
class AppConfig:
    application_name: str
    environment: str
    is_huggingface_space: bool
    space_id: str | None
    public_base_url: str | None
    execution_backend_url: str | None
    same_origin_mode: bool
    internal_auth_secret: str
    internal_secret_generated: bool
    execution_backend_token: str | None
    gemini_configured: bool
    google_client_id_configured: bool
    google_client_secret_configured: bool
    github_token_configured: bool
    hf_configured: bool
    hf_username: str | None
    hf_space_name: str | None
    sandbox_timeout_sec: int
    sandbox_memory_mb: int
    sandbox_max_output_bytes: int
    allowed_origins: list[str]


_EPHEMERAL_INTERNAL_SECRET: str | None = None


def load_config() -> AppConfig:
    """Detects deployment environment and initializes config safely without inventing URLs or credentials."""
    global _EPHEMERAL_INTERNAL_SECRET

    space_id = os.getenv("SPACE_ID") or None
    space_host = os.getenv("SPACE_HOST") or None
    is_hf = bool(space_id or space_host or os.getenv("HF_SPACE") == "1")

    # Derive public base URL strictly from explicit config or verified Hugging Face metadata.
    explicit_public = _validate_url(os.getenv("PUBLIC_BASE_URL", "") or os.getenv("APP_URL", ""))
    hf_derived = _validate_url(f"https://{space_host}") if space_host else None
    public_base_url = explicit_public or hf_derived

    external_backend = _validate_url(os.getenv("EXECUTION_BACKEND_URL", ""))
    same_origin_mode = external_backend is None

    provided_token = (os.getenv("EXECUTION_BACKEND_TOKEN") or "").strip() or None
    if provided_token:
        internal_secret = provided_token
        secret_generated = False
    else:
        if _EPHEMERAL_INTERNAL_SECRET is None:
            _EPHEMERAL_INTERNAL_SECRET = secrets.token_urlsafe(32)
        internal_secret = _EPHEMERAL_INTERNAL_SECRET
        secret_generated = True

    raw_origins = os.getenv("ALLOWED_ORIGINS", "")
    origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    if public_base_url and public_base_url not in origins:
        origins.append(public_base_url)
    if not origins:
        origins = ["http://localhost:3000", "http://localhost:7860"]

    return AppConfig(
        application_name="Foros Creation AI",
        environment="huggingface-space" if is_hf else os.getenv("APP_ENV", "production" if os.getenv("NODE_ENV") == "production" else "development"),
        is_huggingface_space=is_hf,
        space_id=space_id,
        public_base_url=public_base_url,
        execution_backend_url=external_backend,
        same_origin_mode=same_origin_mode,
        internal_auth_secret=internal_secret,
        internal_secret_generated=secret_generated,
        execution_backend_token=provided_token,
        gemini_configured=bool((os.getenv("GEMINI_API_KEY") or "").strip()),
        google_client_id_configured=bool((os.getenv("GOOGLE_CLIENT_ID") or "").strip()),
        google_client_secret_configured=bool((os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()),
        github_token_configured=bool((os.getenv("GITHUB_TOKEN") or "").strip()),
        hf_configured=bool((os.getenv("HF_TOKEN") or "").strip() and (os.getenv("HF_USERNAME") or "").strip() and (os.getenv("HF_SPACE_NAME") or "").strip()),
        hf_username=(os.getenv("HF_USERNAME") or "").strip() or None,
        hf_space_name=(os.getenv("HF_SPACE_NAME") or "").strip() or None,
        sandbox_timeout_sec=max(5, min(60, int(os.getenv("EXECUTION_TIMEOUT_SEC", "20")))),
        sandbox_memory_mb=max(128, min(2048, int(os.getenv("SANDBOX_MEMORY_MB", "512")))),
        sandbox_max_output_bytes=128 * 1024,
        allowed_origins=origins,
    )


def public_config_summary(cfg: AppConfig) -> dict:
    """Returns safe non-secret configuration diagnostics for Backend Status & Settings."""
    return {
        "application": cfg.application_name,
        "environment": cfg.environment,
        "isHuggingFaceSpace": cfg.is_huggingface_space,
        "spaceId": cfg.space_id,
        "publicBaseUrl": cfg.public_base_url,
        "sameOriginMode": cfg.same_origin_mode,
        "executionBackendUrlConfigured": bool(cfg.execution_backend_url),
        "internalAuthInitialized": True,
        "internalSecretMode": "configured-secret" if not cfg.internal_secret_generated else "ephemeral-in-memory",
        "variables": [
            {"name": "GEMINI_API_KEY", "required": True, "configured": cfg.gemini_configured, "scope": "server-secret"},
            {"name": "PUBLIC_BASE_URL", "required": False, "configured": bool(cfg.public_base_url), "scope": "auto-or-override"},
            {"name": "EXECUTION_BACKEND_URL", "required": False, "configured": bool(cfg.execution_backend_url), "scope": "optional-external-sandbox"},
            {"name": "EXECUTION_BACKEND_TOKEN", "required": False, "configured": bool(cfg.execution_backend_token), "scope": "auto-if-same-origin"},
            {"name": "GOOGLE_CLIENT_ID", "required": False, "configured": cfg.google_client_id_configured, "scope": "oauth-config"},
            {"name": "GOOGLE_CLIENT_SECRET", "required": False, "configured": cfg.google_client_secret_configured, "scope": "server-secret"},
            {"name": "GITHUB_TOKEN", "required": False, "configured": cfg.github_token_configured, "scope": "server-secret"},
            {"name": "HF_TOKEN", "required": False, "configured": bool(os.getenv("HF_TOKEN")), "scope": "deployment-secret"},
            {"name": "HF_USERNAME", "required": False, "configured": bool(cfg.hf_username), "scope": "deployment-config"},
            {"name": "HF_SPACE_NAME", "required": False, "configured": bool(cfg.hf_space_name), "scope": "deployment-config"},
        ],
    }
