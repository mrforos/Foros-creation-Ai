import type {
  ChatMode,
  DatasetEntry,
  ModelConfig,
  ResponseLanguage,
  StorageAllocationItem,
  StorageSlotKey,
  TestCaseItem,
  TestRunResult,
  ThinkingLevel,
  WorkspaceBackupSnapshot,
} from '../types/foros';

export const TARGET_STORAGE_GB = 100;

export const SUPPORTED_RESPONSE_LANGUAGES: Array<{
  code: ResponseLanguage;
  labelBn: string;
  labelEn: string;
  nativeName: string;
  bcp47: string;
}> = [
  { code: 'auto', labelBn: 'অটো-ডিটেক্ট (সব ভাষা)', labelEn: 'Auto-detect', nativeName: 'Auto', bcp47: 'bn-BD' },
  { code: 'bn', labelBn: 'বাংলা', labelEn: 'Bengali', nativeName: 'বাংলা', bcp47: 'bn-BD' },
  { code: 'en', labelBn: 'ইংরেজি', labelEn: 'English', nativeName: 'English', bcp47: 'en-US' },
  { code: 'hi', labelBn: 'হিন্দি', labelEn: 'Hindi', nativeName: 'हिन्दी', bcp47: 'hi-IN' },
  { code: 'ar', labelBn: 'আরবি', labelEn: 'Arabic', nativeName: 'العربية', bcp47: 'ar-SA' },
  { code: 'ur', labelBn: 'উর্দু', labelEn: 'Urdu', nativeName: 'اردو', bcp47: 'ur-PK' },
  { code: 'es', labelBn: 'স্প্যানিশ', labelEn: 'Spanish', nativeName: 'Español', bcp47: 'es-ES' },
  { code: 'fr', labelBn: 'ফরাসি', labelEn: 'French', nativeName: 'Français', bcp47: 'fr-FR' },
  { code: 'de', labelBn: 'জার্মান', labelEn: 'German', nativeName: 'Deutsch', bcp47: 'de-DE' },
  { code: 'zh', labelBn: 'চাইনিজ', labelEn: 'Chinese', nativeName: '中文', bcp47: 'zh-CN' },
  { code: 'ja', labelBn: 'জাপানি', labelEn: 'Japanese', nativeName: '日本語', bcp47: 'ja-JP' },
  { code: 'ko', labelBn: 'কোরিয়ান', labelEn: 'Korean', nativeName: '한국어', bcp47: 'ko-KR' },
];

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
]);

export const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.html',
  '.css',
  '.xml',
  '.yaml',
  '.yml',
]);

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB inline cap

export function getModePresetConfig(mode: ChatMode): {
  systemDirective: string;
  enableWebSearch: boolean;
  recommendedThinking: ThinkingLevel;
} {
  switch (mode) {
    case 'search':
      return {
        systemDirective:
          'Active mode: Live Web Search & Research. Use up-to-date grounded search results when answering current events, facts, prices, or recent updates. Synthesize clearly and remain honest about uncertainty.',
        enableWebSearch: true,
        recommendedThinking: 'medium',
      };
    case 'code':
      return {
        systemDirective:
          'Active mode: Senior Software Engineer. Write clean, modular, secure, production-ready code with clear explanations, edge-case handling, and concise usage examples inside fenced code blocks.',
        enableWebSearch: false,
        recommendedThinking: 'high',
      };
    case 'translate':
      return {
        systemDirective:
          'Active mode: Expert Multilingual Translator. Translate accurately while preserving meaning, nuance, natural idioms, formatting, and respectful tone. Mention subtle alternatives briefly only when useful.',
        enableWebSearch: false,
        recommendedThinking: 'low',
      };
    case 'summarize':
      return {
        systemDirective:
          'Active mode: Document & Text Summarizer. Deliver a crisp executive overview first, followed by concise key bullet points, numbers/dates mentioned, and actionable takeaways. Do not add facts not present in the source.',
        enableWebSearch: false,
        recommendedThinking: 'medium',
      };
    case 'reasoning':
      return {
        systemDirective:
          'Active mode: Deep Math & Logical Reasoning. Break down the problem step by step, verify every calculation and assumption independently, and state the final verified answer clearly.',
        enableWebSearch: false,
        recommendedThinking: 'high',
      };
    case 'creative':
      return {
        systemDirective:
          'Active mode: Creative Writing & Communication. Craft engaging, natural, audience-ready writing (emails, scripts, stories, marketing copy, posts) tailored to the requested tone and length.',
        enableWebSearch: false,
        recommendedThinking: 'medium',
      };
    case 'general':
    default:
      return {
        systemDirective:
          'Active mode: All-purpose Smart Assistant. Adapt seamlessly across Q&A, coding, writing, translation, documents, vision, and everyday help.',
        enableWebSearch: false,
        recommendedThinking: 'medium',
      };
  }
}

