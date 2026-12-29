export type Language = 'bn' | 'en';

export type ResponseLanguage =
  | 'auto'
  | 'bn'
  | 'en'
  | 'hi'
  | 'ar'
  | 'ur'
  | 'es'
  | 'fr'
  | 'de'
  | 'zh'
  | 'ja'
  | 'ko';

export type ChatMode =
  | 'general'
  | 'search'
  | 'code'
  | 'translate'
  | 'summarize'
  | 'reasoning'
  | 'creative';

export type WorkspaceView =
  | 'overview'
  | 'chat'
  | 'terminal'
  | 'files'
  | 'projects'
  | 'packages'
  | 'drive'
  | 'github'
  | 'android'
  | 'history'
  | 'status'
  | 'datasets'
  | 'config'
  | 'testing';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export type ResponseStyle = 'concise' | 'balanced' | 'detailed' | 'structured';

export type StorageSlotKey =
  | 'modelFiles'
  | 'trainingDatasets'
  | 'tokenizerConfig'
  | 'fineTuning'
  | 'backups';

export interface StorageAllocationItem {
  key: StorageSlotKey;
  labelBn: string;
  labelEn: string;
  descriptionBn: string;
  descriptionEn: string;
  gb: number;
  color: string;
}

export interface ModelConfig {
  modelName: string;
  projectLabelBn: string;
  projectLabelEn: string;
  ownerName: string;
  storageLimitGb: number;
  quantization: 'FP16' | 'INT8' | 'Q4_K_M' | 'Q5_K_M';
  contextWindow: 8192 | 32768 | 131072;
  tokenizerPreset: 'bpe-bn-en-128k' | 'sentencepiece-64k' | 'tiktoken-hybrid-100k';
  thinkingLevel: ThinkingLevel;
  responseStyle: ResponseStyle;
  defaultResponseLanguage?: ResponseLanguage;
  autoWebSearch?: boolean;
  strictFactualMode: boolean;
  citeDatasetSources: boolean;
  bilingualAutoDetect: boolean;
  systemInstruction: string;
  customRules: string;
  specialTokens: string[];
}

export type DatasetCategory =
  | 'identity'
  | 'bengali'
  | 'coding'
  | 'education'
  | 'business'
  | 'custom';

export interface DatasetEntry {
  id: string;
  title: string;
  category: DatasetCategory;
  prompt: string;
  expectedResponse: string;
  tags: string[];
  active: boolean;
  updatedAt: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'text';
  sizeBytes: number;
  /** Base64 payload (without data URL prefix) for image or PDF */
  base64Data?: string;
  /** Plain UTF-8 text content for txt/md/csv/json files */
  textContent?: string;
}

