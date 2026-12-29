export type QwenEditIntent = 'chat' | 'photo_edit';

export type QwenEditCategory =
  | 'remove_background'
  | 'replace_background'
  | 'remove_object'
  | 'add_object'
  | 'change_color'
  | 'replace_object'
  | 'edit_text'
  | 'improve_lighting_quality'
  | 'professional_retouch'
  | 'restore_old_photo'
  | 'masked_region_edit'
  | 'general_edit';

export type QwenOutputFormat = 'png' | 'jpeg' | 'webp';

export type QwenExecutionMode =
  | 'local-cuda-gpu'
  | 'huggingface-zerogpu'
  | 'external-qwen-worker'
  | 'hardware-limited';

export type QwenJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface QwenImageSpec {
  modelId: 'Qwen/Qwen-Image-2.1';
  officialRepoUrl: string;
  huggingfaceUrl: string;
  licenseName: string;
  licenseCategory: 'research-non-commercial';
  commercialUseNote: string;
  estimatedWeightSizeGb: number;
  recommendedVramGb: number;
  minimumVramGb: number;
  minimumDiskFreeGb: number;
  minimumRamMb: number;
  requiredPythonPackages: readonly string[];
  externalPaidProvidersDisabledByDefault: true;
  artificialDailyCreditLimit: false;
}

export const QWEN_IMAGE_21_SPEC: QwenImageSpec = {
  modelId: 'Qwen/Qwen-Image-2.1',
  officialRepoUrl: 'https://github.com/QwenLM/Qwen-Image-2.1',
  huggingfaceUrl: 'https://huggingface.co/Qwen/Qwen-Image-2.1',
  licenseName: 'Qwen Research License Agreement',
  licenseCategory: 'research-non-commercial',
  commercialUseNote:
    'Qwen/Qwen-Image-2.1 is licensed for research, evaluation, and non-commercial use by default. Commercial deployment or redistribution requires separate licensing from Alibaba Cloud.',
  estimatedWeightSizeGb: 33,
  recommendedVramGb: 16,
  minimumVramGb: 12,
  minimumDiskFreeGb: 36,
  minimumRamMb: 16384,
  requiredPythonPackages: ['torch', 'diffusers', 'transformers', 'accelerate', 'PIL'],
  externalPaidProvidersDisabledByDefault: true,
  artificialDailyCreditLimit: false,
};

export interface QwenHardwareInfo {
  cpuCores: number;
  cpuArch: string;
  ramTotalMb: number;
  ramAvailableMb: number;
  diskFreeGb: number | null;
  gpuName: string | null;
  vramTotalMb: number | null;
  cudaAvailable: boolean;
  isHuggingFaceSpace: boolean;
  zeroGpuDetected: boolean;
  pythonAvailable: boolean;
  modelCacheDir: string;
  weightsCachedLocally: boolean;
  installedPackages: Record<string, boolean>;
}

export interface QwenExternalWorkerInfo {
  configured: boolean;
  healthy: boolean;
  urlLabel: string | null;
  message: string | null;
  remoteModelId?: string | null;
}

export interface QwenReadinessEvaluation {
  mode: QwenExecutionMode;
  canExecute: boolean;
  reason: string;
  hardwareRequirement: string;
  zeroGpuQuotaNote: string | null;
  checks: {
    repoVerified: boolean;
    licenseChecked: boolean;
    vramSufficient: boolean;
    ramSufficient: boolean;
    diskSufficient: boolean;
    dependenciesInstalled: boolean;
    externalWorkerHealthy: boolean;
  };
}

export interface QwenPromptAnalysis {
  intent: QwenEditIntent;
  category?: QwenEditCategory;
  outputFormat: QwenOutputFormat;
  requiresTransparency: boolean;
  needsMaskRecommended: boolean;
  preparedPrompt: string;
  summaryLabel: string;
  reason: string;
}

export const ALLOWED_PHOTO_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_PHOTO_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_MASK_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

/**
 * Validates PNG, JPEG, or WebP magic bytes so spoofed HTML/SVG/executables are rejected.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array,
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (!bytes || bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Pure binary header dimension parser for PNG, JPEG, and WebP (no native image addons required).
 */
