"""Sandbox Provider abstraction — never silently falls back to unsafe host execution."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional

import httpx

from backend.config import AppConfig


@dataclass
class ExecutionResult:
    status: str  # completed | error | stopped | blocked | not_configured
    stdout: str
    stderr: str
    exit_code: Optional[int]
    duration_ms: int
    reason: Optional[str] = None


class SandboxProvider(ABC):
    @abstractmethod
    async def health(self) -> dict:
        ...

    @abstractmethod
    async def execute(self, user_key: str, command: str, cwd: str, timeout_sec: int, confirmed: bool) -> ExecutionResult:
        ...


class NotConfiguredSandboxProvider(SandboxProvider):
    """Fail-closed default when no independent isolated sandbox worker is configured."""

    MESSAGE = "Execution engine not configured. Secure sandbox deployment is required."

    async def health(self) -> dict:
        return {"ready": False, "provider": "none", "message": self.MESSAGE}

    async def execute(self, user_key: str, command: str, cwd: str, timeout_sec: int, confirmed: bool) -> ExecutionResult:
        _ = (user_key, command, cwd, timeout_sec, confirmed)
        return ExecutionResult(
            status="not_configured",
            stdout="",
            stderr=self.MESSAGE,
            exit_code=None,
            duration_ms=0,
            reason=self.MESSAGE,
        )


class ExternalWorkerSandboxProvider(SandboxProvider):
    """Delegates execution to an independently isolated sandbox worker over HTTPS."""

    def __init__(self, worker_url: str, shared_token: Optional[str]) -> None:
        self._base = worker_url.rstrip("/")
        self._headers = {"X-Foros-Backend-Token": shared_token} if shared_token else {}

    async def health(self) -> dict:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{self._base}/health", headers=self._headers)
            if resp.status_code == 200:
                return {"ready": True, "provider": "external-worker", "details": resp.json()}
            return {"ready": False, "provider": "external-worker", "message": f"Worker returned HTTP {resp.status_code}."}
        except Exception as exc:
            return {"ready": False, "provider": "external-worker", "message": f"Unreachable sandbox worker: {exc}"}

    async def execute(self, user_key: str, command: str, cwd: str, timeout_sec: int, confirmed: bool) -> ExecutionResult:
        payload = {
            "user_key": user_key,
            "command": command,
            "cwd": cwd,
            "timeout_sec": timeout_sec,
            "confirmed": confirmed,
        }
        try:
            async with httpx.AsyncClient(timeout=timeout_sec + 5) as client:
                resp = await client.post(f"{self._base}/execute", json=payload, headers=self._headers)
            if resp.status_code != 200:
                return ExecutionResult("error", "", resp.text[:400], resp.status_code, 0, "Sandbox worker rejected request.")
            data = resp.json()
            return ExecutionResult(
                status=str(data.get("status", "completed")),
                stdout=str(data.get("stdout", ""))[:131072],
                stderr=str(data.get("stderr", ""))[:65536],
                exit_code=data.get("exitCode"),
                duration_ms=int(data.get("durationMs", 0)),
                reason=data.get("reason"),
            )
        except Exception as exc:
            return ExecutionResult("error", "", f"Sandbox worker communication error: {exc}", 1, 0, str(exc))


def build_sandbox_provider(cfg: AppConfig) -> SandboxProvider:
    if cfg.execution_backend_url:
        return ExternalWorkerSandboxProvider(cfg.execution_backend_url, cfg.execution_backend_token)
    return NotConfiguredSandboxProvider()