export interface SourceCitation {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  mode?: ChatMode;
  responseLanguage?: ResponseLanguage;
  webSearchUsed?: boolean;
  webSearchAutoTriggered?: boolean;
  retrievedAt?: string;
  attachments?: Array<{
    id: string;
    name: string;
    kind: 'image' | 'document' | 'text';
    mimeType: string;
    sizeBytes: number;
    previewDataUrl?: string;
  }>;
  sources?: SourceCitation[];
  matchedDatasetIds?: string[];
  latencyMs?: number;
  estimatedTokens?: number;
  thinkingLevel?: ThinkingLevel;
  rating?: 'up' | 'down';
  isError?: boolean;
  editedImage?: {
    jobId: string;
    filename: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    width?: number;
    height?: number;
    sizeBytes?: number;
    modelId: 'Qwen/Qwen-Image-2.1';
    executionMode?: string | null;
    category?: string;
    summaryLabel?: string;
    instruction: string;
    preparedPrompt: string;
    summary?: string;
    originalUrl?: string;
    originalPreviewUrl?: string;
    editedPreviewUrl?: string;
    downloadUrl: string;
  };
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export type TestVerdict = 'pass' | 'partial' | 'fail';

export interface TestCaseItem {
  id: string;
  name: string;
  category: DatasetCategory;
  prompt: string;
  expectedKeyPoints: string;
  referenceAnswer?: string;
}

export interface TestRunResult {
  id: string;
  testCaseId: string;
  testName: string;
  prompt: string;
  response: string;
  accuracyScore: number;
  groundednessScore: number;
  clarityScore: number;
  verdict: TestVerdict;
  feedback: string;
  matchedCriteria: string[];
  missingCriteria: string[];
  latencyMs: number;
  estimatedTokens: number;
  ranAt: string;
}

export interface WorkspaceBackupSnapshot {
  id: string;
  versionLabel: string;
  note: string;
  createdAt: string;
  sizeMb: number;
  datasetCount: number;
  testCount: number;
  avgAccuracy: number | null;
  payload: {
    modelConfig: ModelConfig;
    storageAllocations: StorageAllocationItem[];
    datasets: DatasetEntry[];
    testCases: TestCaseItem[];
  };
}

export type DriveFolderKey =
  | 'root'
  | 'workspace'
  | 'projects'
  | 'sourceCode'
  | 'applications'
  | 'packages'
  | 'packagesPython'
  | 'packagesNode'
  | 'packagesJava'
  | 'terminal'
  | 'commandHistory'
  | 'executionLogs'
  | 'outputs'
  | 'photoOriginals'
  | 'photoEdits'
  | 'backups'
  | 'configuration';

export interface DriveWorkspaceMap {
  rootId: string;
  folders: Record<DriveFolderKey, string>;
  initializedAt: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
}

export interface RuntimeStatusItem {
  id: 'python' | 'node' | 'npm' | 'pip' | 'java' | 'javac' | 'maven' | 'gradle' | 'gcc' | 'gpp' | 'git' | 'bash' | 'docker';
  label: string;
  available: boolean;
  version: string | null;
  source: 'local-sandbox' | 'docker-backend' | 'unavailable';
  note?: string;
}

export interface TerminalBackendInfo {
  mode: 'local-sandbox' | 'external-docker-fastapi';
  externalConfigured: boolean;
  sandboxLimits: {
    cpuQuotaNote: string;
    memoryLimitMb: number;
    maxOutputBytes: number;
    defaultTimeoutSec: number;
    maxTimeoutSec: number;
    networkRestricted: boolean;
    nonRootIsolation: boolean;
  };
  runtimes: RuntimeStatusItem[];
}

export interface TerminalLine {
  id: string;
  kind: 'command' | 'stdout' | 'stderr' | 'system' | 'ai' | 'tool';
  text: string;
  timestamp: string;
}

export interface TerminalSession {
  id: string;
  title: string;
  mode: 'ai' | 'manual';
  cwd: string;
  status: 'idle' | 'running' | 'error' | 'stopped';
  lines: TerminalLine[];
  history: string[];
  createdAt: string;
}

export interface ExecutionAuditEntry {
  id: string;
  sessionId: string;
  mode: 'ai' | 'manual';
  source: 'terminal' | 'tool' | 'project' | 'package' | 'drive';
  commandOrAction: string;
  status: 'success' | 'error' | 'stopped' | 'blocked' | 'pending_confirm';
  exitCode: number | null;
  durationMs: number;
  cwd: string;
  summary: string;
  timestamp: string;
}

export interface PendingToolAction {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  riskLevel: 'confirm' | 'blocked';
  commandPreview?: string;
  createdAt: string;
}

export interface SandboxFileEntry {
  path: string;
  name: string;
  type: 'file' | 'directory';
  sizeBytes: number;
  modifiedAt: string;
}

export type ProjectRuntime = 'python' | 'node' | 'java' | 'cpp';

export interface WorkspaceProject {
  id: string;
  name: string;
  runtime: ProjectRuntime;
  entryFile: string;
  description: string;
  sandboxDir: string;
  driveFolderId?: string;
  files: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PackageSpecRecord {
  id: string;
  ecosystem: 'python' | 'node' | 'java';
  filename: string;
  content: string;
  driveFileId?: string;
  updatedAt: string;
}

export interface TerminalSettings {
  timeoutSec: number;
  autoSyncLogsToDrive: boolean;
  confirmBeforeInstall: boolean;
  confirmBeforeDestructive: boolean;
}

export interface WorkspaceState {
  language: Language;
  modelConfig: ModelConfig;
  storageAllocations: StorageAllocationItem[];
  datasets: DatasetEntry[];
  threads: ChatThread[];
  activeThreadId: string;
  testCases: TestCaseItem[];
  testResults: TestRunResult[];
  backups: WorkspaceBackupSnapshot[];
  projects?: WorkspaceProject[];
  executionHistory?: ExecutionAuditEntry[];
  packageSpecs?: PackageSpecRecord[];
  terminalSettings?: TerminalSettings;
}

export interface GitHubStatusResponse {
  configured: boolean;
  connected: boolean;
  login?: string;
  name?: string | null;
  avatarUrl?: string;
  message: string;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  htmlUrl: string;
  description: string | null;
  defaultBranch: string;
  updatedAt: string;
}

export interface SystemEnvVarStatus {
  name: string;
  required: boolean;
  configured: boolean;
  scope: string;
}

export interface SystemStatusResponse {
  status: string;
  application: string;
  backend: string;
  checkedAt: string;
  deployment: {
    environment: string;
    isHuggingFaceSpace: boolean;
    spaceId: string | null;
    publicBaseUrl: string | null;
    sameOriginMode: boolean;
    internalAuthInitialized: boolean;
    internalSecretMode: string;
  };
  indicators: {
    aiModel: { ready: boolean; label: string };
    backend: { ready: boolean; label: string };
    terminal: { ready: boolean; label: string };
    sandbox: { ready: boolean; externalConfigured: boolean; mode: string; label: string };
    googleDrive: { ready: boolean; label: string };
    github: { ready: boolean; configured: boolean; label: string };
  };
  huggingFace: {
    runningOnSpace: boolean;
    workflowConfigured: boolean;
    deploySecretsConfigured: boolean;
  };
  runtimes: RuntimeStatusItem[];
  sandboxLimits: TerminalBackendInfo['sandboxLimits'];
  variables: SystemEnvVarStatus[];
  aiToolCount: number;
}

export interface PhotoEditorHealthResponse {
  ok: boolean;
  spec: {
    modelId: 'Qwen/Qwen-Image-2.1';
    officialRepoUrl: string;
    huggingfaceUrl: string;
    licenseName: string;
    commercialUseNote: string;
    estimatedWeightSizeGb: number;
    recommendedVramGb: number;
    minimumVramGb: number;
  };
  hardware: {
    cpuCores: number;
    ramTotalMb: number;
    diskFreeGb: number | null;
    gpuName: string | null;
    vramTotalMb: number | null;
    cudaAvailable: boolean;
    isHuggingFaceSpace: boolean;
    zeroGpuDetected: boolean;
    weightsCachedLocally: boolean;
  };
  externalWorker: {
    configured: boolean;
    healthy: boolean;
    urlLabel: string | null;
    message: string | null;
  };
  readiness: {
    mode: 'local-cuda-gpu' | 'huggingface-zerogpu' | 'external-qwen-worker' | 'hardware-limited';
    canExecute: boolean;
    reason: string;
    hardwareRequirement: string;
    zeroGpuQuotaNote: string | null;
  };
  queue: {
    activeJobs: number;
    queuedJobs: number;
    completedJobs: number;
    failedJobs: number;
    maxConcurrency: number;
    tempRetentionMinutes: number;
    dailyCreditLimit: null;
    artificialUsageCap: false;
  };
  paidApisRequired: false;
  externalPaidProvidersDisabledByDefault: true;
}

export interface PhotoEditJobResponse {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  stageMessage: string;
  queuePosition: number | null;
  modelId: 'Qwen/Qwen-Image-2.1';
  executionMode: string | null;
  category: string;
  summaryLabel: string;
  instruction: string;
  preparedPrompt: string;
  originalName: string;
  originalMime: 'image/png' | 'image/jpeg' | 'image/webp';
  originalWidth?: number;
  originalHeight?: number;
  originalUrl: string;
  hasMask: boolean;
  outputFormat: 'png' | 'jpeg' | 'webp';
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

export interface DrivePhotoHistoryItem {
  id: string;
  createdAt: string;
  instruction: string;
  category: string;
  originalName: string;
  editedFilename: string;
  originalDriveFileId?: string;
  editedDriveFileId?: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}
