import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzePhotoEditInstruction,
  buildQwenEditPrompt,
  canRetryPhotoJob,
  detectImageMimeFromBytes,
  evaluateQwen21Readiness,
  QWEN_IMAGE_21_SPEC,
  readImageDimensionsFromBytes,
  sanitizeEditedFilename,
  sanitizeWorkerUrl,
  selectNextQueuedJobIndex,
  validateEditedOutputBuffer,
  type QwenExternalWorkerInfo,
  type QwenHardwareInfo,
} from './qwenPhotoEditorLogic.ts';

function buildMinimalPngHeader(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(64);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length (13) + 'IHDR'
  buf.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(buf.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

test('QWEN_IMAGE_21_SPEC enforces open-weight repo, license transparency, and zero daily credit limits', () => {
  assert.equal(QWEN_IMAGE_21_SPEC.modelId, 'Qwen/Qwen-Image-2.1');
  assert.equal(QWEN_IMAGE_21_SPEC.officialRepoUrl, 'https://github.com/QwenLM/Qwen-Image-2.1');
  assert.equal(QWEN_IMAGE_21_SPEC.licenseCategory, 'research-non-commercial');
  assert.equal(QWEN_IMAGE_21_SPEC.externalPaidProvidersDisabledByDefault, true);
  assert.equal(QWEN_IMAGE_21_SPEC.artificialDailyCreditLimit, false);
});

test('detectImageMimeFromBytes and readImageDimensionsFromBytes validate PNG/JPEG/WebP and block HTML spoofs', () => {
  const png = buildMinimalPngHeader(1280, 720);
  assert.equal(detectImageMimeFromBytes(png), 'image/png');
  assert.deepEqual(readImageDimensionsFromBytes(png), { width: 1280, height: 720 });

  const spoofHtml = new TextEncoder().encode('<html><script>alert(1)</script></html>');
  assert.equal(detectImageMimeFromBytes(spoofHtml), null);

  const outValid = validateEditedOutputBuffer(png, 'png');
  assert.equal(outValid.valid, true);
  assert.equal(outValid.width, 1280);
  assert.equal(outValid.height, 720);

  const outEmpty = validateEditedOutputBuffer(new Uint8Array(8), 'png');
  assert.equal(outEmpty.valid, false);
});

test('analyzePhotoEditInstruction distinguishes vision Q&A vs all 11 photo editing tasks', () => {
  // Chat without image
  assert.equal(analyzePhotoEditInstruction('Remove my background.', false).intent, 'chat');

  // Pure vision understanding with image attached
  assert.equal(analyzePhotoEditInstruction('What landmark is visible in this photo?', true).intent, 'chat');

  // Background removal -> transparent PNG
  const bgRemove = analyzePhotoEditInstruction('Remove my background.', true);
  assert.equal(bgRemove.intent, 'photo_edit');
  assert.equal(bgRemove.category, 'remove_background');
  assert.equal(bgRemove.requiresTransparency, true);
  assert.equal(bgRemove.outputFormat, 'png');

  // Replace background
  const bgReplace = analyzePhotoEditInstruction('Replace my background with a beautiful landscape.', true);
  assert.equal(bgReplace.intent, 'photo_edit');
  assert.equal(bgReplace.category, 'replace_background');

  // Remove object or person
  const rmObj = analyzePhotoEditInstruction('Remove an unwanted person in the corner.', true);
  assert.equal(rmObj.intent, 'photo_edit');
  assert.equal(rmObj.category, 'remove_object');

  // Add object
  const addObj = analyzePhotoEditInstruction('Add a warm vintage lamp on the wooden desk.', true);
  assert.equal(addObj.intent, 'photo_edit');
  assert.equal(addObj.category, 'add_object');

  // Change color
  const colorObj = analyzePhotoEditInstruction('Change the color of the jacket to blue.', true);
  assert.equal(colorObj.intent, 'photo_edit');
  assert.equal(colorObj.category, 'change_color');

  // Replace one object with another
  const swapObj = analyzePhotoEditInstruction('Replace the coffee mug with a notebook.', true);
  assert.equal(swapObj.intent, 'photo_edit');
  assert.equal(swapObj.category, 'replace_object');

  // Edit text inside image
  const editTxt = analyzePhotoEditInstruction('Edit the text on the store sign to say OPEN.', true);
  assert.equal(editTxt.intent, 'photo_edit');
  assert.equal(editTxt.category, 'edit_text');

  // Improve lighting & quality
  const quality = analyzePhotoEditInstruction('Improve lighting, sharpness, and overall image quality.', true);
  assert.equal(quality.intent, 'photo_edit');
  assert.equal(quality.category, 'improve_lighting_quality');

  // Professional look
  const pro = analyzePhotoEditInstruction('Make this photograph look professional.', true);
  assert.equal(pro.intent, 'photo_edit');
  assert.equal(pro.category, 'professional_retouch');

  // Restore old photo
  const restore = analyzePhotoEditInstruction('Restore an old damaged photograph and fix scratches.', true);
  assert.equal(restore.intent, 'photo_edit');
  assert.equal(restore.category, 'restore_old_photo');

  // Masked region edit
  const masked = analyzePhotoEditInstruction('Turn the sky golden', true, true);
  assert.equal(masked.intent, 'photo_edit');
  assert.equal(masked.category, 'masked_region_edit');
  assert.match(masked.preparedPrompt, /ONLY inside the user-selected mask/i);
});

test('evaluateQwen21Readiness refuses impossible CPU load and enables external worker cleanly', () => {
  const cpuOnlyHw: QwenHardwareInfo = {
    cpuCores: 4,
    cpuArch: 'x64',
    ramTotalMb: 4096,
    ramAvailableMb: 2100,
    diskFreeGb: 50,
    gpuName: null,
    vramTotalMb: null,
    cudaAvailable: false,
    isHuggingFaceSpace: false,
    zeroGpuDetected: false,
    pythonAvailable: true,
    modelCacheDir: '/tmp/models',
    weightsCachedLocally: false,
    installedPackages: { torch: false, diffusers: false, transformers: false, PIL: false },
  };
  const noWorker: QwenExternalWorkerInfo = {
    configured: false,
    healthy: false,
    urlLabel: null,
    message: null,
  };

  const cpuEval = evaluateQwen21Readiness(cpuOnlyHw, noWorker);
  assert.equal(cpuEval.mode, 'hardware-limited');
  assert.equal(cpuEval.canExecute, false);
  assert.match(cpuEval.reason, /impossible CPU loading is blocked/i);

  const healthyWorker: QwenExternalWorkerInfo = {
    configured: true,
    healthy: true,
    urlLabel: 'gpu-worker.example.com',
    message: 'Qwen/Qwen-Image-2.1 ready',
  };
  const workerEval = evaluateQwen21Readiness(cpuOnlyHw, healthyWorker);
  assert.equal(workerEval.mode, 'external-qwen-worker');
  assert.equal(workerEval.canExecute, true);

  const cudaGpuHw: QwenHardwareInfo = {
    ...cpuOnlyHw,
    ramTotalMb: 32768,
    gpuName: 'NVIDIA A10G',
    vramTotalMb: 24576,
    cudaAvailable: true,
    installedPackages: { torch: true, diffusers: true, transformers: true, PIL: true },
  };
  const gpuEval = evaluateQwen21Readiness(cudaGpuHw, noWorker);
  assert.equal(gpuEval.mode, 'local-cuda-gpu');
  assert.equal(gpuEval.canExecute, true);
});

test('sanitizeWorkerUrl blocks cloud metadata and insecure URLs while allowing safe https workers', () => {
  assert.equal(sanitizeWorkerUrl('https://qwen-gpu.example.com:8443/').ok, true);
  assert.equal(sanitizeWorkerUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(sanitizeWorkerUrl('http://metadata.google.internal').ok, false);
  assert.equal(sanitizeWorkerUrl('http://public-insecure.example.com').ok, false);
  assert.equal(sanitizeWorkerUrl('http://192.168.1.50:8080').ok, true);
  assert.equal(sanitizeWorkerUrl('http://127.0.0.1:9001', { allowLoopbackForTest: true }).ok, true);
});

test('selectNextQueuedJobIndex balances concurrent jobs fairly across multiple users', () => {
  const jobs = [
    { id: 'j1', userKey: 'alice', status: 'queued' as const, createdAt: '2026-01-01T00:00:01Z' },
    { id: 'j2', userKey: 'alice', status: 'queued' as const, createdAt: '2026-01-01T00:00:02Z' },
    { id: 'j3', userKey: 'bob', status: 'queued' as const, createdAt: '2026-01-01T00:00:03Z' },
  ];
  assert.equal(selectNextQueuedJobIndex(jobs, 'alice'), 2); // picks Bob next
  assert.equal(selectNextQueuedJobIndex(jobs, 'bob'), 0); // picks Alice's oldest next
  assert.equal(selectNextQueuedJobIndex(jobs, null), 0); // oldest overall
});

test('buildQwenEditPrompt, sanitizeEditedFilename, and canRetryPhotoJob behave deterministically', () => {
  const p = buildQwenEditPrompt('Replace sky', 'replace_background', false);
  assert.match(p, /Replace sky/);
  assert.equal(sanitizeEditedFilename('My Portrait (2026).JPG', 'remove_background', 'png'), 'my-portrait-2026-remove-background.png');
  assert.equal(canRetryPhotoJob({ status: 'failed', errorCode: 'WORKER_TIMEOUT' }), true);
  assert.equal(canRetryPhotoJob({ status: 'failed', errorCode: 'INVALID_IMAGE_INPUT' }), false);
  assert.equal(canRetryPhotoJob({ status: 'completed', errorCode: null }), false);
});
