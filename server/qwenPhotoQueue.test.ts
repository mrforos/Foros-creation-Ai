import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { QwenPhotoQueueManager } from './qwenPhotoQueue.ts';

// Valid 1x1 PNG (68 bytes)
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// Valid 2x2 PNG (differing bytes to verify edited != original and original untouched)
const EDITED_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjAwMAAxIAgE7m76zAAAAAElFTkSuQmCC',
  'base64',
);

test('QwenPhotoQueueManager handles upload, multi-job queueing, remote worker execution, download, and immutable original', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'foros-qwen-test-'));
  let workerCalls = 0;

  // Spin up a real HTTP Qwen worker double to verify end-to-end HTTP worker communication
  const workerServer = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ready: true, modelId: 'Qwen/Qwen-Image-2.1', message: 'Test GPU worker ready' }));
      return;
    }
    if (req.method === 'POST' && req.url === '/edit') {
      const auth = req.headers.authorization;
      if (auth !== 'Bearer test-worker-secret') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      workerCalls += 1;
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          modelId?: string;
          preparedPrompt?: string;
        };
        assert.equal(body.modelId, 'Qwen/Qwen-Image-2.1');
        assert.ok(body.preparedPrompt && body.preparedPrompt.length > 5);
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              modelId: 'Qwen/Qwen-Image-2.1',
              imageBase64: EDITED_PNG_BYTES.toString('base64'),
              summary: `Completed edit #${workerCalls}`,
            }),
          );
        }, 40);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => workerServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = workerServer.address();
  assert.ok(addr && typeof addr === 'object');
  const prevUrl = process.env.QWEN_WORKER_URL;
  const prevTok = process.env.QWEN_WORKER_TOKEN;
  process.env.QWEN_WORKER_URL = `http://127.0.0.1:${addr.port}`;
  process.env.QWEN_WORKER_TOKEN = 'test-worker-secret';

  const queue = new QwenPhotoQueueManager({
    storageRoot: tmpDir,
    maxConcurrency: 1,
    allowLoopbackWorkerForTest: true,
    disableBackgroundCleanup: true,
  });

  try {
    const health = await queue.getHealthStatus(true);
    assert.equal(health.readiness.mode, 'external-qwen-worker');
    assert.equal(health.readiness.canExecute, true);
    assert.equal(health.paidApisRequired, false);
    assert.equal(health.queue.dailyCreditLimit, null);

    // Enqueue 3 jobs across 2 users (no artificial daily limits)
    const j1 = queue.enqueueEditJob({
      userKey: 'alice',
      imageBase64: SAMPLE_PNG_BASE64,
      originalName: 'portrait.png',
      instruction: 'Remove my background.',
    });
    const j2 = queue.enqueueEditJob({
      userKey: 'alice',
      imageBase64: SAMPLE_PNG_BASE64,
      originalName: 'portrait.png',
      instruction: 'Make this photograph look professional.',
    });
    const j3 = queue.enqueueEditJob({
      userKey: 'bob',
      imageBase64: SAMPLE_PNG_BASE64,
      originalName: 'desk.png',
      instruction: 'Add a warm vintage lamp on the wooden desk.',
    });

    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);
    assert.equal(j3.ok, true);
    if (!j1.ok || !j2.ok || !j3.ok) return;

    await queue.waitForIdle(10_000);

    const aliceJob1 = queue.getJobForUser('alice', j1.job.id);
    const aliceJob2 = queue.getJobForUser('alice', j2.job.id);
    const bobJob = queue.getJobForUser('bob', j3.job.id);

    assert.equal(aliceJob1?.status, 'completed');
    assert.equal(aliceJob2?.status, 'completed');
    assert.equal(bobJob?.status, 'completed');
    assert.equal(workerCalls, 3);

    // Isolation check: Alice cannot read Bob's job or file
    assert.equal(queue.getJobForUser('alice', j3.job.id), null);
    assert.equal(queue.getJobFileForUser('alice', j3.job.id, 'edited'), null);

    // Verify downloadable edited file is valid 2x2 PNG and original remains untouched 1x1 PNG
    const origFile = queue.getJobFileForUser('alice', j1.job.id, 'original');
    const editedFile = queue.getJobFileForUser('alice', j1.job.id, 'edited');
    assert.ok(origFile && editedFile);
    const origBytes = fs.readFileSync(origFile.absPath);
    const editedBytes = fs.readFileSync(editedFile.absPath);
    assert.equal(
      crypto.createHash('sha256').update(origBytes).digest('hex'),
      crypto.createHash('sha256').update(Buffer.from(SAMPLE_PNG_BASE64, 'base64')).digest('hex'),
    );
    assert.deepEqual(editedBytes, EDITED_PNG_BYTES);
    assert.equal(editedFile.filename, 'portrait-remove-background.png');
  } finally {
    queue.dispose();
    if (prevUrl === undefined) delete process.env.QWEN_WORKER_URL;
    else process.env.QWEN_WORKER_URL = prevUrl;
    if (prevTok === undefined) delete process.env.QWEN_WORKER_TOKEN;
    else process.env.QWEN_WORKER_TOKEN = prevTok;
    await new Promise<void>((resolve) => workerServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('QwenPhotoQueueManager refuses impossible CPU loads cleanly and supports job retry', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'foros-qwen-fail-'));
  let failOnce = true;

  const queue = new QwenPhotoQueueManager({
    storageRoot: tmpDir,
    disableBackgroundCleanup: true,
    executor: async (ctx) => {
      if (failOnce) {
        failOnce = false;
        return {
          ok: false,
          executionMode: 'hardware-limited',
          errorCode: 'HARDWARE_LIMITED',
          error: 'No CUDA GPU or external Qwen worker available yet.',
        };
      }
      fs.writeFileSync(ctx.outputAbsPath, EDITED_PNG_BYTES);
      return {
        ok: true,
        executionMode: 'external-qwen-worker',
        mimeType: 'image/png',
        width: 2,
        height: 2,
        summary: 'Retry succeeded',
      };
    },
  });

  try {
    const enq = queue.enqueueEditJob({
      userKey: 'tester',
      imageBase64: SAMPLE_PNG_BASE64,
      originalName: 'photo.png',
      instruction: 'Restore an old damaged photograph.',
    });
    assert.equal(enq.ok, true);
    if (!enq.ok) return;

    await queue.waitForIdle(5_000);
    const failed = queue.getJobForUser('tester', enq.job.id);
    assert.equal(failed?.status, 'failed');
    assert.equal(failed?.retryable, true);

    const retried = queue.retryJob('tester', enq.job.id);
    assert.equal(retried.ok, true);
    await queue.waitForIdle(5_000);

    const succeeded = queue.getJobForUser('tester', enq.job.id);
    assert.equal(succeeded?.status, 'completed');
    assert.equal(succeeded?.retryCount, 1);
  } finally {
    queue.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
