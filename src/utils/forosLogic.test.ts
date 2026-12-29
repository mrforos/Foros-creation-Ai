import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEffectiveSystemInstruction,
  buildLiveSearchPolicyDirective,
  calculateStorageSummary,
  classifyAttachmentFile,
  detectLiveSearchIntent,
  estimateTokensAndBytes,
  extractUrlsFromText,
  getModePresetConfig,
  getResponseLanguageDirective,
  normalizeAllocationsToTarget,
  parseWorkspaceBackupPayload,
  retrieveRelevantDatasetEntries,
  summarizeAccuracyResults,
  tokenizePreview,
  updateStorageSlot,
} from './forosLogic';
import type {
  DatasetEntry,
  ModelConfig,
  StorageAllocationItem,
  TestRunResult,
} from '../types/foros';

const baseAllocations: StorageAllocationItem[] = [
  {
    key: 'modelFiles',
    labelBn: 'AI Model files',
    labelEn: 'AI Model files',
    descriptionBn: 'বেস ওয়েট',
    descriptionEn: 'Base weights',
    gb: 40,
    color: '#1F447E',
  },
  {
    key: 'trainingDatasets',
    labelBn: 'Training datasets',
    labelEn: 'Training datasets',
    descriptionBn: 'ডেটাসেট',
    descriptionEn: 'Datasets',
    gb: 35,
    color: '#0A6C2F',
  },
  {
    key: 'tokenizerConfig',
    labelBn: 'Tokenizer ও configuration',
    labelEn: 'Tokenizer & configuration',
    descriptionBn: 'টোকেনাইজার',
    descriptionEn: 'Tokenizer',
    gb: 5,
    color: '#2B7A78',
  },
  {
    key: 'fineTuning',
    labelBn: 'Fine-tuning ও অন্যান্য',
    labelEn: 'Fine-tuning & others',
    descriptionBn: 'ফাইন-টিউনিং',
    descriptionEn: 'Fine-tuning',
    gb: 10,
    color: '#C27803',
  },
  {
    key: 'backups',
    labelBn: 'Backup ও version files',
    labelEn: 'Backup & version files',
    descriptionBn: 'ব্যাকআপ',
    descriptionEn: 'Backups',
    gb: 10,
    color: '#64748B',
  },
];

const baseConfig: ModelConfig = {
  modelName: 'Foros Creation AI',
  projectLabelBn: 'নিজস্ব AI প্রকল্প',
  projectLabelEn: 'Personal AI Project',
  ownerName: 'Foros',
  storageLimitGb: 100,
  quantization: 'Q4_K_M',
  contextWindow: 32768,
  tokenizerPreset: 'bpe-bn-en-128k',
  thinkingLevel: 'medium',
  responseStyle: 'balanced',
  strictFactualMode: true,
  citeDatasetSources: true,
  bilingualAutoDetect: true,
  systemInstruction: 'Be accurate and friendly.',
  customRules: 'Never invent data.',
  specialTokens: ['<|system|>', '<|user|>', '<|assistant|>'],
};

