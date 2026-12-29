"""Security validation, path confinement, constant-time checks, and command policy."""
from __future__ import annotations

import hmac
import os
import re
import shlex
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

RiskLevel = Literal["safe", "confirm", "blocked"]

BLOCKED_PATTERNS = [
    (re.compile(r"(^|\s)(sudo|su|doas|pkexec)(\s|$)", re.I), "Privilege escalation is blocked."),
    (re.compile(r"(^|\s)(docker|podman|kubectl|systemctl|service|mount|umount|mkfs|dd|shutdown|reboot|iptables)(\s|$)", re.I), "Host and container administration commands are blocked."),
    (re.compile(r"(^|\s)(apt|apt-get|dpkg|yum|dnf|pacman|apk)(\s|$)", re.I), "System package installation is blocked outside an isolated worker container."),
    (re.compile(r"/etc/(shadow|passwd|sudoers)|/proc/.*environ|docker\.sock|\.env\b|process\.env", re.I), "Access to host credentials, secrets, or Docker socket is forbidden."),
    (re.compile(r"(^|\s)rm\s+-[a-z]*r[a-z]*f?[a-z]*\s+/($|\s)", re.I), "Root filesystem deletion is strictly forbidden."),
    (re.compile(r";\s*|\|\||\s&&\s|`|\$\(|curl\s.*\|\s*(sh|bash)|wget\s.*\|\s*(sh|bash)", re.I), "Shell chaining and piped remote scripts are blocked."),
]

CONFIRM_BINS = {"rm", "rmdir", "mv", "chmod", "chown", "pip", "pip3", "npm"}


@dataclass
class CommandAssessment:
    level: RiskLevel
    reason: str
    tokens: list[str]


def assess_command(raw_command: str) -> CommandAssessment:
    cmd = (raw_command or "").strip()
    if not cmd:
        return CommandAssessment("blocked", "Empty command.", [])
    if len(cmd) > 2000:
        return CommandAssessment("blocked", "Command exceeds 2,000 characters.", [])
    for pattern, reason in BLOCKED_PATTERNS:
        if pattern.search(cmd):
            return CommandAssessment("blocked", reason, [])
    try:
        tokens = shlex.split(cmd)
    except ValueError as exc:
        return CommandAssessment("blocked", f"Invalid command quoting: {exc}", [])
    if not tokens:
        return CommandAssessment("blocked", "Empty command.", [])

    head = tokens[0]
    if head in {"rm", "rmdir"}:
        return CommandAssessment("confirm", "Deleting files or directories requires explicit confirmation.", tokens)
    if head == "mv":
        return CommandAssessment("confirm", "Moving or overwriting files requires confirmation.", tokens)
    if head in {"pip", "pip3"} and "install" in tokens[1:]:
        return CommandAssessment("confirm", "Installing Python packages requires confirmation inside the isolated worker.", tokens)
    if head == "npm" and any(a in {"install", "i", "uninstall", "update"} for a in tokens[1:]):
        return CommandAssessment("confirm", "Modifying npm packages requires confirmation inside the isolated worker.", tokens)
    if head == "git" and any(a in {"reset", "clean", "push", "rebase"} for a in tokens[1:]):
        return CommandAssessment("confirm", f"git {tokens[1]} can modify history or remote state.", tokens)
    if head in CONFIRM_BINS and head not in {"pip", "pip3", "npm"}:
        return CommandAssessment("confirm", f"{head} modifies files or permissions.", tokens)
    return CommandAssessment("safe", "Allowed command.", tokens)


def resolve_confined_path(base_root: Path, rel_path: str) -> Path:
    if "\x00" in rel_path or "\\" in rel_path:
        raise ValueError("Invalid characters in path.")
    cleaned = rel_path.strip()
    if not cleaned or cleaned == ".":
        return base_root.resolve()
    if cleaned.startswith("/") or cleaned.startswith("~"):
        raise ValueError("Only relative workspace paths are allowed.")
    resolved_base = base_root.resolve()
    candidate = (resolved_base / cleaned).resolve()
    if candidate != resolved_base and not str(candidate).startswith(str(resolved_base) + os.sep):
        raise ValueError("Path traversal blocked.")
    return candidate


def verify_constant_time(expected: str, provided: str) -> bool:
    if not expected or not provided:
        return False
    return hmac.compare_digest(expected.encode("utf-8"), provided.encode("utf-8"))


def redact_secrets(text: str) -> str:
    return re.sub(r"(AIza[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|hf_[0-9A-Za-z]{20,}|sk-[0-9A-Za-z]{20,})", "[REDACTED]", text)


def make_audit_record(user_key: str, action: str, status: str, detail: str = "") -> dict:
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "user": user_key,
        "action": redact_secrets(action)[:200],
        "status": status,
        "detail": redact_secrets(detail)[:240],
    }
