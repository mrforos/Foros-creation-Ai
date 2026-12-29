#!/usr/bin/env python3
"""
Automatic Hardware & Storage Pre-Flight Model Downloader for Qwen/Qwen-Image-2.1.
Verifies repository identity, license acceptance reminder, disk space (>=36 GB), and GPU VRAM (>=12 GB)
before caching weights into persistent storage (/data/.cache/foros-models on HF Spaces or MODEL_CACHE_DIR).
"""
from __future__ import annotations

import json
import os
import sys

from backend.qwen_editor import MODEL_ID, detect_qwen_hardware, validate_preconditions


def main() -> int:
    hw = detect_qwen_hardware()
    print(json.dumps(hw, indent=2))
    ok, msg = validate_preconditions(hw, allow_zerogpu=os.environ.get("SPACES_ZERO_GPU") == "1")
    if not ok:
        print(f"\n[Foros Qwen Setup] {msg}", file=sys.stderr)
        return 1

    from huggingface_hub import snapshot_download  # type: ignore

    print(f"\n[Foros Qwen Setup] Downloading {MODEL_ID} into persistent cache: {hw['cacheDir']} ...")
    path = snapshot_download(
        repo_id=MODEL_ID,
        cache_dir=hw["cacheDir"],
        resume_download=True,
    )
    print(f"[Foros Qwen Setup] Cached successfully at: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
