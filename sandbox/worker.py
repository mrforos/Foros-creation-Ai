"""Dedicated isolated FastAPI sandbox worker matching ExternalWorkerSandboxProvider.

Deploy this worker in a separate unprivileged container on an internal network.
Never mount the host Docker socket into this worker.
"""
from __future__ import annotations

import hmac
import os
import re
import shlex
import subprocess
import time
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from sandbox.java_runtime import run_java_source
from sandbox.node_runtime import run_node_script
from sandbox.python_runtime import run_python_script
from sandbox.runtime_manager import probe_all_runtimes

SANDBOX_BASE = Path(os.getenv("SANDBOX_BASE_DIR", "/tmp/foros-worker-sandboxes")).resolve()
WORKER_TOKEN = (os.getenv("EXECUTION_BACKEND_TOKEN") or "").strip()
MAX_OUTPUT_BYTES = 128 * 1024

BLOCKED_PREFIXES = (
    "sudo",
    "su",
    "chmod",
    "chown",
    "mount",
    "umount",
    "systemctl",
    "service",
    "docker",
    "podman",
    "kubectl",
    "curl",
    "wget",
    "nc",
    "netcat",
    "ssh",
    "scp",
)
CHAIN_PATTERN = re.compile(r"[;&|`$<>]")
SAFE_USER_KEY = re.compile(r"^[a-fA-F0-9_-]{8,64}$")

app = FastAPI(title="Foros Creation AI Sandbox Worker", version="1.0.0")


class ExecuteRequest(BaseModel):
    user_key: str = Field(..., min_length=8, max_length=64)
    command: str = Field(..., min_length=1, max_length=2000)
    cwd: str = Field(default="", max_length=256)
    timeout_sec: int = Field(default=20, ge=1, le=60)
    confirmed: bool = False


def verify_internal_token(x_foros_backend_token: str | None = Header(default=None)) -> None:
    if not WORKER_TOKEN:
        return
    if not x_foros_backend_token or not hmac.compare_digest(x_foros_backend_token, WORKER_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid backend worker token.")


def _user_root(user_key: str) -> Path:
    if not SAFE_USER_KEY.match(user_key):
        raise HTTPException(status_code=400, detail="Invalid user sandbox key.")
    root = (SANDBOX_BASE / user_key).resolve()
    if not str(root).startswith(str(SANDBOX_BASE) + os.sep):
        raise HTTPException(status_code=403, detail="Sandbox path error.")
    root.mkdir(parents=True, exist_ok=True)
    return root


def _resolve_cwd(user_root: Path, cwd: str) -> Path:
    cleaned = (cwd or "").strip().lstrip("/")
    if not cleaned:
        return user_root
    target = (user_root / cleaned).resolve()
    if target != user_root and not str(target).startswith(str(user_root) + os.sep):
        raise HTTPException(status_code=403, detail="Directory traversal blocked.")
    target.mkdir(parents=True, exist_ok=True)
    return target


@app.get("/health")
async def health(_: None = Depends(verify_internal_token)) -> dict:
    return {
        "status": "online",
        "worker": "foros-sandbox-worker",
        "runtimes": probe_all_runtimes(),
    }


@app.post("/execute")
async def execute(body: ExecuteRequest, _: None = Depends(verify_internal_token)) -> dict:
    command = body.command.strip()
    if CHAIN_PATTERN.search(command):
        return {
            "status": "blocked",
            "stdout": "",
            "stderr": "Command chaining, piping, and redirection are blocked in the sandbox worker.",
            "exitCode": 126,
            "durationMs": 0,
            "reason": "Blocked shell metacharacter",
        }

    try:
        tokens = shlex.split(command, posix=True)
    except ValueError as exc:
        return {"status": "error", "stdout": "", "stderr": str(exc), "exitCode": 2, "durationMs": 0}

    if not tokens:
        return {"status": "error", "stdout": "", "stderr": "Empty command.", "exitCode": 2, "durationMs": 0}

    head = os.path.basename(tokens[0]).lower()
    if head in BLOCKED_PREFIXES:
        return {
            "status": "blocked",
            "stdout": "",
            "stderr": f"Command '{head}' is blocked inside the isolated worker.",
            "exitCode": 126,
            "durationMs": 0,
            "reason": f"Blocked binary: {head}",
        }

    if head in {"rm", "mv"} and not body.confirmed:
        return {
            "status": "blocked",
            "stdout": "",
            "stderr": f"Command '{head}' requires explicit user confirmation.",
            "exitCode": 126,
            "durationMs": 0,
            "reason": "Confirmation required",
        }

    root = _user_root(body.user_key)
    cwd_path = _resolve_cwd(root, body.cwd)

    if head in {"python3", "python"} and len(tokens) >= 2 and not tokens[1].startswith("-"):
        rel = os.path.relpath((cwd_path / tokens[1]).resolve(), root)
        return run_python_script(root, rel, tokens[2:], body.timeout_sec)

    if head == "node" and len(tokens) >= 2 and not tokens[1].startswith("-"):
        rel = os.path.relpath((cwd_path / tokens[1]).resolve(), root)
        return run_node_script(root, rel, tokens[2:], body.timeout_sec)

    if head == "java" and len(tokens) == 2 and tokens[1].endswith(".java"):
        rel = os.path.relpath((cwd_path / tokens[1]).resolve(), root)
        return run_java_source(root, rel, body.timeout_sec)

    tmp_dir = root / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    safe_env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(root),
        "TMPDIR": str(tmp_dir),
    }

    started = time.monotonic()
    try:
        proc = subprocess.run(
            tokens,
            cwd=str(cwd_path),
            env=safe_env,
            shell=False,
            capture_output=True,
            text=True,
            timeout=body.timeout_sec,
            check=False,
        )
        return {
            "status": "completed" if proc.returncode == 0 else "error",
            "stdout": (proc.stdout or "")[:MAX_OUTPUT_BYTES],
            "stderr": (proc.stderr or "")[: MAX_OUTPUT_BYTES // 2],
            "exitCode": proc.returncode,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
    except FileNotFoundError:
        return {
            "status": "error",
            "stdout": "",
            "stderr": f"Command not installed in sandbox worker: {head}",
            "exitCode": 127,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
    except subprocess.TimeoutExpired:
        return {
            "status": "stopped",
            "stdout": "",
            "stderr": f"Command timed out after {body.timeout_sec}s.",
            "exitCode": 124,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
