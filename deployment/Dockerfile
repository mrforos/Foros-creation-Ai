# Multi-stage Dockerfile for Foros Creation AI (Unified Same-Origin App + FastAPI Backend)
# Builds React frontend with Node.js, then serves frontend + API from port 7860 (Hugging Face Spaces).

FROM node:22-alpine AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json* bun.lock* ./
RUN npm ci || npm install
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM python:3.11-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    HOST=0.0.0.0 \
    HF_HOME=/tmp/foros-hf-cache \
    QWEN_IMAGE_MODEL_ID=Qwen/Qwen-Image-2.1

RUN useradd -m -u 1000 appuser

COPY requirements.txt requirements-qwen-editor.txt QWEN_IMAGE_DEPLOYMENT.md ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend ./backend
COPY sandbox ./sandbox
COPY app.py ./
COPY deployment/start.sh ./deployment/start.sh
COPY --from=frontend-builder /app/dist ./dist

RUN chmod +x ./deployment/start.sh && chown -R appuser:appuser /app

USER appuser
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7860/api/health', timeout=3)" || exit 1

CMD ["./deployment/start.sh"]