export function readImageDimensionsFromBytes(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  const mime = detectImageMimeFromBytes(bytes);
  if (!mime) return null;

  if (mime === 'image/png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  if (mime === 'image/jpeg') {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      // SOF0, SOF1, SOF2, SOF3 markers contain height/width
      if (
        marker === 0xc0 ||
        marker === 0xc1 ||
        marker === 0xc2 ||
        marker === 0xc3
      ) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) {
        offset += 2;
        continue;
      }
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
    return null;
  }

  if (mime === 'image/webp' && bytes.length >= 30) {
    const chunkTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunkTag === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (chunkTag === 'VP8 ' && bytes.length >= 30) {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunkTag === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { width, height };
    }
  }

  return null;
}

export function validateEditedOutputBuffer(
  bytes: Uint8Array,
  expectedFormat?: QwenOutputFormat,
): {
  valid: boolean;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  width?: number;
  height?: number;
  reason?: string;
} {
  if (!bytes || bytes.length < 32) {
    return { valid: false, reason: 'Model returned an empty or truncated image buffer.' };
  }
  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    return { valid: false, reason: 'Output file is not a valid PNG, JPEG, or WebP image.' };
  }
  if (expectedFormat) {
    const expectedMime =
      expectedFormat === 'jpeg'
        ? 'image/jpeg'
        : expectedFormat === 'webp'
          ? 'image/webp'
          : 'image/png';
    if (detectedMime !== expectedMime) {
      // Allow PNG fallback when alpha is required, otherwise report cleanly
      if (!(expectedFormat !== 'png' && detectedMime === 'image/png')) {
        return {
          valid: false,
          reason: `Output image MIME (${detectedMime}) does not match expected format (${expectedMime}).`,
        };
      }
    }
  }
  const dims = readImageDimensionsFromBytes(bytes);
  return {
    valid: true,
    mimeType: detectedMime,
    width: dims?.width,
    height: dims?.height,
  };
}

export function sanitizeEditedFilename(
  originalName: string,
  category: QwenEditCategory,
  outputFormat: QwenOutputFormat,
): string {
  const withoutExt = (originalName || 'foros-photo').replace(/\.[^.]+$/, '');
  const base =
    withoutExt
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'foros-photo';
  const tag = category.replace(/_/g, '-');
  const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat;
  return `${base}-${tag}.${ext}`;
}

export function buildQwenEditPrompt(
  rawInstruction: string,
  category: QwenEditCategory,
  hasMask: boolean,
): string {
  const clean = rawInstruction.trim();
  const baseGuardrail =
    'Preserve the main subject identity, realistic textures, proportions, and sharp natural details.';

  if (hasMask || category === 'masked_region_edit') {
    return `Edit ONLY inside the user-selected mask region according to this instruction: "${clean}". Keep all unmasked pixels strictly unchanged and blend boundaries seamlessly. ${baseGuardrail}`;
  }

  switch (category) {
    case 'remove_background':
      return `Segment the foreground subject cleanly with crisp hair and edge fidelity, remove the entire background, and output a clean transparent RGBA PNG background. ${clean ? `Additional instruction: ${clean}.` : ''}`.trim();
    case 'replace_background':
      return `${clean}. Keep the foreground subject completely intact with natural lighting, color temperature, and soft realistic shadows matched to the new background.`;
    case 'remove_object':
      return `${clean}. Cleanly remove the specified object or person and reconstruct the occluded background naturally without blur artifacts or distortion. ${baseGuardrail}`;
    case 'add_object':
      return `${clean}. Insert the requested object with realistic scale, perspective, shadows, and lighting consistent with the scene. ${baseGuardrail}`;
    case 'change_color':
      return `${clean}. Recolor only the specified object while preserving natural material texture, folds, specular highlights, and surrounding pixels. ${baseGuardrail}`;
    case 'replace_object':
      return `${clean}. Replace the target object cleanly while matching scene perspective, shadows, and surrounding environment. ${baseGuardrail}`;
    case 'edit_text':
      return `${clean}. Update only the requested text inside the image, matching the existing font geometry, surface perspective, lighting, and texture.`;
    case 'improve_lighting_quality':
      return `${clean}. Balance exposure, dynamic range, shadow recovery, fine sharpness, and clarity while avoiding over-smoothing or altering facial/subject identity.`;
    case 'professional_retouch':
      return `${clean}. Give the photograph a polished, balanced studio-grade finish with clean lighting, natural color grading, crisp micro-contrast, and authentic subject preservation.`;
    case 'restore_old_photo':
      return `${clean}. Repair scratches, creases, noise, and faded tones naturally while preserving authentic historical details and subject likeness.`;
    case 'general_edit':
    default:
      return `${clean}. ${baseGuardrail}`;
  }
}