export function getResponseLanguageDirective(lang: ResponseLanguage): string {
  if (lang === 'auto') {
    return 'Language rule: Automatically detect and reply in the exact language of the user prompt (supporting Bengali, English, Hindi, Arabic, Urdu, Spanish, French, German, Chinese, Japanese, Korean, and all world languages fluently).';
  }
  const found = SUPPORTED_RESPONSE_LANGUAGES.find((item) => item.code === lang);
  const label = found ? `${found.labelEn} (${found.nativeName})` : lang;
  return `Language rule: Always write your reply clearly and naturally in ${label}, even if the prompt or uploaded document is in another language (keep code snippets, URLs, and proper technical identifiers intact).`;
}

export function classifyAttachmentFile(
  fileName: string,
  mimeType: string,
  sizeBytes: number,
): { ok: true; kind: 'image' | 'document' | 'text'; normalizedMime: string } | { ok: false; error: string } {
  if (sizeBytes > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: `"${fileName}" exceeds the 5 MB limit.` };
  }
  const lowerMime = (mimeType || '').toLowerCase();
  if (ALLOWED_IMAGE_MIME_TYPES.has(lowerMime)) {
    return { ok: true, kind: 'image', normalizedMime: lowerMime };
  }
  if (ALLOWED_DOCUMENT_MIME_TYPES.has(lowerMime) || fileName.toLowerCase().endsWith('.pdf')) {
    return { ok: true, kind: 'document', normalizedMime: 'application/pdf' };
  }
  const extIndex = fileName.lastIndexOf('.');
  const ext = extIndex >= 0 ? fileName.slice(extIndex).toLowerCase() : '';
  if (lowerMime.startsWith('text/') || lowerMime === 'application/json' || ALLOWED_TEXT_EXTENSIONS.has(ext)) {
    return { ok: true, kind: 'text', normalizedMime: lowerMime || 'text/plain' };
  }
  return {
    ok: false,
    error: `Unsupported file type for "${fileName}". Use PNG/JPG/WebP, PDF, or text/code files.`,
  };
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s)>"']+/gi) ?? [];
  return Array.from(new Set(matches)).slice(0, 5);
}

