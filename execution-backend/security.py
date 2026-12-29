"""Command risk analysis, path confinement, and audit logging for Foros Execution Backend."""
from __future__ import annotations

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
    (re.compile(r"(^|\s)(docker|podman|kubectl|systemctl|service|mount|umount|mkfs|dd|shutdown|reboot|iptables)(\s|$)", re.I), "Host administration commands are blocked."),
    (re.compile(r"/etc/(shadow|passwd|sudoers)|/proc/.*environ|docker\.sock|\.env\b", re.I), "Access to host secrets or Docker socket is forbidden."),
    (re.compile(r"(^|\s)rm\s+-[a-z]*r[a-z]*f?[a-z]*\s+/($|\s)", re.I), "Root deletion is forbidden."),
    (re.compile(r"curl\s.*\|\s*(sh|bash)|wget\s.*\|\s*(sh|bash)", re.I), "Piped remote script execution is blocked."),
]

CONFIRM_BINS = {"rm", "rmdir", "mv", "chmod", "chown", "apt", "apt-get", "pip", "pip3", "npm"}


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
        return CommandAssessment("confirm", "Deleting files requires explicit confirmation.", tokens)
    if head in {"apt", "apt-get"}:
        return CommandAssessment("confirm", "Installing OS packages inside the isolated container requires confirmation.", tokens)
    if head in {"pip", "pip3"} and "install" in tokens[1:]:
        return CommandAssessment("confirm", "Installing Python packages requires confirmation.", tokens)
    if head == "npm" and any(a in {"install", "i", "uninstall", "update"} for a in tokens[1:]):
        return CommandAssessment("confirm", "Installing or modifying npm packages requires confirmation.", tokens)
    if head == "git" and any(a in {"reset", "clean", "rebase", "push"} for a in tokens[1:]):
        return CommandAssessment("confirm", f"git {tokens[1]} can modify repository state.", tokens)
    if head in CONFIRM_BINS and head not in {"npm", "pip", "pip3"}:
        return CommandAssessment("confirm", f"{head} modifies files or permissions.", tokens)
    return CommandAssessment("safe", "Allowed inside isolated user container.", tokens)


def resolve_user_path(user_root: Path, rel_path: str) -> Path:
    if "\x00" in rel_path or "\\" in rel_path:
        raise ValueError("Invalid characters in path.")
    cleaned = rel_path.strip().lstrip("/")
    if not cleaned or cleaned == ".":
        return user_root.resolve()
    candidate = (user_root / cleaned).resolve()
    root_resolved = user_root.resolve()
    if candidate != root_resolved and not str(candidate).startswith(str(root_resolved) + os.sep):
        raise ValueError("Path escapes user sandbox workspace.")
    return candidate


def format_audit_event(user_key: str, action: str, status: str, detail: str) -> dict:
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "user": user_key,
        "action": action,
        "status": status,
        "detail": detail[:240],
    }