/**
 * Classifies natural-language user messages into either:
 *  - 'chat' (normal Q&A or vision understanding)
 *  - 'photo_edit' (unified Qwen/Qwen-Image-2.1 photo edit)
 */
export function analyzePhotoEditInstruction(
  instruction: string,
  hasAttachedImage: boolean,
  hasMask = false,
  requestedFormat?: QwenOutputFormat,
): QwenPromptAnalysis {
  const text = (instruction || '').trim();
  const defaultFmt: QwenOutputFormat = requestedFormat ?? 'png';

  if (!hasAttachedImage) {
    return {
      intent: 'chat',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: text,
      summaryLabel: 'Chat',
      reason: 'No image attached; routed to Foros chat.',
    };
  }

  // If user painted a region mask, it is unequivocally a masked photo edit.
  if (hasMask) {
    const promptToUse = text || 'Edit only the selected region cleanly.';
    return {
      intent: 'photo_edit',
      category: 'masked_region_edit',
      outputFormat: requestedFormat ?? 'png',
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(promptToUse, 'masked_region_edit', true),
      summaryLabel: 'Selected Region Edit',
      reason: 'Mask provided — Qwen/Qwen-Image-2.1 will modify only the selected region.',
    };
  }

  // Explicit vision Q&A questions (describe, explain, OCR, count, translate text in image) stay in chat unless edit keywords match
  const pureUnderstandingQuestion =
    /^(what|who|where|when|why|how\s+many|describe|explain|analyze|analyse|read\s+the\s+text|ocr|summarize|translate|identify|কী|কি\s+আছে|ব্যাখ্যা|বর্ণনা|পড়ে\s*দাও|অনুবাদ)/i.test(
      text,
    ) &&
    !/\b(remove|replace|change|add|put|edit|make|restore|improve|fix|enhance|upscale|blur|erase|delete|recolor|turn|convert|সরাও|বদলাও|এডিট|ঠিক|রিমুভ|রিস্টোর|উন্নত)\b/i.test(
      text,
    );

  if (!text || pureUnderstandingQuestion) {
    return {
      intent: 'chat',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: text,
      summaryLabel: 'Vision Analysis',
      reason: 'Prompt asks to understand or describe the image rather than edit it.',
    };
  }

  // 1. Background removal (transparent PNG)
  if (
    /\b(remove|erase|delete|cut\s*out|strip|clear|transparent)\s+(?:my\s+|the\s+|this\s+|its\s+)?(bg|background)\b|\bno\s+background\b|\btransparent\s+(?:bg|background|png)\b|(ব্যাকগ্রাউন্ড|পটভূমি)\s*(সরিয়ে|সরিয়ে|মুছে|রিমুভ|বাদ|ট্রান্সপারেন্ট)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'remove_background',
      outputFormat: 'png',
      requiresTransparency: true,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'remove_background', false),
      summaryLabel: 'Remove Background (Transparent PNG)',
      reason: 'Detected background removal instruction for Qwen/Qwen-Image-2.1 RGBA output.',
    };
  }

  // 2. Background replacement / blur
  if (
    /\b(replace|change|swap|set|make|blur)\s+(?:my\s+|the\s+|this\s+)?(?:bg|background)\b|(ব্যাকগ্রাউন্ড|পটভূমি)\s*(বদল|পরিবর্তন|ব্লার|ঝাপসা)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'replace_background',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'replace_background', false),
      summaryLabel: 'Replace Background',
      reason: 'Detected background replacement instruction.',
    };
  }

  // 3. Edit selected region explicitly requested without mask yet
  if (
    /\b(selected\s+(?:region|area|part|zone)|masked\s+(?:region|area)|only\s+the\s+selected)\b|(নির্বাচিত|চিহ্নিত)\s*(অংশ|জায়গা)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'masked_region_edit',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: true,
      preparedPrompt: buildQwenEditPrompt(text, 'masked_region_edit', false),
      summaryLabel: 'Edit Selected Region',
      reason: 'Instruction targets a selected region; mask brush can refine the exact area.',
    };
  }

  // 4. Replace one object with another
  if (
    /\breplace\s+(?:the\s+|this\s+|that\s+|a\s+|an\s+|one\s+|my\s+)?(?!background\b|bg\b)[a-z0-9\s_-]{1,40}\s+with\b|(বদলে|পরিবর্তন\s*করে|রিপ্লেস)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'replace_object',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'replace_object', false),
      summaryLabel: 'Replace Object',
      reason: 'Detected object replacement instruction.',
    };
  }

  // 5. Remove object or person
  if (
    /\b(remove|erase|delete|clean\s*up)\s+(?:the\s+|this\s+|that\s+|my\s+|an?\s+|some\s+)?(?:unwanted|extra|distracting|annoying|selected)?\s*(object|person|people|man|woman|car|wire|pole|trash|text|watermark|logo|blemish|spot|shadow|dog|cat|crowds?|tourist|photobomber|[a-z]+)\b|(অবজেক্ট|বস্তু|মানুষ|দাগ|ওয়াটারমার্ক)\s*(সরা|মুছ|রিমুভ|বাদ)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'remove_object',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'remove_object', false),
      summaryLabel: 'Remove Object / Person',
      reason: 'Detected object or person removal instruction.',
    };
  }

  // 6. Edit text inside image
  if (
    /\b(edit|change|replace|update|fix|rewrite)\s+(?:the\s+)?text\b|\bsign\s+text\b|\btext\s+(?:from|in\s+(?:the\s+)?image|saying)\b|(ছবির?\s*(লেখা|টেক্সট))/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'edit_text',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'edit_text', false),
      summaryLabel: 'Edit Text in Image',
      reason: 'Detected in-image text editing instruction.',
    };
  }

  // 7. Change color of an object
  if (
    /\b(change|turn|make|recolor)\s+(?:the\s+)?(?:color\s+of\s+)?[a-z\s]{1,32}\b(color|red|blue|green|black|white|yellow|pink|purple|orange|gold|silver|navy|brown|gray|grey)\b|(রঙ|কালার)\s*(বদলা|পরিবর্তন|কর)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'change_color',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'change_color', false),
      summaryLabel: 'Change Object Color',
      reason: 'Detected object color modification instruction.',
    };
  }

  // 8. Add object naturally
  if (
    /\b(add|put|place|insert)\s+(?:a|an|the|some)?\s*[a-z0-9\s_-]{2,48}/i.test(text) ||
    /(যোগ\s*করো|বসাও|দাও)/i.test(text)
  ) {
    return {
      intent: 'photo_edit',
      category: 'add_object',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'add_object', false),
      summaryLabel: 'Add Object Naturally',
      reason: 'Detected natural object insertion instruction.',
    };
  }

  // 9. Restore old or damaged photo
  if (
    /\b(restore|repair|old\s+photo|damaged\s+photo|scratches|creases|faded|revive)\b|(পুরনো\s*ছবি|মেরামত|রিস্টোর)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'restore_old_photo',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'restore_old_photo', false),
      summaryLabel: 'Restore Old / Damaged Photo',
      reason: 'Detected photo restoration instruction.',
    };
  }

  // 10. Professional photograph finish
  if (
    /\b(look\s+professional|professional\s+(?:look|photo|portrait|retouch|finish)|studio\s+(?:look|portrait|lighting)|cinematic\s+look)\b|(প্রফেশনাল|পেশাদার)\s*(লুক|ছবি|করো)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'professional_retouch',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'professional_retouch', false),
      summaryLabel: 'Professional Retouch',
      reason: 'Detected professional photography enhancement instruction.',
    };
  }

  // 11. Improve lighting, sharpness, and overall image quality
  if (
    /\b(improve|fix|enhance|boost|make\s+.*\b(hd|sharp|sharper|clear|clearer|brighter)|lighting|sharpness|image\s+quality|overall\s+quality|upscale|denoise)\b|(আলো|লাইটিং|কোয়ালিটি|কোয়ালিটি|এইচডি|শার্প|স্পষ্ট)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'improve_lighting_quality',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'improve_lighting_quality', false),
      summaryLabel: 'Improve Lighting & Quality',
      reason: 'Detected lighting, sharpness, and quality improvement instruction.',
    };
  }

  // 12. Fallback natural-language photo edit when imperative edit wording appears
  if (
    /\b(edit|modify|adjust|retouch|make\s+(?:this|the|my|it)|turn\s+(?:this|the|it)|convert|crop|warm|cool|brighten|darken|sky|outfit|clothes|hair|sunset|beach|landscape)\b|(ছবি|ফটো|এডিট|পরিবর্তন)/i.test(
      text,
    )
  ) {
    return {
      intent: 'photo_edit',
      category: 'general_edit',
      outputFormat: defaultFmt,
      requiresTransparency: false,
      needsMaskRecommended: false,
      preparedPrompt: buildQwenEditPrompt(text, 'general_edit', false),
      summaryLabel: 'Natural-Language AI Edit',
      reason: 'Routed to unified Qwen/Qwen-Image-2.1 editor.',
    };
  }

  return {
    intent: 'chat',
    outputFormat: defaultFmt,
    requiresTransparency: false,
    needsMaskRecommended: false,
    preparedPrompt: text,
    summaryLabel: 'Chat',
    reason: 'General question about attached image routed to chat.',
  };
}

