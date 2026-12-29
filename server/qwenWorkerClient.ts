import fs from 'fs';
import {
  sanitizeWorkerUrl,
  validateEditedOutputBuffer,
  type QwenEditCategory,
  type QwenExternalWorkerInfo,
  type QwenOutputFormat,
} from '../src/utils/qwenPhotoEditorLogic.ts';

let cachedHealth: { at: number; key: string; value: QwenExternalWorkerInfo } | null = null;
const WORKER_HEALTH_TTL_MS = 20_000;

export function getExternalWorkerConfig(): { rawUrl: string; token: string } {
  return {
    rawUrl: (process.env.QWEN_WORKER_URL ?? '').trim(),
    token: (process.env.QWEN_WORKER_TOKEN ?? '').trim(),
  };
}

export async function probeExternalQwenWorker(
  forceRefresh = false,
  options: { allowLoopbackForTest?: boolean } = {},
): Promise<QwenExternalWorkerInfo> {
  const { rawUrl, token } = getExternalWorkerConfig();
  if (!rawUrl) {
    return {
      configured: false,
      healthy: false,
      urlLabel: null,
      message: null,
      remoteModelId: null,
    };
  }

  const checked = sanitizeWorkerUrl(rawUrl, options);
  if (!checked.ok) {
    return {
      configured: true,
      healthy: false,
      urlLabel: null,
      message: checked.error,
      remoteModelId: null,
    };
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedHealth &&
    cachedHealth.key === checked.url &&
    now - cachedHealth.at < WORKER_HEALTH_TTL_MS
  ) {
    return cachedHealth.value;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const resp = await fetch(`${checked.url}/health`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const value: QwenExternalWorkerInfo = {
        configured: true,
        healthy: false,
        urlLabel: checked.displayLabel,
        message: `Worker responded with HTTP ${resp.status}`,
        remoteModelId: null,
      };
      cachedHealth = { at: now, key: checked.url, value };
      return value;
    }

    const body = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      ready?: boolean;
      modelId?: string;
      message?: string;
    };
    const healthy = Boolean(body.ok !== false && body.ready !== false);
    const value: QwenExternalWorkerInfo = {
      configured: true,
      healthy,
      urlLabel: checked.displayLabel,
      message: body.message ?? (healthy ? 'Qwen/Qwen-Image-2.1 worker healthy' : 'Worker warming up'),
      remoteModelId: body.modelId ?? 'Qwen/Qwen-Image-2.1',
    };
    cachedHealth = { at: now, key: checked.url, value };
    return value;
  } catch (err) {
    const value: QwenExternalWorkerInfo = {
      configured: true,
      healthy: false,
      urlLabel: checked.displayLabel,
      message: err instanceof Error ? err.message : 'Unable to reach external Qwen worker',
      remoteModelId: null,
    };
    cachedHealth = { at: now, key: checked.url, value };
    return value;
  } finally {
    clearTimeout(timer);
  }
}

export interface RemoteWorkerEditInput {
  inputPath: string;
  maskPath?: string;
  outputPath: string;
  mimeType: string;
  instruction: string;
  preparedPrompt: string;
  category: QwenEditCategory;
  outputFormat: QwenOutputFormat;
  requiresTransparency: boolean;
  allowLoopbackForTest?: boolean;
}

export interface RemoteWorkerEditResult {
  ok: boolean;
  width?: number;
  height?: number;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  summary?: string;
  errorCode?: string;
  error?: string;
}

export async function executeRemoteQwenWorker(
  input: RemoteWorkerEditInput,
): Promise<RemoteWorkerEditResult> {
  const { rawUrl, token } = getExternalWorkerConfig();
  const checked = sanitizeWorkerUrl(rawUrl, {
    allowLoopbackForTest: input.allowLoopbackForTest,
  });
  if (!checked.ok) {
    return { ok: false, errorCode: 'INVALID_WORKER_URL', error: checked.error };
  }

  const imageBase64 = fs.readFileSync(input.inputPath).toString('base64');
  const maskBase64 =
    input.maskPath && fs.existsSync(input.maskPath)
      ? fs.readFileSync(input.maskPath).toString('base64')
      : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300_000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const resp = await fetch(`${checked.url}/edit`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        modelId: 'Qwen/Qwen-Image-2.1',
        imageBase64,
        maskBase64,
        mimeType: input.mimeType,
        instruction: input.instruction,
        preparedPrompt: input.preparedPrompt,
        category: input.category,
        outputFormat: input.outputFormat,
        requiresTransparency: input.requiresTransparency,
      }),
    });

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok) {
      const errJson = (await resp.json().catch(() => ({}))) as { error?: string; detail?: string };
      return {
        ok: false,
        errorCode: resp.status >= 500 ? 'WORKER_EXECUTION_ERROR' : 'WORKER_REJECTED',
        error: errJson.error || errJson.detail || `External Qwen worker failed (HTTP ${resp.status}).`,
      };
    }

    let outBytes: Buffer;
    let summary: string | undefined;

    if (contentType.startsWith('image/')) {
      outBytes = Buffer.from(await resp.arrayBuffer());
      summary = 'Edited image generated by self-hosted Qwen/Qwen-Image-2.1 worker.';
    } else {
      const payload = (await resp.json()) as {
        ok?: boolean;
        imageBase64?: string;
        summary?: string;
        error?: string;
      };
      if (!payload.ok || !payload.imageBase64) {
        return {
          ok: false,
          errorCode: 'WORKER_EMPTY_OUTPUT',
          error: payload.error || 'External Qwen worker did not return an edited image.',
        };
      }
      outBytes = Buffer.from(payload.imageBase64, 'base64');
      summary = payload.summary || 'Edited image generated by self-hosted Qwen/Qwen-Image-2.1 worker.';
    }

    const validated = validateEditedOutputBuffer(outBytes, input.outputFormat);
    if (!validated.valid || !validated.mimeType) {
      return {
        ok: false,
        errorCode: 'INVALID_MODEL_OUTPUT',
        error: validated.reason || 'External worker returned invalid image bytes.',
      };
    }

    fs.writeFileSync(input.outputPath, outBytes);
    return {
      ok: true,
      width: validated.width,
      height: validated.height,
      mimeType: validated.mimeType,
      summary,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'WORKER_TIMEOUT',
      error: err instanceof Error ? err.message : 'External Qwen worker request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
