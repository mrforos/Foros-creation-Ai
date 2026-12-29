# Foros Creation AI — Isolated Execution Backend (FastAPI + Docker)

This service provides the **separate, Docker-isolated execution environment** for **Foros Creation AI**.
The main web server never installs user packages (`pip`, `npm`, `apt`, `maven`, `gradle`) on itself.

## Included Runtimes (`Dockerfile.sandbox`)
- Python 3.11 + `pip` + `venv`
- Node.js + `npm`
- OpenJDK 21 + Maven + Gradle
- GCC / G++ / Make
- Git & Bash

## Security Protections
- Non-root container user (`uid 1000:1000`)
- Read-only root filesystem with bounded `/tmp` & `/home/sandbox` tmpfs
- Host Docker socket is **never** mounted inside user containers
- Dropped Linux capabilities (`cap_drop: ["ALL"]`) and `no-new-privileges`
- Per-user CPU, RAM, PID, storage, and timeout limits
- Network disabled by default (`SANDBOX_ALLOW_NETWORK=false`)
- Command risk validator blocks privilege escalation and host escapes; destructive ops and installs require explicit confirmation
- Google OAuth Bearer token verified on every REST and WebSocket connection

## Deployment
```bash
cp .env.example .env
# Edit ALLOWED_ORIGINS and optionally EXECUTION_BACKEND_TOKEN
docker compose up --build -d
```

Then configure in your main **Foros Creation AI** app environment:
```env
EXECUTION_BACKEND_URL=https://your-execution-backend.example.com
EXECUTION_BACKEND_TOKEN=your-shared-secret
```

## Google Drive Persistence Model
- Source code, configurations, package specifications (`requirements.txt`, `package.json`, `pom.xml`, `build.gradle`), command history, execution logs, and backups persist in `Foros-Creation-AI/` inside each user's Google Drive.
- Executable runtime binaries always stay inside the isolated Docker container—never executed directly from Google Drive.

## Testing
```bash
curl http://localhost:8080/api/health
```
