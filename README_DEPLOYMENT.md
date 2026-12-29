# Foros Creation AI — Deployment & Operations Guide

This single GitHub repository deploys **Foros Creation AI** cleanly across three environments without modifying source code:

1. **AI Studio / Local Preview**: Node.js + Express + Vite (`server.ts`, port `3000`).
2. **Hugging Face Spaces (Docker SDK)**: Multi-stage `deployment/Dockerfile` serves the built React `dist/` bundle and FastAPI backend (`backend/main.py`) from the **same origin** on port `7860`.
3. **Full Multi-Language Isolated Sandbox**: `deployment/docker-compose.yml` adds `sandbox/worker.py` on an internal bridge network (never mounting the host Docker socket).

## Required & Optional Environment Variables

| Variable | Required | Where Configured | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI chat) | Server env / HF Space Secret | Server-side AI inference & tool calling |
| `PUBLIC_BASE_URL` | Optional | Auto-derived from `SPACE_HOST` or explicit | Public URL for OAuth & CORS |
| `EXECUTION_BACKEND_URL` | Optional | Server env / HF Space Secret | HTTPS URL of isolated `sandbox/worker.py` |
| `EXECUTION_BACKEND_TOKEN` | Optional | Auto-generated in memory if unset | Shared secret header (`X-Foros-Backend-Token`) |
| `GOOGLE_CLIENT_ID` | Optional | Server env / OAuth config | Google OAuth 2.0 Web Client ID |
| `GOOGLE_CLIENT_SECRET` | Optional | Server Secret (never in browser) | Google OAuth 2.0 server secret |
| `GITHUB_TOKEN` | Optional | Server Secret (never in browser) | GitHub REST API v3 repo creation & commits |
| `HF_TOKEN` | CI Deploy | GitHub Repository Secret | Hugging Face write token for Spaces deploy |
| `HF_USERNAME` | CI Deploy | GitHub Repository Secret | Hugging Face account/org username |
| `HF_SPACE_NAME` | CI Deploy | GitHub Repository Secret | Target Hugging Face Docker Space slug |

Never commit `.env`, API keys, OAuth tokens, or GitHub/Hugging Face secrets to Git.

## Automated Hugging Face Spaces Deployment (GitHub Actions)

1. Push this repository to GitHub with default branch `main`.
2. In **GitHub → Settings → Secrets and variables → Actions**, add:
   - `HF_TOKEN`
   - `HF_USERNAME`
   - `HF_SPACE_NAME`
3. Every push to `main` triggers `.github/workflows/deploy-huggingface.yml`:
   - Runs unit tests (`forosLogic.test.ts` + `terminalLogic.test.ts`)
   - Builds the production frontend (`npm run build`)
   - Syntax-checks Python modules (`app.py`, `backend/*.py`, `sandbox/*.py`)
   - Uploads the repository to your Hugging Face Docker Space (SDK `docker`, port `7860`).
4. In your Hugging Face Space **Settings → Variables and secrets**, add `GEMINI_API_KEY` (and optional `GITHUB_TOKEN`, `EXECUTION_BACKEND_URL`, `EXECUTION_BACKEND_TOKEN`).

## Google Drive Workspace Permissions

- OAuth scope is limited to `https://www.googleapis.com/auth/drive.file` (least privilege).
- Tokens are kept **only in memory** on the client and verified server-side via Google `tokeninfo`.
- Passwords are never requested or stored.

## Sandbox Isolation Policy

- The FastAPI backend (`backend/execution_manager.py`) **fails closed** when `EXECUTION_BACKEND_URL` is not configured, returning:
  `"Execution engine not configured. Secure sandbox deployment is required."`
- The main web server never installs `apt`, `pip`, `npm`, or system packages globally and never mounts `/var/run/docker.sock`.
- To run untrusted multi-language builds (OpenJDK, Maven, Gradle, isolated `pip` venvs), deploy `sandbox/worker.py` in a separate unprivileged container via `deployment/docker-compose.yml`.

## Free Open-Source Image Editing System

- **Zero paid image APIs:** No remove.bg, Replicate, fal.ai, Stability API, or paid Gemini image editing keys are required or integrated.
- **Active immediately on CPU (`LocalSharpProvider` — Apache-2.0 / LGPL):** Remove background (transparent PNG), change background (solid color or portrait blur), make image HD (`1×`/`2×`/`4×` Lanczos3), remove object (real freehand brush-mask boundary-diffusion inpainting), restore photo (white-balance + denoise + tonal stretch), improve image quality, crop/resize/rotate/flip, and PNG/JPEG/WebP conversion.
- **Optional Open-Source ML Models (auto-detected via hardware probe):**
  - Install `requirements-image-cpu.txt` for **withoutBG Open Weights / ONNX** (`>=4 GB RAM`).
  - Install `requirements-image-gpu.txt` on a CUDA GPU Space for **BiRefNet (MIT)**, **Real-ESRGAN (BSD 3-Clause)**, **LaMa (Apache-2.0)**, and **Qwen/Qwen-Image-Edit-2511 (Apache-2.0, requires >=12 GB VRAM)**.
  - **GFPGAN** is strictly opt-in (`ENABLE_GFPGAN_FACE_RESTORE=true`) due to non-commercial StyleGAN2 prior caveats.
  - Persistent Hugging Face storage (`/data/.cache/foros-models`) is auto-detected; large weights are **never** downloaded on CPU or insufficient hardware.
- See `MODEL_LICENSES.md` for full verified license and hardware details.
- **Security & Retention:** Uploads and PNG masks are verified by magic-byte signature, capped at 10 MB / 40 MP (4 MB mask), rate-limited (20/min/user), stored isolated per user, and automatically deleted after **30 minutes**. Private Drive saves go to `Foros-Creation-AI/Outputs/` via `drive.file`.

## Existing Legacy Reference Folder

`/execution-backend/` is preserved for backwards compatibility with earlier setup documentation (`SETUP_AND_SECURITY.md`). New deployments should use `/backend/`, `/sandbox/`, and `/deployment/`.

