"""Foros Creation AI — Unified Self-Initializing FastAPI Application (Same-Origin Architecture)."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.authentication import AuthenticatedUser, require_authenticated_user
from backend.config import load_config, public_config_summary
from backend.execution_manager import build_sandbox_provider
from backend.github_integration import create_repository, get_github_status, list_repositories
from backend.health import run_startup_health_checks
from backend.package_manager import plan_isolated_install
from backend.terminal_api import router as terminal_router

cfg = load_config()
sandbox_provider = build_sandbox_provider(cfg)
_startup_report: dict = {}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _startup_report
    _startup_report = await run_startup_health_checks(cfg, sandbox_provider)
    yield


app = FastAPI(title="Foros Creation AI", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cfg.allowed_origins,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Foros-Backend-Token"],
)

app.include_router(terminal_router)


@app.get("/api/health")
async def api_health():
    return {
        "status": "online",
        "application": "Foros Creation AI",
        "backend": "ready",
        "environment": cfg.environment,
        "sameOriginMode": cfg.same_origin_mode,
    }


@app.get("/api/system/status")
async def api_system_status(user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    return await run_startup_health_checks(cfg, sandbox_provider)


@app.get("/api/config/public")
async def api_public_config(user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    return public_config_summary(cfg)


@app.get("/api/github/status")
async def api_github_status(user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    return await get_github_status()


@app.get("/api/github/repos")
async def api_github_repos(user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    return {"repos": await list_repositories()}


class CreateRepoRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    private: bool = True
    description: str = "Foros Creation AI workspace repository"
    confirmed: bool = False


@app.post("/api/github/create-repo")
async def api_github_create_repo(body: CreateRepoRequest, user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    if not body.confirmed:
        raise HTTPException(status_code=400, detail="Explicit user confirmation required before creating a repository.")
    return await create_repository(body.name, body.private, body.description)


class PackagePlanRequest(BaseModel):
    ecosystem: str
    package_name: str


@app.post("/api/packages/plan")
async def api_package_plan(body: PackagePlanRequest, user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    plan = plan_isolated_install(body.ecosystem, body.package_name)  # type: ignore[arg-type]
    return plan.__dict__


@app.get("/api/photo-editor/health")
async def api_photo_editor_health(user: AuthenticatedUser = Depends(require_authenticated_user)):
    _ = user
    from backend.qwen_editor import detect_qwen_hardware

    return {"hardware": detect_qwen_hardware(), "modelId": "Qwen/Qwen-Image-2.1", "paidApisRequired": False}


# Serve built React frontend from the exact same origin (Hugging Face Space single-repo architecture).
DIST_DIR = Path(__file__).resolve().parent.parent / "dist"
if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str):
        candidate = (DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(DIST_DIR.resolve())):
            return FileResponse(str(candidate))
        return FileResponse(str(DIST_DIR / "index.html"))
