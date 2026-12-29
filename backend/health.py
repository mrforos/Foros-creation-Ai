"""Health checks and live service connection diagnostics."""
from __future__ import annotations

from backend.config import AppConfig, public_config_summary
from backend.execution_manager import SandboxProvider
from backend.github_integration import get_github_status


async def run_startup_health_checks(cfg: AppConfig, sandbox: SandboxProvider) -> dict:
    sandbox_health = await sandbox.health()
    github_status = await get_github_status() if cfg.github_token_configured else {"connected": False, "reason": "Not configured"}
    return {
        "status": "online",
        "application": cfg.application_name,
        "backend": "ready",
        "services": {
            "aiModel": {"status": "connected" if cfg.gemini_configured else "disconnected"},
            "backend": {"status": "connected", "sameOrigin": cfg.same_origin_mode},
            "terminal": {"status": "ready" if sandbox_health.get("ready") else "unavailable"},
            "sandbox": sandbox_health,
            "googleDriveConfig": {"status": "configured" if cfg.google_client_id_configured else "client-auth-ready"},
            "github": github_status,
            "huggingFace": {"configured": cfg.hf_configured, "spaceId": cfg.space_id},
        },
        "config": public_config_summary(cfg),
    }