const LIVE_SEARCH_BENGALI_PATTERN =
  /(?:^|[\s,।?!:;'"()[\]{}-])(আজ|আজকে|আজকের|সর্বশেষ|লেটেস্ট|তাজা\s*খবর|নতুন\s*খবর|ব্রেকিং|খবর|সংবাদ|লাইভ|আবহাওয়া|আবহাওয়া|বৃষ্টিপাত|তাপমাত্রা|ডলার\s*রেট|টাকার\s*রেট|সোনার\s*দাম|বাজার\s*দর|শেয়ার\s*বাজার|শেয়ার\s*বাজার|ক্রিপ্টো|বিটকয়েন|ম্যাচের\s*স্কোর|লাইভ\s*স্কোর|খেলার\s*খবর|গতকাল|এই\s*সপ্তাহে|এই\s*মাসে|এই\s*বছরে|বর্তমান\s*(?:দাম|মূল্য|রেট|খবর|সংবাদ|তাপমাত্রা|আবহাওয়া|আবহাওয়া|অবস্থা|প্রধানমন্ত্রী|রাষ্ট্রপতি|স্কোর|ফলাফল|সময়|সময়|তারিখ)|(?:দাম|মূল্য|রেট|স্কোর)\s*(?:কত|জানাও|বলো|দেখাও)|(?:আজ|আজকে|এখন)\s*(?:কত|কী|কি|কেমন)\s*(?:আবহাওয়া|আবহাওয়া|তাপমাত্রা|দাম|রেট|খবর|স্কোর|সময়|সময়))(?=$|[\s,।?!:;'"()[\]{}-])/i;

const LIVE_SEARCH_ENGLISH_PATTERN =
  /\b(today|today's|current|currently|latest|recent|recently|live|breaking|news|weather|forecast|temperature|price|prices|cost|stock|stocks|crypto|bitcoin|exchange\s*rate|usd\s*to\s*bdt|score|scores|match|result|results|standings|election|this\s*week|this\s*month|this\s*year|yesterday|right\s*now|up[- ]to[- ]date|who\s*won|what\s*happened|release\s*date)\b/i;

const TIMELESS_EXCLUSION_PATTERN =
  /\b(typescript|javascript|python|react|css|html|sql|regex|algorithm|syntax|write\s+a\s+function|unit\s+test|email\s+template)\b/i;

/**
 * Determines whether a prompt asks for current/real-time internet facts (Rules 1 & 7).
 * General timeless questions (coding, math, writing, blueprint info) do not force web search.
 */
export function detectLiveSearchIntent(prompt: string): boolean {
  const text = (prompt ?? '').trim();
  if (!text) return false;

  const hasLiveSignal =
    LIVE_SEARCH_BENGALI_PATTERN.test(text) || LIVE_SEARCH_ENGLISH_PATTERN.test(text);
  if (!hasLiveSignal) return false;

  // Avoid forcing search on pure coding/template prompts that merely contain words like "current" or "price"
  if (
    TIMELESS_EXCLUSION_PATTERN.test(text) &&
    !/(news|latest|today|weather|আজ|আজকের|সর্বশেষ|খবর|আবহাওয়া|আবহাওয়া)/i.test(text)
  ) {
    return false;
  }

  return true;
}

export function buildLiveSearchPolicyDirective(options?: {
  liveSearchActive?: boolean;
  retrievedAtFormatted?: string;
}): string {
  const baseRules = [
    'Live Internet Search Rules (Strict Policy):',
    '1. When the user asks for current, latest, real-time, or time-sensitive information, use Live Web Search.',
    '2. Ground answers in verified information collected from the live internet search results.',
    '3. Include reliable Source URLs alongside factual claims whenever web search results are used.',
    '4. Explicitly mention the date and time of the retrieved information.',
    '5. If live internet search is unavailable or fails, clearly inform the user that live connection/search is unavailable.',
    '6. Never fabricate, guess, or invent live/current facts when you do not have verified search results.',
    '7. Live web search is NOT required for general timeless questions (math, coding, grammar, definitions, creative writing).',
  ];

  if (options?.liveSearchActive) {
    baseRules.push(
      `Live search status for this turn: ENABLED.${
        options.retrievedAtFormatted
          ? ` Current date & time: ${options.retrievedAtFormatted}. State this date/time clearly in your response and attach reliable Source URLs from the search results.`
          : ''
      }`,
    );
  }

  return baseRules.join('\n');
}

export interface TokenAnalysis {
  characters: number;
  words: number;
  estimatedTokens: number;
  utf8Bytes: number;
  bengaliChars: number;
  latinChars: number;
}

export interface StorageSummary {
  totalGb: number;
  remainingGb: number;
  isExactLimit: boolean;
  isOverLimit: boolean;
  segments: Array<{
    key: StorageSlotKey;
    gb: number;
    percentage: number;
    color: string;
  }>;
}

export interface AccuracySummary {
  totalRuns: number;
  latestPerTestCount: number;
  averageAccuracy: number;
  averageGroundedness: number;
  averageClarity: number;
  averageLatencyMs: number;
  passCount: number;
  partialCount: number;
  failCount: number;
  passRate: number;
}

/**
 * Estimates total tokens across mixed Bengali and English text.
 * Bengali Unicode glyphs generally take more subword pieces than plain ASCII words,
 * so we combine word and script-aware character ratios for realistic planning.
 */
export function estimateTokensAndBytes(text: string): TokenAnalysis {
  const normalized = text ?? '';
  const characters = normalized.length;
  const trimmed = normalized.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;

  let bengaliChars = 0;
  let latinChars = 0;
  let utf8Bytes = 0;

  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x7f) utf8Bytes += 1;
    else if (code <= 0x7ff) utf8Bytes += 2;
    else if (code <= 0xffff) utf8Bytes += 3;
    else utf8Bytes += 4;

    if (code >= 0x0980 && code <= 0x09ff) {
      bengaliChars += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latinChars += 1;
    }
  }

  const otherChars = Math.max(0, characters - bengaliChars - latinChars);
  const rawEstimate = bengaliChars / 2.2 + latinChars / 3.8 + otherChars / 3.0;
  const estimatedTokens = trimmed ? Math.max(1, Math.round(rawEstimate)) : 0;

  return {
    characters,
    words,
    estimatedTokens,
    utf8Bytes,
    bengaliChars,
    latinChars,
  };
}

/**
 * Splits text into lightweight visual token previews for the tokenizer playground.
 */
export function tokenizePreview(text: string, maxTokens = 48): string[] {
  if (!text.trim()) return [];
  const pieces = text.match(/[\u0980-\u09FF]{1,5}|[A-Za-z]{1,6}|[0-9]{1,4}|[^\s\w\u0980-\u09FF]+|\s+/g) ?? [];
  return pieces
    .filter((piece) => !/^\s+$/.test(piece))
    .slice(0, maxTokens);
}

/**
 * Computes total allocated storage, remaining headroom, and bar percentages against the 100 GB target.
 */
export function calculateStorageSummary(
  allocations: StorageAllocationItem[],
  limitGb = TARGET_STORAGE_GB,
): StorageSummary {
  const safeLimit = Math.max(1, limitGb);
  const totalGb = Number(
    allocations.reduce((sum, item) => sum + Math.max(0, Number.isFinite(item.gb) ? item.gb : 0), 0).toFixed(1),
  );
  const remainingGb = Number((safeLimit - totalGb).toFixed(1));
  const divisor = Math.max(safeLimit, totalGb, 1);

  return {
    totalGb,
    remainingGb,
    isExactLimit: Math.abs(remainingGb) < 0.01,
    isOverLimit: totalGb > safeLimit + 0.01,
    segments: allocations.map((item) => {
      const clampedGb = Math.max(0, Number.isFinite(item.gb) ? item.gb : 0);
      return {
        key: item.key,
        gb: clampedGb,
        percentage: Number(((clampedGb / divisor) * 100).toFixed(2)),
        color: item.color,
      };
    }),
  };
}

/**
 * Updates one storage allocation slot while clamping to valid bounds (0..limitGb).
 */
export function updateStorageSlot(
  allocations: StorageAllocationItem[],
  key: StorageSlotKey,
  nextGb: number,
  limitGb = TARGET_STORAGE_GB,
): StorageAllocationItem[] {
  const clamped = Math.max(0, Math.min(limitGb, Math.round(Number.isFinite(nextGb) ? nextGb : 0)));
  return allocations.map((item) => (item.key === key ? { ...item, gb: clamped } : item));
}

/**
 * Rebalances allocations proportionally so their sum equals exactly the 100 GB target.
 */
export function normalizeAllocationsToTarget(
  allocations: StorageAllocationItem[],
  limitGb = TARGET_STORAGE_GB,
): StorageAllocationItem[] {
  if (allocations.length === 0) return [];
  const currentTotal = allocations.reduce((sum, item) => sum + Math.max(0, item.gb), 0);
  if (currentTotal <= 0) {
    const share = Math.floor(limitGb / allocations.length);
    return allocations.map((item, idx) => ({
      ...item,
      gb: idx === 0 ? limitGb - share * (allocations.length - 1) : share,
    }));
  }

  const scaled = allocations.map((item) => {
    const exact = (Math.max(0, item.gb) / currentTotal) * limitGb;
    return {
      key: item.key,
      floor: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });

  let remaining = limitGb - scaled.reduce((sum, item) => sum + item.floor, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  let i = 0;
  while (remaining > 0 && byRemainder.length > 0) {
    byRemainder[i % byRemainder.length].floor += 1;
    remaining -= 1;
    i += 1;
  }

  const finalMap = new Map(byRemainder.map((entry) => [entry.key, entry.floor]));
  return allocations.map((item) => ({
    ...item,
    gb: finalMap.get(item.key) ?? 0,
  }));
}

function extractSearchTerms(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[?!.,;:()[\]{}"'`।—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const stopWords = new Set([
    'the', 'is', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'and', 'or', 'what', 'how', 'who', 'why',
    'কী', 'কি', 'এর', 'ও', 'এবং', 'বা', 'হয়', 'হয়', 'কে', 'কোন', 'আমার', 'তুমি', 'আপনি', 'দাও', 'করো',
  ]);

  return Array.from(
    new Set(cleaned.split(' ').filter((token) => token.length >= 2 && !stopWords.has(token))),
  );
}

/**
 * Selects the most relevant active training dataset entries to ground a user prompt.
 */
export function retrieveRelevantDatasetEntries(
  query: string,
  datasets: DatasetEntry[],
  limit = 4,
): DatasetEntry[] {
  const active = datasets.filter((entry) => entry.active);
  if (active.length === 0) return [];

  const queryTerms = extractSearchTerms(query);
  const normalizedQuery = query.toLowerCase().trim();

  const scored = active.map((entry) => {
    const haystack = `${entry.title} ${entry.prompt} ${entry.expectedResponse} ${entry.tags.join(' ')} ${entry.category}`.toLowerCase();
    let score = 0;

    if (normalizedQuery && entry.prompt.toLowerCase().includes(normalizedQuery)) {
      score += 8;
    }

    for (const term of queryTerms) {
      if (entry.title.toLowerCase().includes(term)) score += 3;
      else if (entry.prompt.toLowerCase().includes(term)) score += 2.5;
      else if (entry.tags.some((t) => t.toLowerCase().includes(term))) score += 2;
      else if (haystack.includes(term)) score += 1;
    }

    // Always gently favor identity knowledge when the user mentions Foros / model / storage.
    if (
      entry.category === 'identity' &&
      /(foros|model|মডেল|100|gb|স্টোরেজ|storage|নাম|name|owner|তৈরি)/i.test(query)
    ) {
      score += 3;
    }

    return { entry, score };
  });

  const matched = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.entry);

  return matched;
}

/**
 * Builds a clean, high-accuracy system instruction combining model settings and grounded dataset entries.
 */
export function buildEffectiveSystemInstruction(
  config: ModelConfig,
  storageAllocations: StorageAllocationItem[],
  matchedEntries: DatasetEntry[],
  options?: {
    mode?: ChatMode;
    responseLanguage?: ResponseLanguage;
    liveSearchActive?: boolean;
    retrievedAtFormatted?: string;
  },
): string {
  const styleGuide: Record<ModelConfig['responseStyle'], string> = {
    concise: 'Respond concisely and directly with zero filler while preserving complete factual accuracy.',
    balanced: 'Respond clearly and thoroughly with well-structured paragraphs or brief bullet points when helpful.',
    detailed: 'Provide a comprehensive, step-by-step explanation covering nuances, edge cases, and concrete examples.',
    structured: 'Organize the answer using clear headings, concise bullet points, and a short summary takeaway.',
  };

  const storageLines = storageAllocations
    .map((item) => `- ${item.labelEn}: ${item.gb} GB`)
    .join('\n');

  const mode = options?.mode ?? 'general';
  const modePreset = getModePresetConfig(mode);
  const effectiveLanguage: ResponseLanguage =
    options?.responseLanguage ??
    config.defaultResponseLanguage ??
    (config.bilingualAutoDetect ? 'auto' : 'bn');

  const blocks: string[] = [
    `You are "${config.modelName}" (project: ${config.projectLabelEn} / ${config.projectLabelBn}), a versatile, user-friendly, multimodal, multilingual AI assistant designed with a ${config.storageLimitGb} GB storage architecture.`,
    config.ownerName ? `Model Owner / Creator: ${config.ownerName}.` : '',
    `Active Architecture Blueprint (${config.storageLimitGb} GB total):\n${storageLines}`,
    `Quantization: ${config.quantization} | Context Window: ${config.contextWindow.toLocaleString()} tokens | Tokenizer: ${config.tokenizerPreset}.`,
    modePreset.systemDirective,
    config.systemInstruction.trim(),
    styleGuide[config.responseStyle],
    getResponseLanguageDirective(effectiveLanguage),
    buildLiveSearchPolicyDirective({
      liveSearchActive: options?.liveSearchActive ?? modePreset.enableWebSearch,
      retrievedAtFormatted: options?.retrievedAtFormatted,
    }),
    config.strictFactualMode
      ? 'Accuracy guardrail: Double-check all facts, calculations, and code before answering. Never fabricate statistics, citations, or fake capabilities. If any information is uncertain or missing, explicitly state what is uncertain and ask a clarifying question.'
      : '',
    config.customRules.trim() ? `Additional user rules:\n${config.customRules.trim()}` : '',
  ];

  if (matchedEntries.length > 0) {
    const knowledgeText = matchedEntries
      .map(
        (entry, index) =>
          `[Dataset #${index + 1}: ${entry.title}]\nQ: ${entry.prompt}\nVerified Answer: ${entry.expectedResponse}`,
      )
      .join('\n\n');
    blocks.push(
      `Grounded Training Dataset Knowledge (prioritize these verified facts whenever relevant):\n${knowledgeText}`,
    );
    if (config.citeDatasetSources) {
      blocks.push(
        'When your answer directly uses a fact from a Grounded Training Dataset entry above, briefly mention its dataset title naturally at the end.',
      );
    }
  }

  return blocks.filter(Boolean).join('\n\n');
}

/**
 * Summarizes accuracy test performance using the latest run per test case.
 */
export function summarizeAccuracyResults(results: TestRunResult[]): AccuracySummary {
  if (results.length === 0) {
    return {
      totalRuns: 0,
      latestPerTestCount: 0,
      averageAccuracy: 0,
      averageGroundedness: 0,
      averageClarity: 0,
      averageLatencyMs: 0,
      passCount: 0,
      partialCount: 0,
      failCount: 0,
      passRate: 0,
    };
  }

  const latestByCase = new Map<string, TestRunResult>();
  for (const result of results) {
    const existing = latestByCase.get(result.testCaseId);
    if (!existing || new Date(result.ranAt).getTime() >= new Date(existing.ranAt).getTime()) {
      latestByCase.set(result.testCaseId, result);
    }
  }

  const latest = Array.from(latestByCase.values());
  const count = latest.length;
  const sum = (picker: (item: TestRunResult) => number) =>
    latest.reduce((acc, item) => acc + picker(item), 0);

  const passCount = latest.filter((r) => r.verdict === 'pass').length;
  const partialCount = latest.filter((r) => r.verdict === 'partial').length;
  const failCount = latest.filter((r) => r.verdict === 'fail').length;

  return {
    totalRuns: results.length,
    latestPerTestCount: count,
    averageAccuracy: Math.round(sum((r) => r.accuracyScore) / count),
    averageGroundedness: Math.round(sum((r) => r.groundednessScore) / count),
    averageClarity: Math.round(sum((r) => r.clarityScore) / count),
    averageLatencyMs: Math.round(sum((r) => r.latencyMs) / count),
    passCount,
    partialCount,
    failCount,
    passRate: Math.round((passCount / count) * 100),
  };
}

/**
 * Estimates serialized JSONL size of training datasets for storage planning display.
 */
export function calculateDatasetStats(datasets: DatasetEntry[]): {
  totalEntries: number;
  activeEntries: number;
  totalTokens: number;
  totalBytes: number;
} {
  let activeEntries = 0;
  let totalTokens = 0;
  let totalBytes = 0;

  for (const entry of datasets) {
    if (entry.active) activeEntries += 1;
    const jsonlLine = JSON.stringify({
      messages: [
        { role: 'user', content: entry.prompt },
        { role: 'assistant', content: entry.expectedResponse },
      ],
    });
    const stats = estimateTokensAndBytes(jsonlLine);
    totalTokens += stats.estimatedTokens;
    totalBytes += stats.utf8Bytes;
  }

  return {
    totalEntries: datasets.length,
    activeEntries,
    totalTokens,
    totalBytes,
  };
}

export function formatBytesReadable(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function generateJsonlExport(datasets: DatasetEntry[]): string {
  return datasets
    .filter((entry) => entry.active)
    .map((entry) =>
      JSON.stringify({
        id: entry.id,
        category: entry.category,
        messages: [
          { role: 'user', content: entry.prompt },
          { role: 'assistant', content: entry.expectedResponse },
        ],
      }),
    )
    .join('\n');
}

/**
 * Safely validates an imported workspace backup payload.
 */
export function parseWorkspaceBackupPayload(
  rawJson: string,
): { ok: true; payload: WorkspaceBackupSnapshot['payload'] } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const candidate = (parsed.payload && typeof parsed.payload === 'object'
      ? parsed.payload
      : parsed) as Record<string, unknown>;

    if (!candidate.modelConfig || typeof candidate.modelConfig !== 'object') {
      return { ok: false, error: 'Missing modelConfig object in backup JSON.' };
    }
    if (!Array.isArray(candidate.storageAllocations) || candidate.storageAllocations.length === 0) {
      return { ok: false, error: 'Missing storageAllocations array in backup JSON.' };
    }
    if (!Array.isArray(candidate.datasets)) {
      return { ok: false, error: 'Missing datasets array in backup JSON.' };
    }
    if (!Array.isArray(candidate.testCases)) {
      return { ok: false, error: 'Missing testCases array in backup JSON.' };
    }

    return {
      ok: true,
      payload: {
        modelConfig: candidate.modelConfig as ModelConfig,
        storageAllocations: candidate.storageAllocations as StorageAllocationItem[],
        datasets: candidate.datasets as DatasetEntry[],
        testCases: candidate.testCases as TestCaseItem[],
      },
    };
  } catch {
    return { ok: false, error: 'Invalid JSON file. Please select a valid Foros Creation AI backup.' };
  }
}

export function createThreadTitleFromPrompt(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean;
}
