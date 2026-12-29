"""Per-user isolated Docker container runner with strict resource and security limits."""
from __future__ import annotations

import asyncio
import hashlib
import os
import shutil
from pathlib import Path
from typing import AsyncIterator

import docker
from docker.errors import NotFound

SANDBOX_IMAGE = os.getenv("SANDBOX_IMAGE", "foros-sandbox:latest")
SANDBOX_BASE_DIR = Path(os.getenv("SANDBOX_BASE_DIR", "/var/lib/foros-sandboxes"))
DEFAULT_CPU_QUOTA = int(float(os.getenv("CONTAINER_CPUS", "1.0")) * 100_000)
DEFAULT_MEMORY_LIMIT = os.getenv("CONTAINER_MEMORY", "512m")
DEFAULT_PIDS_LIMIT = int(os.getenv("CONTAINER_PIDS_LIMIT", "128"))
DEFAULT_TIMEOUT_SEC = int(os.getenv("EXECUTION_TIMEOUT_SEC", "30"))
ENABLE_NETWORK = os.getenv("SANDBOX_ALLOW_NETWORK", "false").lower() == "true"


def user_workspace_key(user_sub: str) -> str:
    digest = hashlib.sha256(user_sub.encode("utf-8")).hexdigest()[:16]
    return f"u_{digest}"


class DockerSandboxManager:
    def __init__(self) -> None:
        SANDBOX_BASE_DIR.mkdir(parents=True, exist_ok=True)
        self._client = docker.from_env()

    def ensure_user_dir(self, user_key: str) -> Path:
        user_dir = (SANDBOX_BASE_DIR / user_key).resolve()
        if not str(user_dir).startswith(str(SANDBOX_BASE_DIR.resolve()) + os.sep):
            raise ValueError("Invalid sandbox user path.")
        user_dir.mkdir(parents=True, exist_ok=True)
        return user_dir

    def container_name(self, user_key: str) -> str:
        return f"foros-sandbox-{user_key}"

    def ensure_container(self, user_key: str) -> str:
        name = self.container_name(user_key)
        try:
            container = self._client.containers.get(name)
            if container.status != "running":
                container.start()
            return container.id
        except NotFound:
            user_dir = self.ensure_user_dir(user_key)
            # Never mount the host Docker socket inside user containers.
            # Run strictly as non-root user with dropped capabilities and resource quotas.
            container = self._client.containers.run(
                SANDBOX_IMAGE,
                command=["sleep", "infinity"],
                name=name,
                detach=True,
                user="1000:1000",
                working_dir="/workspace",
                volumes={str(user_dir): {"bind": "/workspace", "mode": "rw"}},
                network_mode="bridge" if ENABLE_NETWORK else "none",
                mem_limit=DEFAULT_MEMORY_LIMIT,
                memswap_limit=DEFAULT_MEMORY_LIMIT,
                cpu_period=100_000,
                cpu_quota=DEFAULT_CPU_QUOTA,
                pids_limit=DEFAULT_PIDS_LIMIT,
                cap_drop=["ALL"],
                security_opt=["no-new-privileges:true"],
                read_only=True,
                tmpfs={"/tmp": "rw,noexec,nosuid,size=128m", "/home/sandbox": "rw,size=256m"},
                environment={
                    "HOME": "/home/sandbox",
                    "PYTHONDONTWRITEBYTECODE": "1",
                    "NPM_CONFIG_CACHE": "/home/sandbox/.npm",
                    "PIP_CACHE_DIR": "/home/sandbox/.cache/pip",
                },
            )
            return container.id

    async def exec_stream(
        self,
        user_key: str,
        tokens: list[str],
        cwd_rel: str = "",
        timeout_sec: int = DEFAULT_TIMEOUT_SEC,
        allow_network: bool = False,
    ) -> AsyncIterator[tuple[str, str]]:
        """Runs a tokenized command inside the user's isolated Docker container."""
        self.ensure_container(user_key)
        container = self._client.containers.get(self.container_name(user_key))
        safe_cwd = "/workspace" if not cwd_rel.strip() else f"/workspace/{cwd_rel.strip().strip('/')}"
        if ".." in safe_cwd:
            yield ("stderr", "Path traversal blocked.\n")
            yield ("exit", "1")
            return

        _ = allow_network  # Controlled strictly by container network_mode policy
        exec_id = self._client.api.exec_create(
            container.id,
            cmd=tokens,
            workdir=safe_cwd,
            user="1000:1000",
            stdout=True,
            stderr=True,
            tty=False,
        )

        loop = asyncio.get_running_loop()

        def _read_output() -> bytes:
            return self._client.api.exec_start(exec_id["Id"], stream=False, demux=False)

        try:
            raw = await asyncio.wait_for(loop.run_in_executor(None, _read_output), timeout=timeout_sec)
            inspect = self._client.api.exec_inspect(exec_id["Id"])
            text = (raw or b"").decode("utf-8", errors="replace")[:131072]
            if text:
                yield ("stdout", text)
            yield ("exit", str(inspect.get("ExitCode", 0)))
        except asyncio.TimeoutError:
            yield ("stderr", f"Execution timed out after {timeout_sec}s.\n")
            yield ("exit", "124")

    def cleanup_container(self, user_key: str, delete_workspace: bool = False) -> None:
        name = self.container_name(user_key)
        try:
            container = self._client.containers.get(name)
            container.stop(timeout=3)
            container.remove(force=True)
        except NotFound:
            pass
        if delete_workspace:
            user_dir = self.ensure_user_dir(user_key)
            shutil.rmtree(user_dir, ignore_errors=True)
