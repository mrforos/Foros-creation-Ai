"""Isolated Java (OpenJDK) compile-and-run adapter."""
from __future__ import annotations

import os
import shutil
import subprocess
import time
from pathlib import Path

MAX_OUTPUT_BYTES = 128 * 1024


def run_java_source(
    user_root: Path,
    source_rel: str,
    timeout_sec: int = 25,
) -> dict:
    javac_bin = shutil.which("javac")
    java_bin = shutil.which("java")
    if not javac_bin or not java_bin:
        return {
            "status": "error",
            "stdout": "",
            "stderr": "OpenJDK (javac/java) is not installed in this sandbox worker.",
            "exitCode": 127,
            "durationMs": 0,
        }

    src_path = (user_root / source_rel.lstrip("/")).resolve()
    if not str(src_path).startswith(str(user_root.resolve()) + os.sep):
        return {"status": "blocked", "stdout": "", "stderr": "Path traversal blocked.", "exitCode": 126, "durationMs": 0}
    if not src_path.is_file() or src_path.suffix != ".java":
        return {"status": "error", "stdout": "", "stderr": f"Java file not found: {source_rel}", "exitCode": 2, "durationMs": 0}

    build_dir = user_root / ".java-build"
    build_dir.mkdir(parents=True, exist_ok=True)
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(user_root),
        "TMPDIR": str(user_root / ".tmp"),
        "JAVA_TOOL_OPTIONS": "-Xmx256m",
    }
    (user_root / ".tmp").mkdir(parents=True, exist_ok=True)

    started = time.monotonic()
    try:
        compile_proc = subprocess.run(
            [javac_bin, "-d", str(build_dir), str(src_path)],
            cwd=str(src_path.parent),
            env=env,
            capture_output=True,
            text=True,
            timeout=max(5, min(60, timeout_sec)),
            check=False,
        )
        if compile_proc.returncode != 0:
            return {
                "status": "error",
                "stdout": (compile_proc.stdout or "")[:MAX_OUTPUT_BYTES],
                "stderr": (compile_proc.stderr or "")[: MAX_OUTPUT_BYTES // 2],
                "exitCode": compile_proc.returncode,
                "durationMs": int((time.monotonic() - started) * 1000),
            }

        class_name = src_path.stem
        run_proc = subprocess.run(
            [java_bin, "-cp", str(build_dir), class_name],
            cwd=str(src_path.parent),
            env=env,
            capture_output=True,
            text=True,
            timeout=max(1, min(60, timeout_sec)),
            check=False,
        )
        return {
            "status": "completed" if run_proc.returncode == 0 else "error",
            "stdout": (run_proc.stdout or "")[:MAX_OUTPUT_BYTES],
            "stderr": (run_proc.stderr or "")[: MAX_OUTPUT_BYTES // 2],
            "exitCode": run_proc.returncode,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
    except subprocess.TimeoutExpired:
        return {
            "status": "stopped",
            "stdout": "",
            "stderr": f"Java execution timed out after {timeout_sec}s.",
            "exitCode": 124,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
