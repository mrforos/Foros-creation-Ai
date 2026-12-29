"""Foros Creation AI — Separate FastAPI + Docker Isolated Execution Backend."""
from __future__ import annotations

import hmac
import os
import time
from typing import Optional

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from docker_runner import DockerSandboxManager, user_workspace_key
from security import assess_command, format_audit_event, resolve_user_path

app = FastAPI(title="Foros Creation AI Execution Backend", version="1.0.0")

ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
SHARED_SECRET = os.getenv("EXECUTION_BACKEND_TOKEN", "")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Foros-Backend-Token"],
)

manager = DockerSandboxManager()
_token_cache: dict[str, tuple[str, float]] = {}


async def verify_google_token(bearer_token: str) -> str:
    now = time.time()
    cached = _token_cache.get(bearer_token)
    if cached and cached[1] > now:
        return cached[0]

    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get("https://oauth2.googleapis.com/tokeninfo", params={"access_token": bearer_token})
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired Google OAuth access token.")
    data = resp.json()
    sub = data.get("sub") or data.get("email")
    if not sub:
        raise HTTPException(status_code=401, detail="Google token missing subject identity.")
    _token_cache[bearer_token] = (str(sub), now + 120)
    return str(sub)


async def require_user_key(
    authorization: Optional[str] = Header(default=None),
    x_foros_backend_token: Optional[str] = Header(default=None),
) -> str:
    if SHARED_SECRET:
        if not x_foros_backend_token or not hmac.compare_digest(x_foros_backend_token, SHARED_SECRET):
            raise HTTPException(status_code=403, detail="Invalid backend service token.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer access token.")
    sub = await verify_google_token(authorization.removeprefix("Bearer ").strip())
    return user_workspace_key(sub)


class ExecuteRequest(BaseModel):
    command: str = Field(min_length=1, max_length=2000)
    cwd: str = ""
    confirmed: bool = False
    timeout_sec: int = Field(default=30, ge=5, le=120)


class FileWriteRequest(BaseModel):
    path: str = Field(min_length=1, max_length=400)
    content: str = Field(max_length=2_000_000)


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "service": "foros-execution-backend",
        "isolation": "docker-non-root",
    }


@app.post("/api/execute")
async def execute_command(body: ExecuteRequest, user_key: str = Depends(require_user_key)):
    assessment = assess_command(body.command)
    if assessment.level == "blocked":
        raise HTTPException(status_code=403, detail=assessment.reason)
    if assessment.level == "confirm" and not body.confirmed:
        return {
            "status": "requires_confirmation",
            "reason": assessment.reason,
            "command": body.command,
        }

    stdout_parts: list[str] = []
    stderr_parts: list[str] = []
    exit_code = 0
    t0 = time.monotonic()

    async for stream, text in manager.exec_stream(
        user_key=user_key,
        tokens=assessment.tokens,
        cwd_rel=body.cwd,
        timeout_sec=body.timeout_sec,
    ):
        if stream == "stdout":
            stdout_parts.append(text)
        elif stream == "stderr":
            stderr_parts.append(text)
        elif stream == "exit":
            exit_code = int(text)

    return {
        "status": "completed",
        "stdout": "".join(stdout_parts),
        "stderr": "".join(stderr_parts),
        "exitCode": exit_code,
        "durationMs": int((time.monotonic() - t0) * 1000),
        "audit": format_audit_event(user_key, body.command, "ok" if exit_code == 0 else "error", f"exit={exit_code}"),
    }


@app.put("/api/files")
async def write_file(body: FileWriteRequest, user_key: str = Depends(require_user_key)):
    user_root = manager.ensure_user_dir(user_key)
    try:
        target = resolve_user_path(user_root, body.path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(body.content, encoding="utf-8")
    return {"ok": True, "path": body.path, "sizeBytes": target.stat().st_size}


@app.delete("/api/container")
async def stop_container(user_key: str = Depends(require_user_key)):
    manager.cleanup_container(user_key, delete_workspace=False)
    return {"ok": True, "message": "Isolated container stopped and removed; workspace files preserved."}


@app.websocket("/ws/terminal")
async def terminal_ws(ws: WebSocket):
    await ws.accept()
    user_key: Optional[str] = None
    try:
        while True:
            payload = await ws.receive_json()
            msg_type = payload.get("type")

            if msg_type == "auth":
                token = str(payload.get("token") or "")
                if not token:
                    await ws.send_json({"type": "error", "error": "Missing OAuth token."})
                    continue
                sub = await verify_google_token(token)
                user_key = user_workspace_key(sub)
                manager.ensure_container(user_key)
                await ws.send_json({"type": "ready", "isolation": "docker-non-root"})
                continue

            if not user_key:
                await ws.send_json({"type": "error", "error": "Authenticate first."})
                continue

            if msg_type == "execute":
                cmd = str(payload.get("command") or "")
                confirmed = bool(payload.get("confirmed", False))
                cwd = str(payload.get("cwd") or "")
                assessment = assess_command(cmd)
                if assessment.level == "blocked":
                    await ws.send_json({"type": "error", "error": assessment.reason, "blocked": True})
                    continue
                if assessment.level == "confirm" and not confirmed:
                    await ws.send_json({"type": "confirm_required", "command": cmd, "reason": assessment.reason})
                    continue
                async for stream, text in manager.exec_stream(user_key, assessment.tokens, cwd_rel=cwd):
                    await ws.send_json({"type": stream, "text": text})
    except WebSocketDisconnect:
        return
