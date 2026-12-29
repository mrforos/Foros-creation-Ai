"""Runtime discovery for the isolated sandbox worker container."""
from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass, asdict


@dataclass
class RuntimeProbe:
    id: str
    label: str
    available: bool
    version: str | None
    binary: str | None


RUNTIME_SPECS: list[tuple[str, str, list[str], list[str]]] = [
    ("python", "Python 3", ["python3", "python"], ["--version"]),
    ("pip", "pip", ["pip3", "pip"], ["--version"]),
    ("node", "Node.js", ["node"], ["--version"]),
    ("npm", "npm", ["npm"], ["--version"]),
    ("java", "Java / OpenJDK", ["java"], ["-version"]),
    ("javac", "javac", ["javac"], ["-version"]),
    ("maven", "Maven", ["mvn"], ["--version"]),
    ("gradle", "Gradle", ["gradle"], ["--version"]),
    ("gcc", "GCC (C)", ["gcc"], ["--version"]),
    ("gpp", "G++ (C++)", ["g++"], ["--version"]),
    ("git", "Git", ["git"], ["--version"]),
    ("bash", "Bash", ["bash"], ["--version"]),
]


def _probe_binary(candidates: list[str], version_args: list[str]) -> tuple[bool, str | None, str | None]:
    for name in candidates:
        path = shutil.which(name)
        if not path:
            continue
        try:
            proc = subprocess.run(
                [path, *version_args],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            combined = (proc.stdout or proc.stderr or "").strip().splitlines()
            version = combined[0][:120] if combined else "installed"
            return True, version, path
        except Exception:
            return True, "installed", path
    return False, None, None


def probe_all_runtimes() -> list[dict]:
    results: list[dict] = []
    for rid, label, bins, args in RUNTIME_SPECS:
        available, version, binary = _probe_binary(bins, args)
        results.append(asdict(RuntimeProbe(rid, label, available, version, binary)))
    return results
