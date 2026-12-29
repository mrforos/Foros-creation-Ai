import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { QwenHardwareInfo } from '../src/utils/qwenPhotoEditorLogic.ts';

let cachedHw: { at: number; value: QwenHardwareInfo } | null = null;
const HW_CACHE_TTL_MS = 30_000;

export function detectPersistentModelCacheDir(): string {
  const envCache = (process.env.MODEL_CACHE_DIR || process.env.HF_HOME || '').trim();
  if (envCache) return path.resolve(envCache);

  if (fs.existsSync('/data') && fs.statSync('/data').isDirectory()) {
    try {
      fs.accessSync('/data', fs.constants.W_OK);
      return '/data/.cache/foros-models';
    } catch {
      // Not writable
    }
  }
  return path.join(os.homedir(), '.cache', 'foros-models');
}

function detectDiskFreeGb(targetPath: string): number | null {
  try {
    const checkDir = fs.existsSync(targetPath) ? targetPath : '/';
    const stat = fs.statfsSync(checkDir);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    return Number((freeBytes / (1024 * 1024 * 1024)).toFixed(1));
  } catch {
    return null;
  }
}

function detectRamAvailableMb(): number {
  try {
    if (process.platform === 'linux' && fs.existsSync('/proc/meminfo')) {
      const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
      const match = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB$/m);
      if (match) return Math.round(Number(match[1]) / 1024);
    }
  } catch {
    // fallback
  }
  return Math.round(os.freemem() / (1024 * 1024));
}

function detectNvidiaGpu(): { gpuName: string | null; vramTotalMb: number | null; cudaAvailable: boolean } {
  try {
    const output = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 2500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    if (!output) return { gpuName: null, vramTotalMb: null, cudaAvailable: false };
    const firstLine = output.split('\n')[0];
    const [namePart, memPart] = firstLine.split(',').map((s) => s.trim());
    const vramMb = Number(memPart);
    return {
      gpuName: namePart || 'NVIDIA GPU',
      vramTotalMb: Number.isFinite(vramMb) && vramMb > 0 ? Math.round(vramMb) : null,
      cudaAvailable: true,
    };
  } catch {
    return { gpuName: null, vramTotalMb: null, cudaAvailable: false };
  }
}

function probePythonPackages(): { pythonAvailable: boolean; packages: Record<string, boolean> } {
  const pkgNames = ['torch', 'diffusers', 'transformers', 'accelerate', 'PIL', 'spaces', 'huggingface_hub'];
  const script = `import json, importlib.util
pkgs = ${JSON.stringify(pkgNames)}
print(json.dumps({p: importlib.util.find_spec(p) is not None for p in pkgs}))`;

  try {
    const raw = execFileSync('python3', ['-c', script], {
      timeout: 3500,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return { pythonAvailable: true, packages: JSON.parse(raw) as Record<string, boolean> };
  } catch {
    const empty: Record<string, boolean> = {};
    for (const p of pkgNames) empty[p] = false;
    return { pythonAvailable: false, packages: empty };
  }
}

function checkWeightsCachedLocally(cacheDir: string): boolean {
  try {
    const candidates = [
      path.join(cacheDir, 'hub', 'models--Qwen--Qwen-Image-2.1'),
      path.join(cacheDir, 'models--Qwen--Qwen-Image-2.1'),
    ];
    return candidates.some((dir) => fs.existsSync(dir));
  } catch {
    return false;
  }
}

export function detectQwenHardware(forceRefresh = false): QwenHardwareInfo {
  const now = Date.now();
  if (!forceRefresh && cachedHw && now - cachedHw.at < HW_CACHE_TTL_MS) {
    return cachedHw.value;
  }

  const cpus = os.cpus();
  const ramTotalMb = Math.round(os.totalmem() / (1024 * 1024));
  const ramAvailableMb = detectRamAvailableMb();
  const modelCacheDir = detectPersistentModelCacheDir();
  const diskFreeGb = detectDiskFreeGb(modelCacheDir);
  const gpu = detectNvidiaGpu();
  const py = probePythonPackages();
  const isHuggingFaceSpace = Boolean(
    (process.env.SPACE_ID ?? '').trim() ||
      (process.env.SPACE_HOST ?? '').trim() ||
      process.env.HF_SPACE === '1',
  );
  const zeroGpuDetected = Boolean(
    process.env.SPACES_ZERO_GPU === '1' || process.env.ZERO_GPU === '1' || py.packages.spaces,
  );

  const info: QwenHardwareInfo = {
    cpuCores: cpus.length || 1,
    cpuArch: os.arch(),
    ramTotalMb,
    ramAvailableMb,
    diskFreeGb,
    gpuName: gpu.gpuName,
    vramTotalMb: gpu.vramTotalMb,
    cudaAvailable: gpu.cudaAvailable,
    isHuggingFaceSpace,
    zeroGpuDetected,
    pythonAvailable: py.pythonAvailable,
    modelCacheDir,
    weightsCachedLocally: checkWeightsCachedLocally(modelCacheDir),
    installedPackages: py.packages,
  };

  cachedHw = { at: now, value: info };
  return info;
}
