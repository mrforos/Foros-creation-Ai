"""Isolated Node.js runner with stripped environment and execution limits."""
from __future__ import annotations

import os
import shutil
import subprocess
import time
from pathlib import Path

MAX_OUTPUT_BYTES = 128 * 1024


def run_node_script(
    user_root: Path,
    script_rel: str,
    args: list[str] | None = None,
    timeout_sec: int = 20,
) -> dict:
    node_bin = shutil.which("node")
    if not node_bin:
        return {"status": "error", "stdout": "", "stderr": "Node.js is not installed in this worker.", "exitCode": 127, "durationMs": 0}

    script_path = (user_root / script_rel.lstrip("/")).resolve()
    if not str(script_path).startswith(str(user_root.resolve()) + os.sep):
        return {"status": "blocked", "stdout": "", "stderr": "Path traversal blocked.", "exitCode": 126, "durationMs": 0}
    if not script_path.is_file():
        return {"status": "error", "stdout": "", "stderr": f"Script not found: {script_rel}", "exitCode": 2, "durationMs": 0}

    tmp_dir = user_root / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(user_root),
        "TMPDIR": str(tmp_dir),
        "NODE_OPTIONS": "--max-old-space-size=256",
        "NPM_CONFIG_CACHE": str(user_root / ".npm-cache"),
    }

    started = time.monotonic()
    try:
        proc = subprocess.run(
            [node_bin, str(script_path), *(args or [])],
            cwd=str(script_path.parent),
            env=env,
            capture_output=True,
            text=True,
            timeout=max(1, min(60, timeout_sec)),
            check=False,
        )
        return {
            "status": "completed" if proc.returncode == 0 else "error",
            "stdout": (proc.stdout or "")[:MAX_OUTPUT_BYTES],
            "stderr": (proc.stderr or "")[: MAX_OUTPUT_BYTES // 2],
            "exitCode": proc.returncode,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
    except subprocess.TimeoutExpired:
        return {
            "status": "stopped",
            "stdout": "",
            "stderr": f"Node.js execution timed out after {timeout_sec}s.",
            "exitCode": 124,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
