#!/usr/bin/env python3
"""Verification script for Qwen/Qwen-Image-2.1 hardware checks and worker configuration."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.qwen_editor import detect_qwen_hardware, validate_preconditions  # noqa: E402


def main() -> int:
    hw = detect_qwen_hardware()
    ok, msg = validate_preconditions(hw, allow_zerogpu=os.environ.get("SPACES_ZERO_GPU") == "1")
    report = {
        "modelId": hw["modelId"],
        "repoUrl": hw["repoUrl"],
        "license": hw["license"],
        "hardware": hw,
        "localExecutionReady": ok,
        "statusMessage": msg,
        "externalWorkerConfigured": bool(os.environ.get("QWEN_WORKER_URL", "").strip()),
        "paidApisRequired": False,
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
