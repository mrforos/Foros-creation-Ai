# Foros Creation AI — Integrated Terminal & Google Drive Setup

## 1. Architecture Overview
1. **Main Web App (React + Express + `@google/genai`)**
   - Preserves all existing **Foros Creation AI** features (`Overview`, `AI Chat`, `Datasets`, `Settings`, `Tests & Backups`).
   - Adds `Terminal`, `File Explorer`, `Projects`, `Packages`, `Google Drive`, and `Execution History`.
   - Uses **Firebase Authentication + Google OAuth 2.0** (`https://www.googleapis.com/auth/drive.file`, least privilege) with in-memory token caching only.
   - Runs a real **WebSocket terminal** (`/ws/terminal`) and isolated per-user sandbox (`/tmp/foros-creation-ai-sandboxes/<hashed-user>`) for preview execution (`python3`, `node`, `gcc`, `g++`, `git`, bash utilities) with **zero `shell: true`**, secret-stripped env, strict path confinement, output caps, timeouts, and process termination (`Stop`).
   - Hosts **16 structured AI tool-calling declarations** via `POST /api/ai-terminal`.

2. **Separate Docker + FastAPI Execution Backend (`/execution-backend/`)**
   - Required for full per-user container isolation, `pip`/`npm`/`apt`, **Java/OpenJDK**, **Maven**, and **Gradle**.
   - Never installs user packages on the main server.

## 2. Environment Variables
See `.env.example` (main app) and `execution-backend/.env.example`:
- `GEMINI_API_KEY`: Server-side AI key (never exposed to browser).
- `APP_URL`: Deployed app URL.
- `EXECUTION_BACKEND_URL`: Optional URL of deployed FastAPI + Docker execution backend.
- `EXECUTION_BACKEND_TOKEN`: Optional shared secret between main server and execution backend.

## 3. Google Drive Workspace Structure
Created automatically when the user initializes **Google Drive**:
```text
Foros-Creation-AI/
  Workspace/
    Projects/
    Source-Code/
    Applications/
  Packages/
    Python/
    NodeJS/
    Java/
  Terminal/
    Command-History/
    Execution-Logs/
  Outputs/
  Backups/
  Configuration/
```

## 4. Security Safeguards
- OAuth tokens stay strictly in browser memory and are verified server-side via Google `tokeninfo` (SHA-256 hashed TTL cache).
- Child processes run with stripped environment (`GEMINI_API_KEY` never leaked to user code) and `shell: false`.
- Destructive commands (`rm`, `mv`, `git reset`, `delete_file`), package installs, and Drive deletes require explicit confirmation modals.
- Host administration (`sudo`, `docker`, `apt` on main server, `/etc/shadow`, `docker.sock`, shell chaining `&&`/`;`/`|`) is strictly blocked.
