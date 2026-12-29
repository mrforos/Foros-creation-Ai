"""Standalone Self-Hosted Qwen/Qwen-Image-2.1 Inference Worker (FastAPI).

Deploy this microservice on any NVIDIA CUDA GPU machine or GPU Space and configure:
  QWEN_WORKER_URL=https://your-gpu-worker.example.com
  QWEN_WORKER_TOKEN=<shared-bearer-secret>
on the main Foros Creation AI application server.
"""
from __future__ import annotations

import base64
import hmac
import os
import tempfile
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from backend.qwen_editor import detect_qwen_hardware, run_qwen_edit, validate_preconditions

app = FastAPI(title="Foros Qwen/Qwen-Image-2.1 Self-Hosted Worker", version="1.0.0")
WORKER_TOKEN = os.environ.get("QWEN_WORKER_TOKEN", "").strip()


def verify_worker_token(authorization: str | None = Header(default=None)) -> None:
    if not WORKER_TOKEN:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing worker bearer token.")
    candidate = authorization[len("Bearer ") :].strip()
    if not hmac.compare_digest(candidate, WORKER_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid worker bearer token.")


class WorkerEditRequest(BaseModel):
    modelId: str = "Qwen/Qwen-Image-2.1"
    imageBase64: str = Field(min_length=16)
    maskBase64: str | None = None
    mimeType: str = "image/png"
    instruction: str = Field(min_length=1, max_length=2000)
    preparedPrompt: str = Field(min_length=1, max_length=4000)
    category: str = "general_edit"
    outputFormat: str = "png"
    requiresTransparency: bool = False


@app.get("/health")
async def worker_health(_: None = Depends(verify_worker_token)):
    hw = detect_qwen_hardware()
    ready, message = validate_preconditions(hw, allow_zerogpu=bool(os.environ.get("SPACES_ZERO_GPU") == "1"))
    return {
        "ok": True,
        "ready": ready,
        "modelId": hw["modelId"],
        "message": message,
        "hardware": hw,
    }


@app.post("/edit")
async def worker_edit(req: WorkerEditRequest, _: None = Depends(verify_worker_token)):
    try:
        img_bytes = base64.b64decode(req.imageBase64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image payload.")

    mask_bytes: bytes | None = None
    if req.maskBase64:
        try:
            mask_bytes = base64.b64decode(req.maskBase64, validate=True)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 mask payload.")

    fmt = req.outputFormat.lower()
    if fmt not in ("png", "jpeg", "jpg", "webp"):
        fmt = "png"

    with tempfile.TemporaryDirectory(prefix="foros-qwen-") as tmp:
        tmp_dir = Path(tmp)
        in_path = tmp_dir / "input.png"
        in_path.write_bytes(img_bytes)
        mask_path = None
        if mask_bytes:
            mask_path = tmp_dir / "mask.png"
            mask_path.write_bytes(mask_bytes)
        out_ext = "jpg" if fmt in ("jpg", "jpeg") else fmt
        out_path = tmp_dir / f"output.{out_ext}"

        res = run_qwen_edit(
            image_path=in_path,
            prompt=req.preparedPrompt,
            output_path=out_path,
            output_format=fmt,
            mask_path=mask_path,
            zerogpu=bool(os.environ.get("SPACES_ZERO_GPU") == "1"),
        )
        out_b64 = base64.b64encode(out_path.read_bytes()).decode("ascii")
        return {
            "ok": True,
            "modelId": res["modelId"],
            "width": res["width"],
            "height": res["height"],
            "summary": res["summary"],
            "imageBase64": out_b64,
        }
