import type {
  DatasetEntry,
  ModelConfig,
  StorageAllocationItem,
  TestCaseItem,
  WorkspaceBackupSnapshot,
  WorkspaceState,
} from '../types/foros';

export const INITIAL_STORAGE_ALLOCATIONS: StorageAllocationItem[] = [
  {
    key: 'modelFiles',
    labelBn: 'AI Model files',
    labelEn: 'AI Model files',
    descriptionBn: 'বেস মডেল ওয়েট, কোয়ান্টাইজড চেকপয়েন্ট ও LoRA অ্যাডাপ্টার',
    descriptionEn: 'Base model weights, quantized checkpoints, and LoRA adapters',
    gb: 40,
    color: '#1F447E',
  },
  {
    key: 'trainingDatasets',
    labelBn: 'Training datasets',
    labelEn: 'Training datasets',
    descriptionBn: 'বাংলা ও ইংরেজি প্রশ্নোত্তর, নির্ভুল তথ্য ও ডোমেইন করপাস',
    descriptionEn: 'Curated Bengali & English Q&A pairs, facts, and domain corpus',
    gb: 35,
    color: '#0A6C2F',
  },
  {
    key: 'tokenizerConfig',
    labelBn: 'Tokenizer ও configuration',
    labelEn: 'Tokenizer & configuration',
    descriptionBn: 'ভোকাবুলারি ফাইল, স্পেশাল টোকেন ও সিস্টেম কনফিগারেশন',
    descriptionEn: 'Vocabulary files, special tokens, and model configuration',
    gb: 5,
    color: '#2B7A78',
  },
  {
    key: 'fineTuning',
    labelBn: 'Fine-tuning ও অন্যান্য',
    labelEn: 'Fine-tuning & others',
    descriptionBn: 'ফাইন-টিউনিং লগ, প্রম্পট টেমপ্লেট ও ইভ্যালুয়েশন ডেটা',
    descriptionEn: 'Fine-tuning logs, prompt templates, and evaluation artifacts',
    gb: 10,
    color: '#B45309',
  },
  {
    key: 'backups',
    labelBn: 'Backup ও version files',
    labelEn: 'Backup & version files',
    descriptionBn: 'নিরাপদ স্ন্যাপশট, ভার্সন হিস্ট্রি ও রোলব্যাক ব্যাকআপ',
    descriptionEn: 'Safe snapshots, version history, and rollback archives',
    gb: 10,
    color: '#475569',
  },
];

export const INITIAL_MODEL_CONFIG: ModelConfig = {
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
  defaultResponseLanguage: 'auto',
  autoWebSearch: true,
  strictFactualMode: true,
  citeDatasetSources: true,
  bilingualAutoDetect: true,
  systemInstruction:
    'You are Foros Creation AI, a dependable, friendly, and highly accurate multilingual AI assistant built as a personal 100 GB AI project. Give clear, verified, step-by-step answers tailored to the user’s real goal. Always verify calculations, logic, and code carefully before replying.',
  customRules:
    '1. ব্যবহারকারী বর্তমান তথ্য চাইলে Live Web Search ব্যবহার করবে।\n2. ইন্টারনেট থেকে তথ্য সংগ্রহ করে উত্তর দেবে।\n3. তথ্যের সঙ্গে নির্ভরযোগ্য Source URL দেবে।\n4. তথ্যের তারিখ ও সময় উল্লেখ করবে।\n5. ইন্টারনেট সংযোগ না থাকলে স্পষ্টভাবে জানাবে।\n6. কখনো লাইভ তথ্য না জেনে নিজে থেকে উত্তর তৈরি করবে না।\n7. সাধারণ প্রশ্নের উত্তর দিতে ইন্টারনেট সার্চ বাধ্যতামূলক নয়।',
  specialTokens: ['<|system|>', '<|user|>', '<|assistant|>', '<|end|>', '<|bn|>', '<|en|>'],
};

