"""Isolated Python runner with per-user virtualenv directory, stripped environment, and timeout."""
from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

MAX_OUTPUT_BYTES = 128 * 1024


def ensure_user_venv(user_root: Path) -> Path:
    venv_dir = user_root / ".venvs" / "default"
    python_bin = venv_dir / "bin" / "python3"
    if not python_bin.exists():
        venv_dir.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["python3", "-m", "venv", str(venv_dir)],
            check=False,
            timeout=30,
            capture_output=True,
        )
    return python_bin if python_bin.exists() else Path("python3")


def run_python_script(
    user_root: Path,
    script_rel: str,
    args: list[str] | None = None,
    timeout_sec: int = 20,
) -> dict:
    script_path = (user_root / script_rel.lstrip("/")).resolve()
    if not str(script_path).startswith(str(user_root.resolve()) + os.sep):
        return {"status": "blocked", "stdout": "", "stderr": "Path traversal blocked.", "exitCode": 126, "durationMs": 0}
    if not script_path.is_file():
        return {"status": "error", "stdout": "", "stderr": f"Script not found: {script_rel}", "exitCode": 2, "durationMs": 0}

    python_bin = ensure_user_venv(user_root)
    env = {
        "PATH": f"{user_root / '.venvs' / 'default' / 'bin'}:/usr/local/bin:/usr/bin:/bin",
        "HOME": str(user_root),
        "TMPDIR": str(user_root / ".tmp"),
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
    }
    (user_root / ".tmp").mkdir(parents=True, exist_ok=True)

    started = time.monotonic()
    try:
        proc = subprocess.run(
            [str(python_bin), str(script_path), *(args or [])],
            cwd=str(script_path.parent),
            env=env,
            capture_output=True,
            text=True,
            timeout=max(1, min(60, timeout_sec)),
            check=False,
        )
        duration_ms = int((time.monotonic() - started) * 1000)
        return {
            "status": "completed" if proc.returncode == 0 else "error",
            "stdout": (proc.stdout or "")[:MAX_OUTPUT_BYTES],
            "stderr": (proc.stderr or "")[: MAX_OUTPUT_BYTES // 2],
            "exitCode": proc.returncode,
            "durationMs": duration_ms,
        }
    except subprocess.TimeoutExpired:
        return {
            "status": "stopped",
            "stdout": "",
            "stderr": f"Python execution timed out after {timeout_sec}s.",
            "exitCode": 124,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
