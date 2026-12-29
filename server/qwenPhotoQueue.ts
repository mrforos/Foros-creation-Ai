import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  analyzePhotoEditInstruction,
  canRetryPhotoJob,
  detectImageMimeFromBytes,
  evaluateQwen21Readiness,
  MAX_MASK_UPLOAD_BYTES,
  MAX_PHOTO_UPLOAD_BYTES,
  QWEN_IMAGE_21_SPEC,
  readImageDimensionsFromBytes,
  sanitizeEditedFilename,
  selectNextQueuedJobIndex,
  validateEditedOutputBuffer,
  type QwenEditCategory,
  type QwenExecutionMode,
  type QwenExternalWorkerInfo,
  type QwenHardwareInfo,
  type QwenJobStatus,
  type QwenOutputFormat,
  type QwenReadinessEvaluation,
} from '../src/utils/qwenPhotoEditorLogic.ts';
import { detectQwenHardware } from './qwenHardware.ts';
import { executeRemoteQwenWorker, probeExternalQwenWorker } from './qwenWorkerClient.ts';

export interface StoredPhotoEditJob {
  id: string;
  userKey: string;
  status: QwenJobStatus;
  stageMessage: string;
  modelId: 'Qwen/Qwen-Image-2.1';
  executionMode: QwenExecutionMode | null;
  category: QwenEditCategory;
  summaryLabel: string;
  instruction: string;
  preparedPrompt: string;
  originalName: string;
  originalMime: 'image/png' | 'image/jpeg' | 'image/webp';
  originalWidth?: number;
  originalHeight?: number;
  originalRelPath: string;
  maskRelPath?: string;
  hasMask: boolean;
  outputFormat: QwenOutputFormat;
  outputFilename?: string;
  outputMime?: 'image/png' | 'image/jpeg' | 'image/webp';
  outputWidth?: number;
  outputHeight?: number;
  outputSizeBytes?: number;
  outputRelPath?: string;
  summary?: string;
  errorCode?: string | null;
  error?: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface PublicPhotoEditJob {
  id: string;
  status: QwenJobStatus;
  stageMessage: string;
  queuePosition: number | null;
  modelId: 'Qwen/Qwen-Image-2.1';
  executionMode: QwenExecutionMode | null;
  category: QwenEditCategory;
  summaryLabel: string;
  instruction: string;
  preparedPrompt: string;
  originalName: string;
  originalMime: 'image/png' | 'image/jpeg' | 'image/webp';
  originalWidth?: number;
  originalHeight?: number;
  originalUrl: string;
  hasMask: boolean;
  outputFormat: QwenOutputFormat;
  outputFilename?: string;
  outputMime?: 'image/png' | 'image/jpeg' | 'image/webp';
  outputWidth?: number;
  outputHeight?: number;
  outputSizeBytes?: number;
  downloadUrl?: string;
  previewUrl?: string;
  summary?: string;
  errorCode?: string | null;
  error?: string | null;
  retryable: boolean;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface QwenBackendExecutionContext {
  job: StoredPhotoEditJob;
  inputAbsPath: string;
  maskAbsPath?: string;
  outputAbsPath: string;
  hardware: QwenHardwareInfo;
  worker: QwenExternalWorkerInfo;
  readiness: QwenReadinessEvaluation;
}

export type QwenJobExecutor = (ctx: QwenBackendExecutionContext) => Promise<{
  ok: boolean;
  executionMode: QwenExecutionMode;
  width?: number;
  height?: number;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  summary?: string;
  errorCode?: string;
  error?: string;
}>;

function resolveDefaultStorageRoot(): string {
  const custom = (process.env.PHOTO_EDITOR_STORAGE_DIR ?? '').trim();
  if (custom) return path.resolve(custom);
  if (fs.existsSync('/data') && fs.statSync('/data').isDirectory()) {
    try {
      fs.accessSync('/data', fs.constants.W_OK);
      return '/data/foros-photo-editor';
    } catch {
      // fall through
    }
  }
  return '/tmp/foros-photo-editor';
}

async function runLocalPythonQwen(
  ctx: QwenBackendExecutionContext,
): Promise<{
  ok: boolean;
  executionMode: QwenExecutionMode;
  width?: number;
  height?: number;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  summary?: string;
  errorCode?: string;
  error?: string;
}> {
  const scriptPath = path.resolve(process.cwd(), 'backend', 'qwen_editor.py');
  if (!fs.existsSync(scriptPath)) {
    return {
      ok: false,
      executionMode: 'hardware-limited',
      errorCode: 'MISSING_ENGINE_SCRIPT',
      error: 'Local backend/qwen_editor.py runner was not found.',
    };
  }

  const args = [
    scriptPath,
    'edit',
    '--image',
    ctx.inputAbsPath,
    '--prompt',
    ctx.job.preparedPrompt,
    '--output',
    ctx.outputAbsPath,
    '--format',
    ctx.job.outputFormat,
    '--cache-dir',
    ctx.hardware.modelCacheDir,
  ];
  if (ctx.maskAbsPath) {
    args.push('--mask', ctx.maskAbsPath);
  }
  if (ctx.readiness.mode === 'huggingface-zerogpu') {
    args.push('--zerogpu');
  }

  return new Promise((resolve) => {
    execFile(
      'python3',
      args,
      {
        timeout: 360_000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env,
          HF_HOME: ctx.hardware.modelCacheDir,
          MODEL_CACHE_DIR: ctx.hardware.modelCacheDir,
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            executionMode: ctx.readiness.mode,
            errorCode: 'LOCAL_INFERENCE_FAILED',
            error: (stderr || stdout || err.message).trim().slice(0, 400),
          });
          return;
        }
        if (!fs.existsSync(ctx.outputAbsPath)) {
          resolve({
            ok: false,
            executionMode: ctx.readiness.mode,
            errorCode: 'EMPTY_OUTPUT',
            error: 'Qwen/Qwen-Image-2.1 finished without writing an output image.',
          });
          return;
        }
        const outBuf = fs.readFileSync(ctx.outputAbsPath);
        const checked = validateEditedOutputBuffer(outBuf, ctx.job.outputFormat);
        if (!checked.valid || !checked.mimeType) {
          resolve({
            ok: false,
            executionMode: ctx.readiness.mode,
            errorCode: 'INVALID_OUTPUT',
            error: checked.reason || 'Generated file failed image header validation.',
          });
          return;
        }
        let pyMeta: { summary?: string } = {};
        try {
          pyMeta = JSON.parse(stdout.trim()) as { summary?: string };
        } catch {
          // ignore non-json stdout
        }
        resolve({
          ok: true,
          executionMode: ctx.readiness.mode,
          width: checked.width,
          height: checked.height,
          mimeType: checked.mimeType,
          summary: pyMeta.summary || 'Edited image generated locally with Qwen/Qwen-Image-2.1.',
        });
      },
    );
  });
}