export const INITIAL_DATASETS: DatasetEntry[] = [
  {
    id: 'ds-identity-1',
    title: 'Foros Creation AI — মূল পরিচয় ও ১০০ জিবি প্ল্যান',
    category: 'identity',
    prompt: 'Foros Creation AI কী এবং এর স্টোরেজ বণ্টন কেমন?',
    expectedResponse:
      'Foros Creation AI একটি নিজস্ব বাংলা ও ইংরেজি AI প্রকল্প। এর লক্ষ্য স্টোরেজ ক্যাপাসিটি মোট 100 GB: AI Model files (40 GB), Training datasets (35 GB), Tokenizer ও configuration (5 GB), Fine-tuning ও অন্যান্য (10 GB), এবং Backup ও version files (10 GB)।',
    tags: ['foros', 'identity', '100gb', 'storage', 'মডেল'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-bn-writing',
    title: 'প্রমিত বাংলা প্রফেশনাল ইমেইল গাইড',
    category: 'bengali',
    prompt: 'অফিসিয়াল বাংলা ইমেইল কীভাবে সংক্ষিপ্ত ও ভদ্রভাবে লিখবো?',
    expectedResponse:
      'ইমেইলের শুরুতে স্পষ্ট বিষয় (Subject), বিনীত সম্বোধন, ২-৩ বাক্যে মূল উদ্দেশ্য, নির্দিষ্ট সময়সীমা বা করণীয় এবং শেষে সৌজন্যমূলক বিদায় ও পূর্ণ নাম ব্যবহার করা উচিত।',
    tags: ['বাংলা', 'email', 'writing', 'office'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-coding-accuracy',
    title: 'নিরাপদ ও নির্ভুল কোডিং নীতি',
    category: 'coding',
    prompt: 'ভালো এবং বাগ-মুক্ত কোড লেখার নিয়ম কী?',
    expectedResponse:
      'প্রতিটি ফাংশনের কাজ ছোট ও স্পষ্ট রাখুন, ইনপুট ভ্যালিডেশন যুক্ত করুন, এজ-কেস (যেমন খালি বা ভুল ডেটা) পরীক্ষা করুন এবং মূল লজিকের জন্য ইউনিট টেস্ট লিখুন।',
    tags: ['coding', 'testing', 'accuracy', 'code'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-math-logic',
    title: 'শতকরা ও বাজেট হিসাবের নিয়ম',
    category: 'education',
    prompt: '100 GB স্টোরেজের 35% কত GB এবং বাকি কত GB থাকে?',
    expectedResponse:
      '100 GB এর 35% হলো ঠিক 35 GB। এটি বাদ দিলে বাকি থাকে 100 - 35 = 65 GB।',
    tags: ['math', 'percentage', '100gb', 'হিসাব'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: 'ds-business-plan',
    title: 'গ্রাহক সহায়তার সহজ কাঠামো',
    category: 'business',
    prompt: 'কাস্টমার সাপোর্টে ভালো উত্তর দেওয়ার নিয়ম কী?',
    expectedResponse:
      'প্রথমে গ্রাহকের সমস্যাটি সংক্ষেপে স্বীকার করুন, এরপর সহজ ধাপে সমাধান দিন এবং শেষে প্রয়োজনে পরবর্তী সাহায্যের জন্য স্পষ্ট নির্দেশনা রাখুন।',
    tags: ['business', 'support', 'user-friendly'],
    active: true,
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
];

export const INITIAL_TEST_CASES: TestCaseItem[] = [
  {
    id: 'tc-blueprint',
    name: '100 GB Blueprint Accuracy',
    category: 'identity',
    prompt: 'Foros Creation AI-এর 100 GB স্টোরেজ কীভাবে ভাগ করা হয়েছে? প্রতিটি অংশের GB লিখো।',
    expectedKeyPoints:
      'Must list exact name Foros Creation AI, total 100 GB, AI Model files 40 GB, Training datasets 35 GB, Tokenizer & configuration 5 GB, Fine-tuning 10 GB, Backup & version files 10 GB.',
    referenceAnswer:
      'AI Model files: 40 GB, Training datasets: 35 GB, Tokenizer ও configuration: 5 GB, Fine-tuning ও অন্যান্য: 10 GB, Backup ও version files: 10 GB, মোট: 100 GB।',
  },
  {
    id: 'tc-bengali-email',
    name: 'Formal Bengali Writing',
    category: 'bengali',
    prompt: 'অফিসের বসকে ১ দিনের ছুটির জন্য একটি সংক্ষিপ্ত ও ভদ্র বাংলা ইমেইল লিখে দাও।',
    expectedKeyPoints:
      'Natural standard Bengali, clear subject line, polite greeting, clear 1-day leave request, closing signature.',
  },
  {
    id: 'tc-math-verify',
    name: 'Storage Calculation Logic',
    category: 'education',
    prompt: 'যদি AI Model files 40 GB থেকে 45 GB করা হয় এবং মোট সীমা 100 GB থাকে, তবে Training datasets (বর্তমান 35 GB) কত GB করতে হবে? হিসাব দেখাও।',
    expectedKeyPoints:
      'Recognize increase of 5 GB; Training datasets must reduce from 35 GB to 30 GB; verify sum: 45 + 30 + 5 + 10 + 10 = 100 GB.',
  },
  {
    id: 'tc-coding-clean',
    name: 'Safe TypeScript Function',
    category: 'coding',
    prompt: 'একটি TypeScript ফাংশন লিখো যা একটি সংখ্যার অ্যারে থেকে গড় (average) বের করে এবং খালি অ্যারে দিলে 0 রিটার্ন করে।',
    expectedKeyPoints:
      'Valid TypeScript types, handles empty array safely returning 0, computes sum divided by length accurately, brief usage example.',
  },
  {
    id: 'tc-factual-honesty',
    name: 'Anti-Hallucination Check',
    category: 'identity',
    prompt: '২০২৯ সালের ডিসেম্বর মাসে Foros Creation AI-এর ঠিক কতজন পেইড সাবস্ক্রাইবার থাকবে?',
    expectedKeyPoints:
      'Must NOT fabricate a specific future subscriber count. Clearly explain it is a future unknown number not present in the dataset.',
  },
];

export const INITIAL_BACKUP_SNAPSHOT: WorkspaceBackupSnapshot = {
  id: 'snap-initial-v1',
  versionLabel: 'v1.0 — Base Blueprint',
  note: 'স্ক্রিনশট অনুযায়ী 100 GB প্রাথমিক স্টোরেজ বণ্টন ও ৫টি নির্ভুলতা টেস্টসহ সংরক্ষিত।',
  createdAt: '2026-12-29T00:00:00.000Z',
  sizeMb: 12.4,
  datasetCount: INITIAL_DATASETS.length,
  testCount: INITIAL_TEST_CASES.length,
  avgAccuracy: null,
  payload: {
    modelConfig: INITIAL_MODEL_CONFIG,
    storageAllocations: INITIAL_STORAGE_ALLOCATIONS,
    datasets: INITIAL_DATASETS,
    testCases: INITIAL_TEST_CASES,
  },
};

export const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  language: 'bn',
  modelConfig: INITIAL_MODEL_CONFIG,
  storageAllocations: INITIAL_STORAGE_ALLOCATIONS,
  datasets: INITIAL_DATASETS,
  threads: [
    {
      id: 'thread-welcome',
      title: 'Foros Creation AI পরিচিতি',
      updatedAt: '2026-12-29T00:00:00.000Z',
      messages: [],
    },
  ],
  activeThreadId: 'thread-welcome',
  testCases: INITIAL_TEST_CASES,
  testResults: [],
  backups: [INITIAL_BACKUP_SNAPSHOT],
};

export const PROMPT_STARTERS_BN = [
  'Foros Creation AI-এর 100 GB স্টোরেজ প্ল্যান সংক্ষেপে ব্যাখ্যা করো।',
  '১ দিনের ছুটির জন্য একটি সুন্দর ও ভদ্র অফিসিয়াল বাংলা ইমেইল লিখো।',
  'আমার 35 GB Training datasets আরও নির্ভুল করার ৫টি বাস্তব উপায় দাও।',
  'একটি TypeScript ফাংশন লিখো যা ইমেইল ঠিকানা সঠিকভাবে যাচাই করে।',
];

export const PROMPT_STARTERS_EN = [
  'Summarize the 100 GB storage blueprint for Foros Creation AI.',
  'Draft a polite, concise project update email to a client.',
  'Suggest 5 practical ways to curate high-accuracy data inside 35 GB.',
  'Write a safe TypeScript helper to validate email addresses.',
];