const sampleDatasets: DatasetEntry[] = [
  {
    id: 'ds-1',
    title: 'Foros Identity',
    category: 'identity',
    prompt: 'Foros Creation AI এর মোট স্টোরেজ কত?',
    expectedResponse: 'Foros Creation AI এর লক্ষ্য স্টোরেজ ক্যাপাসিটি 100 GB।',
    tags: ['identity', 'storage', '100gb'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-2',
    title: 'Python Guide',
    category: 'coding',
    prompt: 'How to sort a list in Python?',
    expectedResponse: 'Use sorted(items) for a new list or items.sort() in place.',
    tags: ['python', 'sorting'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-3',
    title: 'Inactive Draft',
    category: 'custom',
    prompt: 'Draft hidden rule',
    expectedResponse: 'Should not be injected.',
    tags: ['draft'],
    active: false,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
];

test('calculateStorageSummary verifies exact 100 GB blueprint sum', () => {
  const summary = calculateStorageSummary(baseAllocations, 100);
  assert.equal(summary.totalGb, 100);
  assert.equal(summary.remainingGb, 0);
  assert.equal(summary.isExactLimit, true);
  assert.equal(summary.isOverLimit, false);
  assert.equal(summary.segments.length, 5);
  assert.equal(summary.segments[0].percentage, 40);
  assert.equal(summary.segments[1].percentage, 35);
});

test('updateStorageSlot flags over-budget allocations and normalizeAllocationsToTarget rebalances to 100 GB', () => {
  const overAllocated = updateStorageSlot(baseAllocations, 'modelFiles', 55, 100);
  const overSummary = calculateStorageSummary(overAllocated, 100);
  assert.equal(overSummary.totalGb, 115);
  assert.equal(overSummary.isOverLimit, true);
  assert.equal(overSummary.remainingGb, -15);

  const normalized = normalizeAllocationsToTarget(overAllocated, 100);
  const normSummary = calculateStorageSummary(normalized, 100);
  assert.equal(normSummary.totalGb, 100);
  assert.equal(normSummary.isExactLimit, true);
});

test('estimateTokensAndBytes handles Bengali and English mixed text accurately', () => {
  const analysis = estimateTokensAndBytes('Foros Creation AI — নিজস্ব AI প্রকল্প');
  assert.ok(analysis.bengaliChars > 0);
  assert.ok(analysis.latinChars > 0);
  assert.ok(analysis.estimatedTokens > 0);
  assert.ok(analysis.utf8Bytes > analysis.characters);

  const tokens = tokenizePreview('Foros AI বাংলা টেস্ট 100');
  assert.ok(tokens.length >= 4);
});

test('retrieveRelevantDatasetEntries prioritizes matching active entries and skips inactive ones', () => {
  const bnMatch = retrieveRelevantDatasetEntries('Foros Creation AI স্টোরেজ কত GB?', sampleDatasets);
  assert.equal(bnMatch[0]?.id, 'ds-1');

  const codeMatch = retrieveRelevantDatasetEntries('sort a list in Python', sampleDatasets);
  assert.equal(codeMatch[0]?.id, 'ds-2');

  const inactiveMatch = retrieveRelevantDatasetEntries('Draft hidden rule', sampleDatasets);
  assert.equal(inactiveMatch.some((item) => item.id === 'ds-3'), false);
});

test('buildEffectiveSystemInstruction includes blueprint values, rules, and matched dataset facts', () => {
  const instruction = buildEffectiveSystemInstruction(baseConfig, baseAllocations, [sampleDatasets[0]]);
  assert.ok(instruction.includes('Foros Creation AI'));
  assert.ok(instruction.includes('AI Model files: 40 GB'));
  assert.ok(instruction.includes('Training datasets: 35 GB'));
  assert.ok(instruction.includes('Never invent data.'));
  assert.ok(instruction.includes('Foros Identity'));
});

test('summarizeAccuracyResults aggregates only the latest run per test case', () => {
  const results: TestRunResult[] = [
    {
      id: 'r1',
      testCaseId: 'tc-1',
      testName: 'Identity',
      prompt: 'p1',
      response: 'old',
      accuracyScore: 50,
      groundednessScore: 50,
      clarityScore: 60,
      verdict: 'fail',
      feedback: 'old',
      matchedCriteria: [],
      missingCriteria: [],
      latencyMs: 900,
      estimatedTokens: 40,
      ranAt: '2026-12-28T10:00:00.000Z',
    },
    {
      id: 'r2',
      testCaseId: 'tc-1',
      testName: 'Identity',
      prompt: 'p1',
      response: 'new',
      accuracyScore: 95,
      groundednessScore: 92,
      clarityScore: 96,
      verdict: 'pass',
      feedback: 'accurate',
      matchedCriteria: ['100 GB'],
      missingCriteria: [],
      latencyMs: 500,
      estimatedTokens: 45,
      ranAt: '2026-12-29T10:00:00.000Z',
    },
    {
      id: 'r3',
      testCaseId: 'tc-2',
      testName: 'Math',
      prompt: 'p2',
      response: 'ok',
      accuracyScore: 75,
      groundednessScore: 80,
      clarityScore: 80,
      verdict: 'partial',
      feedback: 'good',
      matchedCriteria: [],
      missingCriteria: ['unit'],
      latencyMs: 700,
      estimatedTokens: 30,
      ranAt: '2026-12-29T10:05:00.000Z',
    },
  ];

  const summary = summarizeAccuracyResults(results);
  assert.equal(summary.totalRuns, 3);
  assert.equal(summary.latestPerTestCount, 2);
  assert.equal(summary.averageAccuracy, 85);
  assert.equal(summary.passCount, 1);
  assert.equal(summary.partialCount, 1);
  assert.equal(summary.failCount, 0);
  assert.equal(summary.passRate, 50);
  assert.equal(summary.averageLatencyMs, 600);
});

test('parseWorkspaceBackupPayload validates valid and malformed backup payloads', () => {
  const validJson = JSON.stringify({
    versionLabel: 'v1.0',
    payload: {
      modelConfig: baseConfig,
      storageAllocations: baseAllocations,
      datasets: sampleDatasets,
      testCases: [],
    },
  });
  const okRes = parseWorkspaceBackupPayload(validJson);
  assert.equal(okRes.ok, true);

  const badRes = parseWorkspaceBackupPayload('{"foo":"bar"}');
  assert.equal(badRes.ok, false);

  const syntaxErr = parseWorkspaceBackupPayload('not-json');
  assert.equal(syntaxErr.ok, false);
});

test('getModePresetConfig and getResponseLanguageDirective drive multi-type and multi-language behavior', () => {
  const searchPreset = getModePresetConfig('search');
  assert.equal(searchPreset.enableWebSearch, true);

  const codePreset = getModePresetConfig('code');
  assert.equal(codePreset.recommendedThinking, 'high');

  const hiDirective = getResponseLanguageDirective('hi');
  assert.ok(hiDirective.includes('Hindi'));

  const arInstruction = buildEffectiveSystemInstruction(baseConfig, baseAllocations, [], {
    mode: 'translate',
    responseLanguage: 'ar',
  });
  assert.ok(arInstruction.includes('Translator'));
  assert.ok(arInstruction.includes('Arabic'));
});

test('classifyAttachmentFile accepts valid images, PDFs, and text files and rejects oversized or unsupported files', () => {
  assert.deepEqual(classifyAttachmentFile('photo.png', 'image/png', 1024), {
    ok: true,
    kind: 'image',
    normalizedMime: 'image/png',
  });
  assert.deepEqual(classifyAttachmentFile('notes.pdf', 'application/pdf', 2048), {
    ok: true,
    kind: 'document',
    normalizedMime: 'application/pdf',
  });
  assert.deepEqual(classifyAttachmentFile('script.py', '', 512), {
    ok: true,
    kind: 'text',
    normalizedMime: 'text/plain',
  });

  const tooBig = classifyAttachmentFile('huge.png', 'image/png', 10 * 1024 * 1024);
  assert.equal(tooBig.ok, false);

  const badType = classifyAttachmentFile('program.exe', 'application/x-msdownload', 100);
  assert.equal(badType.ok, false);
});

test('extractUrlsFromText finds deduplicated http/https URLs', () => {
  const urls = extractUrlsFromText('Check https://example.com and https://example.com and http://foo.org/test');
  assert.deepEqual(urls, ['https://example.com', 'http://foo.org/test']);
});

test('detectLiveSearchIntent triggers on current info prompts and skips timeless general questions', () => {
  assert.equal(detectLiveSearchIntent('আজকের প্রধান খবর কী?'), true);
  assert.equal(detectLiveSearchIntent('বর্তমান ডলার রেট কত?'), true);
  assert.equal(detectLiveSearchIntent('What is the latest weather in Dhaka today?'), true);
  assert.equal(detectLiveSearchIntent('Current Bitcoin price right now'), true);

  // Timeless questions must not force web search (Rule 7)
  assert.equal(detectLiveSearchIntent('একটি TypeScript ফাংশন লিখো যা গড় বের করে'), false);
  assert.equal(detectLiveSearchIntent('Write a Python email validator function'), false);
  assert.equal(detectLiveSearchIntent('Foros Creation AI এর 100 GB স্টোরেজ বণ্টন কী?'), false);
  assert.equal(detectLiveSearchIntent('আমার মডেলটি কেমন তৈরি হয়েছে? এখন কি ব্যবহার করব?'), false);
  assert.equal(detectLiveSearchIntent('একটি সুন্দর গল্প জেনারেট করে দাও'), false);
  assert.equal(detectLiveSearchIntent('বাদাম খাওয়ার উপকারিতা কী?'), false);
});

test('buildLiveSearchPolicyDirective encodes all 7 live internet search rules and timestamp', () => {
  const directive = buildLiveSearchPolicyDirective({
    liveSearchActive: true,
    retrievedAtFormatted: '29 Dec 2026, 06:00 PM',
  });
  assert.ok(directive.includes('Source URLs'));
  assert.ok(directive.includes('date and time'));
  assert.ok(directive.includes('Never fabricate'));
  assert.ok(directive.includes('NOT required for general timeless questions'));
  assert.ok(directive.includes('29 Dec 2026, 06:00 PM'));
});
