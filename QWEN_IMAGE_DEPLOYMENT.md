# Foros Creation AI — Unified Self-Hosted Qwen/Qwen-Image-2.1 Photo Editor Guide

## Architecture Summary
Foros Creation AI uses **one unified, self-hosted, open-weight photo editing engine** built on **Qwen/Qwen-Image-2.1**:
- **Official Repository**: `https://github.com/QwenLM/Qwen-Image-2.1`
- **Hugging Face Weights**: `https://huggingface.co/Qwen/Qwen-Image-2.1`
- **License Terms**: **Qwen Research License Agreement** — provided for research, evaluation, and **non-commercial use by default**. Commercial SaaS redistribution or paid commercial hosting requires separate licensing from Alibaba Cloud.
- **No Paid External Image APIs**: Zero mandatory paid image API keys (Replicate, fal, Stability, etc. are not required). External commercial providers are disabled by default.
- **No Artificial Daily Credit Limits**: Jobs are scheduled through a persistent multi-user queue (`EDIT_MAX_CONCURRENCY`) rather than daily token/credit counters.

---

## Hardware & Storage Requirements
- **Model Weight Size**: ~32–33 GB uncompressed `bfloat16` weights (`MODEL_CACHE_DIR` or persistent `/data/.cache/foros-models` on Hugging Face Spaces).
- **Recommended Local GPU**: NVIDIA CUDA GPU with **>=16 GB VRAM** (native `bfloat16` pipeline).
- **Minimum Local GPU**: NVIDIA CUDA GPU with **>=12 GB VRAM** (uses `enable_model_cpu_offload()` and requires >=16 GB system RAM).
- **Minimum Free Disk**: >=36 GB free disk space before caching weights.

> **CPU-Only / Free Space Behavior**: Loading a 7B visual diffusion + Qwen3-VL pipeline (~33 GB) on CPU-only or 4 GB RAM containers would crash or time out. Foros Creation AI detects hardware automatically and **blocks impossible local CPU model loads** while keeping the web app and editor UI functional and allowing you to connect a self-hosted remote GPU worker.

---

## Option A: Running Locally on a GPU Machine / Hugging Face GPU Space
1. Provision an NVIDIA GPU instance (e.g., L4 / A10G / A100, >=16 GB VRAM) with >=40 GB persistent disk mounted at `/data`.
2. Run setup:
   ```bash
   bash scripts/install_qwen_editor.sh
   ```
3. Verify diagnostics:
   ```bash
   python3 scripts/test_qwen_editor.py
   ```
4. Set optional concurrency & cache variables in `.env`:
   ```env
   MODEL_CACHE_DIR=/data/.cache/foros-models
   EDIT_MAX_CONCURRENCY=1
   EDIT_TEMP_RETENTION_MINUTES=45
   ```

## Option B: Hugging Face ZeroGPU Space
- Enable ZeroGPU hardware on your Hugging Face Space and set `SPACES_ZERO_GPU=1`.
- Ensure `spaces>=0.30.0` is installed alongside `requirements-qwen-editor.txt`.
- **Honest Quota Note**: ZeroGPU allocates burst GPU executions subject to your Hugging Face Space/PRO runtime quotas rather than unlimited local GPU hardware.

## Option C: CPU Main App + External Self-Hosted GPU Worker (`QWEN_WORKER_URL`)
When hosting Foros Creation AI on a CPU-only Hugging Face Space or cloud preview container:
1. Run `backend/qwen_worker_server.py` on your own GPU machine:
   ```bash
   QWEN_WORKER_TOKEN="your-private-worker-secret" uvicorn backend.qwen_worker_server:app --host 0.0.0.0 --port 8000
   ```
2. On the main Foros Creation AI server (server-side Secrets only — never in frontend JS):
   ```env
   QWEN_WORKER_URL=https://your-gpu-worker.example.com
   QWEN_WORKER_TOKEN=your-private-worker-secret
   ```
3. Foros Creation AI automatically health-checks `/health` on your worker and routes all queued photo editing jobs there securely.