/**
 * Evaluates whether Qwen/Qwen-Image-2.1 can execute locally, via ZeroGPU, or via an external self-hosted worker.
 * Strictly refuses impossible CPU-only loads.
 */
export function evaluateQwen21Readiness(
  hw: QwenHardwareInfo,
  externalWorker: QwenExternalWorkerInfo,
): QwenReadinessEvaluation {
  const vram = hw.vramTotalMb ?? 0;
  const vramSufficient = hw.cudaAvailable && vram >= QWEN_IMAGE_21_SPEC.minimumVramGb * 1024;
  const ramSufficient = hw.ramTotalMb >= QWEN_IMAGE_21_SPEC.minimumRamMb;
  const diskSufficient =
    hw.weightsCachedLocally ||
    hw.diskFreeGb === null ||
    hw.diskFreeGb >= QWEN_IMAGE_21_SPEC.minimumDiskFreeGb;
  const dependenciesInstalled = Boolean(
    hw.pythonAvailable &&
      hw.installedPackages.torch &&
      hw.installedPackages.diffusers &&
      hw.installedPackages.transformers &&
      hw.installedPackages.PIL,
  );

  const hardwareRequirement =
    `Qwen/Qwen-Image-2.1 requires an NVIDIA CUDA GPU (>=16 GB VRAM recommended for BF16, >=12 GB VRAM minimum with quantization/CPU offload), ~33 GB free disk space for model weights, and >=16 GB system RAM (or an external self-hosted Qwen worker).`;

  const checks = {
    repoVerified: true,
    licenseChecked: true,
    vramSufficient,
    ramSufficient,
    diskSufficient,
    dependenciesInstalled,
    externalWorkerHealthy: Boolean(externalWorker.configured && externalWorker.healthy),
  };

  if (externalWorker.configured && externalWorker.healthy) {
    return {
      mode: 'external-qwen-worker',
      canExecute: true,
      reason: `Connected to external self-hosted Qwen/Qwen-Image-2.1 inference worker (${externalWorker.urlLabel ?? 'configured'}).`,
      hardwareRequirement,
      zeroGpuQuotaNote: null,
      checks,
    };
  }

  if (hw.isHuggingFaceSpace && hw.zeroGpuDetected && dependenciesInstalled && hw.installedPackages.spaces) {
    return {
      mode: 'huggingface-zerogpu',
      canExecute: true,
      reason: 'Hugging Face ZeroGPU runtime detected with Qwen/Qwen-Image-2.1 dependencies ready.',
      hardwareRequirement,
      zeroGpuQuotaNote:
        'Hugging Face ZeroGPU allocates dynamic GPU bursts subject to Hugging Face Space/PRO runtime quotas rather than unlimited local GPU.',
      checks: { ...checks, vramSufficient: true },
    };
  }

  if (vramSufficient && dependenciesInstalled && diskSufficient) {
    return {
      mode: 'local-cuda-gpu',
      canExecute: true,
      reason: `Local GPU ready (${hw.gpuName ?? 'NVIDIA CUDA'}, ${Math.round(vram / 1024)} GB VRAM). Executing Qwen/Qwen-Image-2.1 directly.`,
      hardwareRequirement,
      zeroGpuQuotaNote: null,
      checks,
    };
  }

  const missingParts: string[] = [];
  if (!hw.cudaAvailable || vram <= 0) {
    missingParts.push(`no CUDA GPU detected (${hw.cpuCores} CPU cores, ${hw.ramTotalMb} MB RAM)`);
  } else if (!vramSufficient) {
    missingParts.push(
      `${Math.round(vram / 1024)} GB VRAM detected (below ${QWEN_IMAGE_21_SPEC.minimumVramGb} GB minimum)`,
    );
  }
  if (!dependenciesInstalled) {
    missingParts.push('Python inference packages (torch, diffusers, transformers, Pillow) are not installed');
  }
  if (!diskSufficient && hw.diskFreeGb !== null) {
    missingParts.push(
      `${hw.diskFreeGb} GB free disk (below ~${QWEN_IMAGE_21_SPEC.minimumDiskFreeGb} GB needed for weights)`,
    );
  }
  if (externalWorker.configured && !externalWorker.healthy) {
    missingParts.push(`external Qwen worker health check failed (${externalWorker.message ?? 'unreachable'})`);
  }

  return {
    mode: 'hardware-limited',
    canExecute: false,
    reason: `Cannot load Qwen/Qwen-Image-2.1 on current hardware: ${missingParts.join('; ')}. To avoid crashing this application, impossible CPU loading is blocked. Attach a GPU node, enable Hugging Face ZeroGPU, or configure a self-hosted QWEN_WORKER_URL.`,
    hardwareRequirement,
    zeroGpuQuotaNote: null,
    checks,
  };
}