export class QwenPhotoQueueManager {
  private readonly storageRoot: string;
  private readonly dbPath: string;
  private readonly maxConcurrency: number;
  private readonly retentionMinutes: number;
  private readonly allowLoopbackWorkerForTest: boolean;
  private readonly customExecutor?: QwenJobExecutor;

  private jobs: StoredPhotoEditJob[] = [];
  private activeCount = 0;
  private lastServedUserKey: string | null = null;
  private pumpScheduled = false;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(options?: {
    storageRoot?: string;
    maxConcurrency?: number;
    retentionMinutes?: number;
    allowLoopbackWorkerForTest?: boolean;
    executor?: QwenJobExecutor;
    disableBackgroundCleanup?: boolean;
  }) {
    this.storageRoot = options?.storageRoot ? path.resolve(options.storageRoot) : resolveDefaultStorageRoot();
    fs.mkdirSync(this.storageRoot, { recursive: true });
    this.dbPath = path.join(this.storageRoot, 'foros-photo-jobs.json');

    const envConc = Number(process.env.EDIT_MAX_CONCURRENCY || 1);
    this.maxConcurrency = options?.maxConcurrency ?? Math.max(1, Math.min(4, Number.isFinite(envConc) ? envConc : 1));

    const envRet = Number(process.env.EDIT_TEMP_RETENTION_MINUTES || 45);
    this.retentionMinutes =
      options?.retentionMinutes ?? Math.max(30, Number.isFinite(envRet) ? envRet : 45);

    this.allowLoopbackWorkerForTest = Boolean(options?.allowLoopbackWorkerForTest);
    this.customExecutor = options?.executor;

    this.loadFromDisk();
    if (!options?.disableBackgroundCleanup) {
      this.cleanupInterval = setInterval(() => this.cleanupExpiredScratchFiles(), 10 * 60_000);
      this.cleanupInterval.unref?.();
    }
  }

