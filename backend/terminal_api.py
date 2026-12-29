"""REST & WebSocket terminal API routes delegating strictly to SandboxProvider."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from backend.authentication import AuthenticatedUser, require_authenticated_user, verify_google_token
from backend.config import load_config
from backend.execution_manager import build_sandbox_provider
from backend.security import assess_command, make_audit_record

router = APIRouter(prefix="/api/terminal", tags=["terminal"])


class ExecutePayload(BaseModel):
    command: str = Field(min_length=1, max_length=2000)
    cwd: str = ""
    confirmed: bool = False
    timeout_sec: int = Field(default=20, ge=5, le=60)


@router.post("/execute")
async def terminal_execute(body: ExecutePayload, user: AuthenticatedUser = Depends(require_authenticated_user)):
    assessment = assess_command(body.command)
    if assessment.level == "blocked":
        raise HTTPException(status_code=403, detail=assessment.reason)
    if assessment.level == "confirm" and not body.confirmed:
        return {"status": "confirm_required", "reason": assessment.reason, "command": body.command}

    cfg = load_config()
    provider = build_sandbox_provider(cfg)
    result = await provider.execute(user.user_key, body.command, body.cwd, body.timeout_sec, body.confirmed)
    return {
        "status": result.status,
        "stdout": result.stdout,
        "stderr": result.stderr,
        "exitCode": result.exit_code,
        "durationMs": result.duration_ms,
        "reason": result.reason,
        "audit": make_audit_record(user.user_key, body.command, result.status, result.reason or ""),
    }


@router.websocket("/ws")
async def terminal_websocket(ws: WebSocket):
    await ws.accept()
    user: AuthenticatedUser | None = None
    cfg = load_config()
    provider = build_sandbox_provider(cfg)

    try:
        while True:
            payload = await ws.receive_json()
            msg_type = payload.get("type")
            if msg_type == "auth":
                user = await verify_google_token(str(payload.get("token") or ""))
                health = await provider.health()
                await ws.send_json({"type": "ready", "email": user.email, "sandbox": health})
                continue
            if user is None:
                await ws.send_json({"type": "auth_error", "error": "Authenticate first."})
                continue
            if msg_type == "execute":
                cmd = str(payload.get("command") or "")
                assessment = assess_command(cmd)
                if assessment.level == "blocked":
                    await ws.send_json({"type": "error", "error": assessment.reason})
                    continue
                if assessment.level == "confirm" and not bool(payload.get("confirmed")):
                    await ws.send_json({"type": "confirm_required", "command": cmd, "reason": assessment.reason})
                    continue
                res = await provider.execute(user.user_key, cmd, str(payload.get("cwd") or ""), cfg.sandbox_timeout_sec, bool(payload.get("confirmed")))
                if res.stdout:
                    await ws.send_json({"type": "stdout", "text": res.stdout})
                if res.stderr:
                    await ws.send_json({"type": "stderr", "text": res.stderr})
                await ws.send_json({"type": "result", "status": res.status, "exitCode": res.exit_code, "durationMs": res.duration_ms, "reason": res.reason})
    except WebSocketDisconnect:
        return
