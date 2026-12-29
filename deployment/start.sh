#!/usr/bin/env sh
set -eu

PORT="${PORT:-7860}"
HOST="${HOST:-0.0.0.0}"

echo "Starting Foros Creation AI unified server on ${HOST}:${PORT}"

if [ -n "${SPACE_HOST:-}" ]; then
  echo "Detected Hugging Face Space host: ${SPACE_HOST}"
elif [ -n "${PUBLIC_BASE_URL:-}" ]; then
  echo "Configured PUBLIC_BASE_URL is set."
else
  echo "No explicit PUBLIC_BASE_URL detected; running in same-origin relative mode."
fi

exec uvicorn backend.main:app --host "${HOST}" --port "${PORT}" --proxy-headers --forwarded-allow-ips="*"