  public dispose(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.dbPath)) {
        this.jobs = [];
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf8')) as StoredPhotoEditJob[];
      if (!Array.isArray(parsed)) {
        this.jobs = [];
        return;
      }
      // Recover interrupted processing jobs back into queued state cleanly on server restart
      this.jobs = parsed.map((job) =>
        job.status === 'processing'
          ? {
              ...job,
              status: 'queued',
              stageMessage: 'Re-queued after server restart',
              updatedAt: new Date().toISOString(),
            }
          : job,
      );
      this.persistToDisk();
      if (this.jobs.some((j) => j.status === 'queued')) {
        this.schedulePump();
      }
    } catch {
      this.jobs = [];
    }
  }

  private persistToDisk(): void {
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.jobs, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  private getUserDirs(userKey: string): { originals: string; outputs: string; masks: string; scratch: string } {
    const safeKey = userKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user';
    const base = path.join(this.storageRoot, 'users', safeKey);
    const dirs = {
      originals: path.join(base, 'originals'),
      outputs: path.join(base, 'outputs'),
      masks: path.join(base, 'masks'),
      scratch: path.join(base, 'scratch'),
    };
    for (const d of Object.values(dirs)) {
      fs.mkdirSync(d, { recursive: true });
    }
    return dirs;
  }

  private cleanupExpiredScratchFiles(): void {
    const cutoff = Date.now() - this.retentionMinutes * 60_000;
    const usersDir = path.join(this.storageRoot, 'users');
    if (!fs.existsSync(usersDir)) return;
    try {
      for (const userFolder of fs.readdirSync(usersDir)) {
        const scratchDir = path.join(usersDir, userFolder, 'scratch');
        if (!fs.existsSync(scratchDir)) continue;
        for (const f of fs.readdirSync(scratchDir)) {
          const full = path.join(scratchDir, f);
          const st = fs.statSync(full);
          if (st.mtimeMs < cutoff) {
            fs.rmSync(full, { force: true });
          }
        }
      }
    } catch {
      // Best-effort scratch cleanup
    }
  }

  public async getHealthStatus(forceRefresh = false) {
    const hardware = detectQwenHardware(forceRefresh);
    const worker = await probeExternalQwenWorker(forceRefresh, {
      allowLoopbackForTest: this.allowLoopbackWorkerForTest,
    });
    const readiness = evaluateQwen21Readiness(hardware, worker);
    return {
      ok: true,
      spec: QWEN_IMAGE_21_SPEC,
      hardware,
      externalWorker: worker,
      readiness,
      queue: {
        activeJobs: this.activeCount,
        queuedJobs: this.jobs.filter((j) => j.status === 'queued').length,
        completedJobs: this.jobs.filter((j) => j.status === 'completed').length,
        failedJobs: this.jobs.filter((j) => j.status === 'failed').length,
        maxConcurrency: this.maxConcurrency,
        tempRetentionMinutes: this.retentionMinutes,
        dailyCreditLimit: null,
        artificialUsageCap: false,
      },
      paidApisRequired: false,
      externalPaidProvidersDisabledByDefault: true,
    };
  }

  public enqueueEditJob(params: {
    userKey: string;
    imageBase64: string;
    maskBase64?: string;
    originalName: string;
    instruction: string;
    outputFormat?: QwenOutputFormat;
  }): { ok: true; job: PublicPhotoEditJob } | { ok: false; status: number; errorCode: string; error: string } {
    const instruction = (params.instruction || '').trim();
    if (!instruction) {
      return {
        ok: false,
        status: 400,
        errorCode: 'MISSING_INSTRUCTION',
        error: 'Provide a natural-language photo editing instruction.',
      };
    }

    const cleanImgB64 = params.imageBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
    const imgBuf = Buffer.from(cleanImgB64, 'base64');
    if (imgBuf.length === 0 || imgBuf.length > MAX_PHOTO_UPLOAD_BYTES) {
      return {
        ok: false,
        status: 400,
        errorCode: 'INVALID_IMAGE_INPUT',
        error: `Image must be between 1 byte and ${Math.round(MAX_PHOTO_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      };
    }

    const detectedMime = detectImageMimeFromBytes(imgBuf);
    if (!detectedMime) {
      return {
        ok: false,
        status: 400,
        errorCode: 'INVALID_IMAGE_INPUT',
        error: 'Only valid PNG, JPEG, or WebP image files are accepted.',
      };
    }
    const dims = readImageDimensionsFromBytes(imgBuf);

    let maskBuf: Buffer | null = null;
    if (typeof params.maskBase64 === 'string' && params.maskBase64.trim()) {
      const cleanMask = params.maskBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
      const candidateMask = Buffer.from(cleanMask, 'base64');
      if (candidateMask.length > MAX_MASK_UPLOAD_BYTES) {
        return {
          ok: false,
          status: 400,
          errorCode: 'MASK_TOO_LARGE',
          error: 'Selection mask exceeds 4 MB limit.',
        };
      }
      if (detectImageMimeFromBytes(candidateMask) !== 'image/png') {
        return {
          ok: false,
          status: 400,
          errorCode: 'INVALID_MASK_INPUT',
          error: 'Selection mask must be a valid PNG file.',
        };
      }
      maskBuf = candidateMask;
    }

    const analysis = analyzePhotoEditInstruction(
      instruction,
      true,
      Boolean(maskBuf),
      params.outputFormat,
    );
    const category: QwenEditCategory = analysis.category ?? 'general_edit';
    const outputFormat: QwenOutputFormat =
      params.outputFormat ?? (analysis.requiresTransparency ? 'png' : analysis.outputFormat);

    const jobId = crypto.randomBytes(12).toString('hex');
    const safeUserDirs = this.getUserDirs(params.userKey);
    const safeKey = params.userKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user';
    const origExt = detectedMime === 'image/jpeg' ? 'jpg' : detectedMime === 'image/webp' ? 'webp' : 'png';

    // Persist an immutable copy of the user's original image so "Undo to Original" never alters it
    const origRel = path.join('users', safeKey, 'originals', `${jobId}.${origExt}`);
    fs.writeFileSync(path.join(this.storageRoot, origRel), imgBuf);

    let maskRel: string | undefined;
    if (maskBuf) {
      maskRel = path.join('users', safeKey, 'masks', `${jobId}.png`);
      fs.writeFileSync(path.join(this.storageRoot, maskRel), maskBuf);
    }

    const now = new Date().toISOString();
    const job: StoredPhotoEditJob = {
      id: jobId,
      userKey: params.userKey,
      status: 'queued',
      stageMessage: 'Queued for Qwen/Qwen-Image-2.1 processing',
      modelId: 'Qwen/Qwen-Image-2.1',
      executionMode: null,
      category,
      summaryLabel: analysis.summaryLabel,
      instruction,
      preparedPrompt: analysis.preparedPrompt,
      originalName: (params.originalName || `photo.${origExt}`).slice(0, 120),
      originalMime: detectedMime,
      originalWidth: dims?.width,
      originalHeight: dims?.height,
      originalRelPath: origRel,
      maskRelPath: maskRel,
      hasMask: Boolean(maskBuf),
      outputFormat,
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    // Explicitly avoid calling unused getter warning while guaranteeing dir exists
    void safeUserDirs;

    this.jobs.unshift(job);
    if (this.jobs.length > 400) {
      this.jobs = this.jobs.slice(0, 400);
    }
    this.persistToDisk();
    this.schedulePump();

    return { ok: true, job: this.toPublicJob(job) };
  }

  public retryJob(
    userKey: string,
    jobId: string,
  ): { ok: true; job: PublicPhotoEditJob } | { ok: false; status: number; error: string } {
    const job = this.jobs.find((j) => j.id === jobId && j.userKey === userKey);
    if (!job) {
      return { ok: false, status: 404, error: 'Photo edit job not found.' };
    }
    if (!canRetryPhotoJob(job)) {
      return {
        ok: false,
        status: 400,
        error: `Job in "${job.status}" state cannot be retried.`,
      };
    }

    job.status = 'queued';
    job.stageMessage = 'Re-queued for Qwen/Qwen-Image-2.1 retry';
    job.error = null;
    job.errorCode = null;
    job.retryCount += 1;
    job.updatedAt = new Date().toISOString();
    this.persistToDisk();
    this.schedulePump();

    return { ok: true, job: this.toPublicJob(job) };
  }

  public listJobsForUser(userKey: string): PublicPhotoEditJob[] {
    return this.jobs.filter((j) => j.userKey === userKey).map((j) => this.toPublicJob(j));
  }

  public getJobForUser(userKey: string, jobId: string): PublicPhotoEditJob | null {
    const job = this.jobs.find((j) => j.id === jobId && j.userKey === userKey);
    return job ? this.toPublicJob(job) : null;
  }

  public getJobFileForUser(
    userKey: string,
    jobId: string,
    kind: 'original' | 'edited',
  ): { absPath: string; filename: string; mimeType: string } | null {
    const job = this.jobs.find((j) => j.id === jobId && j.userKey === userKey);
    if (!job) return null;

    const rel = kind === 'original' ? job.originalRelPath : job.outputRelPath;
    if (!rel) return null;

    const absPath = path.resolve(this.storageRoot, rel);
    if (!absPath.startsWith(path.resolve(this.storageRoot)) || !fs.existsSync(absPath)) {
      return null;
    }

    if (kind === 'original') {
      return {
        absPath,
        filename: job.originalName,
        mimeType: job.originalMime,
      };
    }

    return {
      absPath,
      filename: job.outputFilename || sanitizeEditedFilename(job.originalName, job.category, job.outputFormat),
      mimeType: job.outputMime || 'image/png',
    };
  }

  public deleteJobForUser(userKey: string, jobId: string): boolean {
    const idx = this.jobs.findIndex((j) => j.id === jobId && j.userKey === userKey);
    if (idx < 0) return false;
    const [removed] = this.jobs.splice(idx, 1);
    for (const rel of [removed.originalRelPath, removed.maskRelPath, removed.outputRelPath]) {
      if (!rel) continue;
      const abs = path.resolve(this.storageRoot, rel);
      if (abs.startsWith(path.resolve(this.storageRoot)) && fs.existsSync(abs)) {
        fs.rmSync(abs, { force: true });
      }
    }
    this.persistToDisk();
    return true;
  }

  public async waitForIdle(timeoutMs = 15_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (
      (this.activeCount > 0 || this.jobs.some((j) => j.status === 'queued' || j.status === 'processing')) &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  private schedulePump(): void {
    if (this.pumpScheduled) return;
    this.pumpScheduled = true;
    queueMicrotask(() => {
      this.pumpScheduled = false;
      void this.pumpQueue();
    });
  }

  private async pumpQueue(): Promise<void> {
    while (this.activeCount < this.maxConcurrency) {
      const nextIdx = selectNextQueuedJobIndex(this.jobs, this.lastServedUserKey);
      if (nextIdx < 0) break;
      const job = this.jobs[nextIdx];
      this.lastServedUserKey = job.userKey;
      this.activeCount += 1;
      job.status = 'processing';
      job.stageMessage = 'Checking hardware & executing Qwen/Qwen-Image-2.1…';
      job.updatedAt = new Date().toISOString();
      this.persistToDisk();

      void this.runSingleJob(job).finally(() => {
        this.activeCount -= 1;
        this.schedulePump();
      });
    }
  }

  private async runSingleJob(job: StoredPhotoEditJob): Promise<void> {
    const safeKey = job.userKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user';
    const outExt = job.outputFormat === 'jpeg' ? 'jpg' : job.outputFormat;
    const outputFilename = sanitizeEditedFilename(job.originalName, job.category, job.outputFormat);
    const outRel = path.join('users', safeKey, 'outputs', `${job.id}.${outExt}`);
    const outAbs = path.join(this.storageRoot, outRel);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });

    const inputAbs = path.join(this.storageRoot, job.originalRelPath);
    const maskAbs = job.maskRelPath ? path.join(this.storageRoot, job.maskRelPath) : undefined;

    const hardware = detectQwenHardware(false);
    const worker = await probeExternalQwenWorker(false, {
      allowLoopbackForTest: this.allowLoopbackWorkerForTest,
    });
    const readiness = evaluateQwen21Readiness(hardware, worker);

    const ctx: QwenBackendExecutionContext = {
      job,
      inputAbsPath: inputAbs,
      maskAbsPath: maskAbs,
      outputAbsPath: outAbs,
      hardware,
      worker,
      readiness,
    };

    try {
      let result:
        | {
            ok: boolean;
            executionMode: QwenExecutionMode;
            width?: number;
            height?: number;
            mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
            summary?: string;
            errorCode?: string;
            error?: string;
          }
        | undefined;

      if (this.customExecutor) {
        result = await this.customExecutor(ctx);
      } else if (!readiness.canExecute) {
        result = {
          ok: false,
          executionMode: 'hardware-limited',
          errorCode: 'HARDWARE_LIMITED',
          error: readiness.reason,
        };
      } else if (readiness.mode === 'external-qwen-worker') {
        const remoteOut = await executeRemoteQwenWorker({
          inputPath: inputAbs,
          maskPath: maskAbs,
          outputPath: outAbs,
          mimeType: job.originalMime,
          instruction: job.instruction,
          preparedPrompt: job.preparedPrompt,
          category: job.category,
          outputFormat: job.outputFormat,
          requiresTransparency: job.category === 'remove_background',
          allowLoopbackForTest: this.allowLoopbackWorkerForTest,
        });
        result = {
          ...remoteOut,
          executionMode: 'external-qwen-worker',
        };
      } else {
        result = await runLocalPythonQwen(ctx);
      }

      if (result.ok && fs.existsSync(outAbs)) {
        const outBytes = fs.readFileSync(outAbs);
        const checked = validateEditedOutputBuffer(outBytes, job.outputFormat);
        if (!checked.valid || !checked.mimeType) {
          throw new Error(checked.reason || 'Generated output image is corrupted.');
        }
        job.status = 'completed';
        job.stageMessage = 'Completed';
        job.executionMode = result.executionMode;
        job.outputRelPath = outRel;
        job.outputFilename = outputFilename;
        job.outputMime = checked.mimeType;
        job.outputWidth = result.width ?? checked.width;
        job.outputHeight = result.height ?? checked.height;
        job.outputSizeBytes = outBytes.length;
        job.summary =
          result.summary ||
          `Edited with Qwen/Qwen-Image-2.1 (${result.executionMode}).`;
        job.error = null;
        job.errorCode = null;
        job.completedAt = new Date().toISOString();
      } else {
        job.status = 'failed';
        job.stageMessage = 'Failed';
        job.executionMode = result?.executionMode ?? readiness.mode;
        job.errorCode = result?.errorCode ?? 'EDIT_FAILED';
        job.error = result?.error || 'Qwen/Qwen-Image-2.1 could not complete this edit.';
      }
    } catch (err) {
      job.status = 'failed';
      job.stageMessage = 'Failed';
      job.executionMode = readiness.mode;
      job.errorCode = 'UNEXPECTED_ERROR';
      job.error = err instanceof Error ? err.message : 'Unexpected photo editor error.';
    }

    job.updatedAt = new Date().toISOString();
    this.persistToDisk();
  }

  private toPublicJob(job: StoredPhotoEditJob): PublicPhotoEditJob {
    const queuedList = this.jobs
      .filter((j) => j.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const qIdx = queuedList.findIndex((j) => j.id === job.id);

    return {
      id: job.id,
      status: job.status,
      stageMessage: job.stageMessage,
      queuePosition: qIdx >= 0 ? qIdx + 1 : null,
      modelId: job.modelId,
      executionMode: job.executionMode,
      category: job.category,
      summaryLabel: job.summaryLabel,
      instruction: job.instruction,
      preparedPrompt: job.preparedPrompt,
      originalName: job.originalName,
      originalMime: job.originalMime,
      originalWidth: job.originalWidth,
      originalHeight: job.originalHeight,
      originalUrl: `/api/photo-editor/files/${job.id}?kind=original`,
      hasMask: job.hasMask,
      outputFormat: job.outputFormat,
      outputFilename: job.outputFilename,
      outputMime: job.outputMime,
      outputWidth: job.outputWidth,
      outputHeight: job.outputHeight,
      outputSizeBytes: job.outputSizeBytes,
      downloadUrl: job.status === 'completed' ? `/api/photo-editor/files/${job.id}?kind=edited&download=1` : undefined,
      previewUrl: job.status === 'completed' ? `/api/photo-editor/files/${job.id}?kind=edited` : undefined,
      summary: job.summary,
      errorCode: job.errorCode ?? null,
      error: job.error ?? null,
      retryable: canRetryPhotoJob(job),
      retryCount: job.retryCount,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt,
    };
  }
}

export const defaultPhotoQueue = new QwenPhotoQueueManager();
