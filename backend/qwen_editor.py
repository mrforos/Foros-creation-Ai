#!/usr/bin/env python3
"""
Foros Creation AI — Self-Hosted Qwen/Qwen-Image-2.1 Photo Editing Engine
Official Model: https://github.com/QwenLM/Qwen-Image-2.1
Weights: https://huggingface.co/Qwen/Qwen-Image-2.1

License Notice: Qwen Research License Agreement (research & non-commercial evaluation by default;
commercial service deployment requires separate Alibaba Cloud licensing).

Safety Guardrail: Strictly refuses to attempt loading Qwen/Qwen-Image-2.1 on CPU-only or <12 GB VRAM
servers to prevent OOM crashes and indefinite hangs. Supports NVIDIA CUDA GPU, Hugging Face ZeroGPU
(@spaces.GPU when SPACES_ZERO_GPU=1), and optional mask-restricted pixel compositing.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

MODEL_ID = os.environ.get("QWEN_IMAGE_MODEL_ID", "Qwen/Qwen-Image-2.1").strip() or "Qwen/Qwen-Image-2.1"
MIN_VRAM_MB = 12 * 1024
RECOMMENDED_VRAM_MB = 16 * 1024
MIN_DISK_FREE_GB = 36.0

_PIPELINE_SINGLETON: Any = None


def resolve_cache_dir(explicit: str | None = None) -> str:
    if explicit:
        return os.path.abspath(explicit)
    env_dir = (os.environ.get("MODEL_CACHE_DIR") or os.environ.get("HF_HOME") or "").strip()
    if env_dir:
        return os.path.abspath(env_dir)
    if os.path.isdir("/data") and os.access("/data", os.W_OK):
        return "/data/.cache/foros-models"
    return os.path.join(os.path.expanduser("~"), ".cache", "foros-models")


def detect_qwen_hardware(cache_dir: str | None = None) -> dict[str, Any]:
    resolved_cache = resolve_cache_dir(cache_dir)
    os.makedirs(resolved_cache, exist_ok=True)
    disk = shutil.disk_usage(resolved_cache)
    disk_free_gb = round(disk.free / (1024**3), 1)

    gpu_name = None
    vram_total_mb = None
    cuda_available = False

    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=3,
        ).strip()
        if out:
            parts = [p.strip() for p in out.splitlines()[0].split(",")]
            gpu_name = parts[0] if parts else "NVIDIA GPU"
            if len(parts) > 1 and parts[1].isdigit():
                vram_total_mb = int(parts[1])
            cuda_available = True
    except Exception:
        pass

    pkgs = {
        pkg: importlib.util.find_spec(pkg) is not None
        for pkg in ("torch", "diffusers", "transformers", "accelerate", "PIL", "spaces", "huggingface_hub")
    }

    if cuda_available and vram_total_mb is None and pkgs["torch"]:
        try:
            import torch  # type: ignore

            if torch.cuda.is_available():
                props = torch.cuda.get_device_properties(0)
                gpu_name = props.name
                vram_total_mb = int(props.total_memory // (1024 * 1024))
        except Exception:
            pass

    zero_gpu = os.environ.get("SPACES_ZERO_GPU") == "1" or bool(pkgs.get("spaces") and os.environ.get("SPACE_ID"))
    weights_cached = any(
        os.path.exists(p)
        for p in (
            os.path.join(resolved_cache, "hub", "models--Qwen--Qwen-Image-2.1"),
            os.path.join(resolved_cache, "models--Qwen--Qwen-Image-2.1"),
        )
    )

    return {
        "modelId": MODEL_ID,
        "repoUrl": "https://github.com/QwenLM/Qwen-Image-2.1",
        "license": "Qwen Research License Agreement (Non-Commercial default)",
        "cacheDir": resolved_cache,
        "diskFreeGb": disk_free_gb,
        "gpuName": gpu_name,
        "vramTotalMb": vram_total_mb,
        "cudaAvailable": cuda_available,
        "zeroGpuDetected": zero_gpu,
        "weightsCachedLocally": weights_cached,
        "installedPackages": pkgs,
    }


def validate_preconditions(hw: dict[str, Any], allow_zerogpu: bool = False) -> tuple[bool, str]:
    pkgs = hw["installedPackages"]
    missing = [p for p in ("torch", "diffusers", "transformers", "accelerate", "PIL") if not pkgs.get(p)]
    if missing:
        return False, f"Missing required Python packages: {', '.join(missing)}. Run scripts/install_qwen_editor.sh."

    if allow_zerogpu and hw.get("zeroGpuDetected") and pkgs.get("spaces"):
        return True, "Hugging Face ZeroGPU mode enabled."

    vram = hw.get("vramTotalMb") or 0
    if not hw.get("cudaAvailable") or vram < MIN_VRAM_MB:
        return (
            False,
            f"Qwen/Qwen-Image-2.1 requires an NVIDIA CUDA GPU with >=12 GB VRAM (>=16 GB recommended for BF16). Detected GPU={hw.get('gpuName')}, VRAM={vram} MB. Refusing unsafe CPU load.",
        )

    if not hw.get("weightsCachedLocally") and (hw.get("diskFreeGb") or 0) < MIN_DISK_FREE_GB:
        return (
            False,
            f"Insufficient free disk space ({hw.get('diskFreeGb')} GB) to download Qwen/Qwen-Image-2.1 (~33 GB).",
        )

    return True, "Hardware and dependencies verified for Qwen/Qwen-Image-2.1."


def get_qwen_pipeline(cache_dir: str, zerogpu: bool = False):
    global _PIPELINE_SINGLETON
    if _PIPELINE_SINGLETON is not None:
        return _PIPELINE_SINGLETON

    import torch  # type: ignore
    from diffusers import QwenImage21Pipeline  # type: ignore

    os.environ["HF_HOME"] = cache_dir
    pipe = QwenImage21Pipeline.from_pretrained(
        MODEL_ID,
        torch_dtype=torch.bfloat16,
        cache_dir=cache_dir,
    )

    if not zerogpu and torch.cuda.is_available():
        vram_mb = torch.cuda.get_device_properties(0).total_memory // (1024 * 1024)
        if vram_mb >= RECOMMENDED_VRAM_MB:
            pipe.to("cuda")
        else:
            # 12-15 GB GPUs safely use model CPU offload instead of crashing VRAM
            pipe.enable_model_cpu_offload()
    elif zerogpu:
        pipe.to("cuda")

    _PIPELINE_SINGLETON = pipe
    return pipe


def run_qwen_edit(
    image_path: Path,
    prompt: str,
    output_path: Path,
    output_format: str = "png",
    mask_path: Path | None = None,
    cache_dir: str | None = None,
    zerogpu: bool = False,
) -> dict[str, Any]:
    hw = detect_qwen_hardware(cache_dir)
    ok, msg = validate_preconditions(hw, allow_zerogpu=zerogpu)
    if not ok:
        raise RuntimeError(msg)

    from PIL import Image  # type: ignore

    source_img = Image.open(image_path)
    orig_rgba = source_img.convert("RGBA")

    def _infer() -> Image.Image:
        import torch  # type: ignore

        pipe = get_qwen_pipeline(hw["cacheDir"], zerogpu=zerogpu)
        with torch.inference_mode():
            result = pipe(
                image=[orig_rgba.convert("RGB")],
                prompt=prompt,
                num_inference_steps=40,
                true_cfg_scale=4.0,
            )
            return result.images[0]

    if zerogpu and hw["installedPackages"].get("spaces"):
        import spaces  # type: ignore

        infer_fn = spaces.GPU(_infer)
        edited = infer_fn()
    else:
        edited = _infer()

    # Ensure output matches original dimensions cleanly before optional mask composite
    if edited.size != orig_rgba.size:
        edited = edited.resize(orig_rgba.size, Image.Resampling.LANCZOS)

    if mask_path and mask_path.exists():
        mask_gray = Image.open(mask_path).convert("L")
        if mask_gray.size != orig_rgba.size:
            mask_gray = mask_gray.resize(orig_rgba.size, Image.Resampling.BILINEAR)
        edited_rgba = edited.convert("RGBA")
        # Composite strictly inside the user-painted white mask so unmasked pixels remain identical to original
        final_img = Image.composite(edited_rgba, orig_rgba, mask_gray)
    else:
        final_img = edited

    fmt = output_format.lower()
    if fmt in ("jpg", "jpeg"):
        final_img.convert("RGB").save(output_path, format="JPEG", quality=92)
    elif fmt == "webp":
        final_img.save(output_path, format="WEBP", quality=92)
    else:
        final_img.save(output_path, format="PNG")

    return {
        "ok": True,
        "modelId": MODEL_ID,
        "width": final_img.width,
        "height": final_img.height,
        "summary": f"Edited image with self-hosted {MODEL_ID} ({hw.get('gpuName') or 'ZeroGPU'}).",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Foros Creation AI — Qwen/Qwen-Image-2.1 Photo Editor")
    sub = parser.add_subparsers(dest="cmd", required=True)

    hw_cmd = sub.add_parser("hardware", help="Inspect GPU, VRAM, disk, cache, and Python dependencies")
    hw_cmd.add_argument("--cache-dir", default=None)

    edit_cmd = sub.add_parser("edit", help="Run Qwen/Qwen-Image-2.1 photo edit")
    edit_cmd.add_argument("--image", required=True)
    edit_cmd.add_argument("--prompt", required=True)
    edit_cmd.add_argument("--output", required=True)
    edit_cmd.add_argument("--format", default="png", choices=["png", "jpeg", "jpg", "webp"])
    edit_cmd.add_argument("--mask", default=None)
    edit_cmd.add_argument("--cache-dir", default=None)
    edit_cmd.add_argument("--zerogpu", action="store_true")

    args = parser.parse_args()
    if args.cmd == "hardware":
        print(json.dumps(detect_qwen_hardware(args.cache_dir)))
        return 0

    try:
        res = run_qwen_edit(
            image_path=Path(args.image),
            prompt=args.prompt,
            output_path=Path(args.output),
            output_format=args.format,
            mask_path=Path(args.mask) if args.mask else None,
            cache_dir=args.cache_dir,
            zerogpu=bool(args.zerogpu),
        )
        print(json.dumps(res))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
