#!/usr/bin/env bash
set -euo pipefail

echo "=== Foros Creation AI — Qwen/Qwen-Image-2.1 Hardware & Environment Setup ==="
HW_JSON="$(python3 backend/qwen_editor.py hardware)"
echo "Detected Hardware: ${HW_JSON}"

CUDA_OK="$(python3 -c 'import json,sys; d=json.loads(sys.argv[1]); print("1" if d.get("cudaAvailable") and (d.get("vramTotalMb") or 0) >= 12288 else "0")' "${HW_JSON}")"
ZEROGPU_OK="$(python3 -c 'import json,sys; d=json.loads(sys.argv[1]); print("1" if d.get("zeroGpuDetected") else "0")' "${HW_JSON}")"

if [ "${CUDA_OK}" != "1" ] && [ "${ZEROGPU_OK}" != "1" ]; then
  echo "No compatible >=12 GB CUDA GPU or ZeroGPU runtime detected on this machine."
  echo "Refusing to download ~33 GB weights or install heavy GPU packages onto CPU-only storage."
  echo "To run Qwen/Qwen-Image-2.1 from this Space, deploy backend/qwen_worker_server.py on a GPU node and set QWEN_WORKER_URL."
  exit 0
fi

echo "Installing Qwen/Qwen-Image-2.1 GPU dependencies (requirements-qwen-editor.txt)..."
python3 -m pip install --no-cache-dir -r requirements-qwen-editor.txt
python3 scripts/download_qwen_model.py
