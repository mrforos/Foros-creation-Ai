---
title: Foros Creation AI
emoji: "\U0001F9E0"
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
app_file: app.py
pinned: false
---

# Foros Creation AI

Unified AI development platform preserving the **100 GB Foros Creation AI blueprint** (`40 GB` Model files, `35 GB` Training datasets, `5 GB` Tokenizer & config, `10 GB` Fine-tuning, `10 GB` Backups), ChatGPT-style multilingual chat, live web search grounding rules, Google Drive workspace (`Foros-Creation-AI/`), integrated AI + Manual Terminal, GitHub integration, and Hugging Face Docker Space deployment.

## Single-Repository Structure

- `src/` — React 19 + Vite + Tailwind frontend (AI Chat, AI Terminal, File Explorer, Projects, Package Manager, Google Drive, GitHub, Execution History, Backend Status, Settings, Overview, Datasets, Tests & Backups)
- `server.ts` & `server/` — Node.js / Express development & preview backend (runs in AI Studio on port `3000`)
- `backend/` — Self-initializing FastAPI unified production backend (`config.py`, `authentication.py`, `terminal_api.py`, `execution_manager.py`, `package_manager.py`, `google_drive.py`, `github_integration.py`, `health.py`, `security.py`, `main.py`)
- `sandbox/` — Dedicated isolated execution worker (`worker.py`, `runtime_manager.py`, `python_runtime.py`, `node_runtime.py`, `java_runtime.py`)
- `deployment/` — Multi-stage `Dockerfile` (port `7860`), `docker-compose.yml`, `nginx.conf`, and `start.sh`
- `.github/workflows/deploy-huggingface.yml` — Automated verification and deployment to Hugging Face Spaces

## Quick Start

```bash
npm install
npx tsx --test src/utils/forosLogic.test.ts src/utils/terminalLogic.test.ts
npm run build
```

See `README_DEPLOYMENT.md` for Hugging Face Spaces Secrets, Google OAuth setup, GitHub integration, and optional isolated sandbox worker deployment.