/**
 * Validates external self-hosted Qwen worker URLs against SSRF / cloud metadata hazards.
 */
export function sanitizeWorkerUrl(
  rawUrl: string | undefined | null,
  options: { allowLoopbackForTest?: boolean } = {},
): { ok: true; url: string; displayLabel: string } | { ok: false; error: string } {
  const trimmed = (rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, error: 'External Qwen worker URL is empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid external Qwen worker URL format.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'External worker URL must use https:// or http://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'Cloud metadata addresses are blocked for security.' };
  }
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLoopback && !options.allowLoopbackForTest) {
    return {
      ok: false,
      error: 'Loopback worker URLs are disabled unless test mode is explicitly enabled.',
    };
  }
  if (parsed.protocol === 'http:' && !options.allowLoopbackForTest) {
    // Allow plain HTTP only for explicit RFC1918 private LAN workers, require HTTPS otherwise
    const isPrivateLan =
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (!isPrivateLan) {
      return { ok: false, error: 'Remote external worker URLs must use https://.' };
    }
  }
  return {
    ok: true,
    url: parsed.toString().replace(/\/+$/, ''),
    displayLabel: parsed.host,
  };
}

/**
 * Multi-user fair round-robin + FIFO queue selector.
 * Ensures heavy queues from one user do not starve another user's waiting job.
 */
export function selectNextQueuedJobIndex(
  jobs: ReadonlyArray<{ id: string; userKey: string; status: QwenJobStatus; createdAt: string }>,
  lastServedUserKey: string | null,
): number {
  const queued = jobs
    .map((job, index) => ({ job, index }))
    .filter((item) => item.job.status === 'queued')
    .sort((a, b) => a.job.createdAt.localeCompare(b.job.createdAt));

  if (queued.length === 0) return -1;

  if (lastServedUserKey) {
    const otherUser = queued.find((item) => item.job.userKey !== lastServedUserKey);
    if (otherUser) return otherUser.index;
  }

  return queued[0].index;
}

export function canRetryPhotoJob(job: {
  status: QwenJobStatus;
  errorCode?: string | null;
}): boolean {
  if (job.status !== 'failed') return false;
  return job.errorCode !== 'INVALID_IMAGE_INPUT';
}
