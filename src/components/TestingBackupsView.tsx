import { useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  DatasetCategory,
  DatasetEntry,
  Language,
  ModelConfig,
  StorageAllocationItem,
  TestCaseItem,
  TestRunResult,
  WorkspaceBackupSnapshot,
} from '../types/foros';
import {
  buildEffectiveSystemInstruction,
  estimateTokensAndBytes,
  parseWorkspaceBackupPayload,
  retrieveRelevantDatasetEntries,
  summarizeAccuracyResults,
} from '../utils/forosLogic';
import { MarkdownMessage } from './MarkdownMessage';

interface TestingBackupsViewProps {
  language: Language;
  modelConfig: ModelConfig;
  storageAllocations: StorageAllocationItem[];
  datasets: DatasetEntry[];
  testCases: TestCaseItem[];
  testResults: TestRunResult[];
  backups: WorkspaceBackupSnapshot[];
  backupsGb: number;
  onAddTestCase: (testCase: Omit<TestCaseItem, 'id'>) => void;
  onDeleteTestCase: (id: string) => void;
  onRecordTestResult: (result: TestRunResult) => void;
  onCreateSnapshot: (versionLabel: string, note: string) => void;
  onRestoreSnapshot: (snapshot: WorkspaceBackupSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onImportPayload: (payload: WorkspaceBackupSnapshot['payload']) => void;
}

export function TestingBackupsView({
  language,
  modelConfig,
  storageAllocations,
  datasets,
  testCases,
  testResults,
  backups,
  backupsGb,
  onAddTestCase,
  onDeleteTestCase,
  onRecordTestResult,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onImportPayload,
}: TestingBackupsViewProps) {
  const bn = language === 'bn';
  const [activeTab, setActiveTab] = useState<'tests' | 'backups'>('tests');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  // Add test case form state
  const [showAddTest, setShowAddTest] = useState(false);
  const [tcName, setTcName] = useState('');
  const [tcCategory, setTcCategory] = useState<DatasetCategory>('custom');
  const [tcPrompt, setTcPrompt] = useState('');
  const [tcExpected, setTcExpected] = useState('');

  // Backup form state
  const [snapLabel, setSnapLabel] = useState('');
  const [snapNote, setSnapNote] = useState('');
  const [backupNotice, setBackupNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const summary = summarizeAccuracyResults(testResults);

  const getLatestResult = (testCaseId: string): TestRunResult | undefined => {
    const matches = testResults.filter((r) => r.testCaseId === testCaseId);
    if (matches.length === 0) return undefined;
    return matches.sort(
      (a, b) => new Date(b.ranAt).getTime() - new Date(a.ranAt).getTime(),
    )[0];
  };

  const runSingleTest = async (tc: TestCaseItem) => {
    setRunningId(tc.id);
    setTestError(null);
    try {
      const matched = retrieveRelevantDatasetEntries(tc.prompt, datasets, 4);
      const systemInstruction = buildEffectiveSystemInstruction(
        modelConfig,
        storageAllocations,
        matched,
      );

      const response = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: tc.prompt,
          expectedKeyPoints: tc.expectedKeyPoints,
          referenceAnswer: tc.referenceAnswer,
          systemInstruction,
          thinkingLevel: modelConfig.thinkingLevel,
          language,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      const result: TestRunResult = {
        id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        testCaseId: tc.id,
        testName: tc.name,
        prompt: tc.prompt,
        response: data.response,
        accuracyScore: data.accuracyScore,
        groundednessScore: data.groundednessScore,
        clarityScore: data.clarityScore,
        verdict: data.verdict,
        feedback: data.feedback,
        matchedCriteria: data.matchedCriteria ?? [],
        missingCriteria: data.missingCriteria ?? [],
        latencyMs: data.latencyMs,
        estimatedTokens: estimateTokensAndBytes(data.response).estimatedTokens,
        ranAt: new Date().toISOString(),
      };
      onRecordTestResult(result);
    } catch (err) {
      setTestError(
        err instanceof Error
          ? err.message
          : bn
            ? 'টেস্ট চালানো যায়নি।'
            : 'Failed to run accuracy test.',
      );
    } finally {
      setRunningId(null);
    }
  };

  const runAllTests = async () => {
    if (isRunningAll || testCases.length === 0) return;
    setIsRunningAll(true);
    setTestError(null);
    for (const tc of testCases) {
      await runSingleTest(tc);
    }
    setIsRunningAll(false);
  };

  const handleCreateTestCase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tcName.trim() || !tcPrompt.trim() || !tcExpected.trim()) return;
    onAddTestCase({
      name: tcName.trim(),
      category: tcCategory,
      prompt: tcPrompt.trim(),
      expectedKeyPoints: tcExpected.trim(),
    });
    setTcName('');
    setTcPrompt('');
    setTcExpected('');
    setShowAddTest(false);
  };

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const label = snapLabel.trim() || `v1.${backups.length} — ${new Date().toLocaleDateString()}`;
    const note =
      snapNote.trim() ||
      (bn ? 'মডেল কনফিগারেশন, স্টোরেজ বণ্টন ও ডেটাসেট স্ন্যাপশট।' : 'Model config, storage blueprint, and dataset snapshot.');
    onCreateSnapshot(label, note);
    setSnapLabel('');
    setSnapNote('');
    setBackupNotice({
      type: 'ok',
      text: bn ? 'নতুন ব্যাকআপ স্ন্যাপশট সফলভাবে সংরক্ষিত হয়েছে।' : 'Backup snapshot created successfully.',
    });
  };

  const handleExportSnapshot = (snapshot: WorkspaceBackupSnapshot) => {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `foros-creation-ai-${snapshot.id}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseWorkspaceBackupPayload(text);
      if (!parsed.ok) {
        setBackupNotice({ type: 'err', text: parsed.error });
      } else {
        onImportPayload(parsed.payload);
        setBackupNotice({
          type: 'ok',
          text: bn ? 'ব্যাকআপ ফাইল সফলভাবে রিস্টোর হয়েছে।' : 'Backup file imported successfully.',
        });
      }
    } catch {
      setBackupNotice({
        type: 'err',
        text: bn ? 'ফাইল পড়া যায়নি।' : 'Could not read the selected file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {bn ? 'নির্ভুলতা পরীক্ষা ও ব্যাকআপ' : 'Accuracy Testing & Backups'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {bn
              ? `প্রম্পট ও উত্তরের নির্ভুলতা সরাসরি লাইভ মডেলে যাচাই করুন এবং ${backupsGb} GB ব্যাকআপ স্লটে ভার্সন সংরক্ষণ করুন।`
              : `Run live evaluations against Foros Creation AI and save versioned snapshots within your ${backupsGb} GB backup slot.`}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'tests' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {bn ? 'নির্ভুলতা টেস্ট' : 'Accuracy Tests'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('backups')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'backups' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {bn ? `ব্যাকআপ (${backups.length})` : `Backups (${backups.length})`}
          </button>
        </div>
      </div>

      {activeTab === 'tests' ? (
        <div className="space-y-5">
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 divide-y divide-[#e3e8f0] overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="p-5">
              <p className="text-xs text-slate-500">{bn ? 'গড় নির্ভুলতা' : 'Average accuracy'}</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0a6c2f] tabular-nums">
                {summary.latestPerTestCount > 0 ? `${summary.averageAccuracy}%` : '—'}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{bn ? 'পাস রেট' : 'Pass rate'}</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {summary.latestPerTestCount > 0 ? `${summary.passRate}%` : '—'}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{bn ? 'ফলাফল' : 'Verdicts'}</p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {summary.passCount} {bn ? 'পাস' : 'pass'} · {summary.partialCount}{' '}
                {bn ? 'আংশিক' : 'partial'} · {summary.failCount} {bn ? 'ব্যর্থ' : 'fail'}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{bn ? 'গড় সময়' : 'Average latency'}</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {summary.latestPerTestCount > 0
                  ? `${(summary.averageLatencyMs / 1000).toFixed(1)}s`
                  : '—'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShowAddTest((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{bn ? 'নতুন টেস্ট যোগ করুন' : 'Add test case'}</span>
            </button>

            <button
              type="button"
              onClick={runAllTests}
              disabled={isRunningAll || runningId !== null || testCases.length === 0}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1f447e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163360] disabled:opacity-50 whitespace-nowrap"
            >
              {isRunningAll ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {isRunningAll
                  ? bn
                    ? 'সব টেস্ট চলছে…'
                    : 'Running suite…'
                  : bn
                    ? 'সব টেস্ট চালান'
                    : 'Run all tests'}
              </span>
            </button>
          </div>

          {testError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{testError}</span>
            </div>
          )}

          {showAddTest && (
            <form
              onSubmit={handleCreateTestCase}
              className="space-y-4 rounded-2xl border border-[#1f447e]/30 bg-white p-6"
            >
              <h2 className="text-base font-semibold text-slate-900">
                {bn ? 'কাস্টম নির্ভুলতা টেস্ট তৈরি করুন' : 'Create custom accuracy test'}
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="tc-name" className="block text-xs font-medium text-slate-700">
                    {bn ? 'টেস্টের নাম' : 'Test name'}
                  </label>
                  <input
                    id="tc-name"
                    type="text"
                    required
                    value={tcName}
                    onChange={(e) => setTcName(e.target.value)}
                    placeholder={bn ? 'যেমন: বাংলা গণিত যাচাই' : 'e.g., Bengali math check'}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="tc-cat" className="block text-xs font-medium text-slate-700">
                    {bn ? 'ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    id="tc-cat"
                    value={tcCategory}
                    onChange={(e) => setTcCategory(e.target.value as DatasetCategory)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                  >
                    <option value="identity">Identity</option>
                    <option value="bengali">Bengali</option>
                    <option value="coding">Coding</option>
                    <option value="education">Education</option>
                    <option value="business">Business</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="tc-prompt" className="block text-xs font-medium text-slate-700">
                  {bn ? 'পরীক্ষার প্রম্পট' : 'Test prompt'}
                </label>
                <textarea
                  id="tc-prompt"
                  required
                  rows={2}
                  value={tcPrompt}
                  onChange={(e) => setTcPrompt(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tc-expected" className="block text-xs font-medium text-slate-700">
                  {bn ? 'সঠিক উত্তরে কী থাকতে হবে' : 'Expected key points / rubric'}
                </label>
                <textarea
                  id="tc-expected"
                  required
                  rows={2}
                  value={tcExpected}
                  onChange={(e) => setTcExpected(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTest(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1f447e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163360]"
                >
                  {bn ? 'টেস্ট সংরক্ষণ করুন' : 'Save test'}
                </button>
              </div>
            </form>
          )}

          {/* Test Cases Cards */}
          <div className="space-y-4">
            {testCases.map((tc) => {
              const result = getLatestResult(tc.id);
              const isBusy = runningId === tc.id;

              return (
                <article
                  key={tc.id}
                  className="rounded-2xl border border-[#e3e8f0] bg-white p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="text-base font-semibold text-slate-900">{tc.name}</h3>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-500 capitalize">{tc.category}</span>
                        {result && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                result.verdict === 'pass'
                                  ? 'text-[#0a6c2f]'
                                  : result.verdict === 'partial'
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {result.verdict === 'pass' ? (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : result.verdict === 'partial' ? (
                                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {result.accuracyScore}% ·{' '}
                              {result.verdict === 'pass'
                                ? bn
                                  ? 'পাস'
                                  : 'Pass'
                                : result.verdict === 'partial'
                                  ? bn
                                    ? 'আংশিক'
                                    : 'Partial'
                                  : bn
                                    ? 'ব্যর্থ'
                                    : 'Fail'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-slate-800">{tc.prompt}</p>
                      <p className="text-xs text-slate-500">
                        <strong className="font-medium text-slate-700">
                          {bn ? 'মানদণ্ড:' : 'Criteria:'}
                        </strong>{' '}
                        {tc.expectedKeyPoints}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => runSingleTest(tc)}
                        disabled={isBusy || isRunningAll}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1f447e] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#163360] disabled:opacity-50 whitespace-nowrap"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isBusy ? (bn ? 'চলছে…' : 'Running…') : bn ? 'চালান' : 'Run'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTestCase(tc.id)}
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                        aria-label={`${bn ? 'টেস্ট মুছুন' : 'Delete test'}: ${tc.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {result && (
                    <div className="mt-4 border-t border-[#eef2f6] pt-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                        <span>Accuracy: <strong className="text-slate-900">{result.accuracyScore}/100</strong></span>
                        <span>Grounded: <strong className="text-slate-900">{result.groundednessScore}/100</strong></span>
                        <span>Clarity: <strong className="text-slate-900">{result.clarityScore}/100</strong></span>
                        <span>Latency: <strong className="text-slate-900">{(result.latencyMs / 1000).toFixed(1)}s</strong></span>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-4">
                        <p className="mb-1.5 text-xs font-semibold text-slate-600">
                          {bn ? 'মডেলের উত্তর' : 'Model output'}
                        </p>
                        <MarkdownMessage content={result.response} />
                      </div>
                      <p className="text-sm text-slate-700">
                        <strong className="font-semibold text-slate-900">
                          {bn ? 'মূল্যায়ন মন্তব্য:' : 'Feedback:'}
                        </strong>{' '}
                        {result.feedback}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {backupNotice && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-3 text-sm ${
                backupNotice.type === 'ok'
                  ? 'border-[#b9e6c7] bg-[#dff5e6] text-[#0a6c2f]'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {backupNotice.text}
            </div>
          )}

          {/* Create Snapshot Card */}
          <form
            onSubmit={handleSaveSnapshot}
            className="rounded-2xl border border-[#e3e8f0] bg-white p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {bn ? 'নতুন ভার্সন স্ন্যাপশট সংরক্ষণ করুন' : 'Create new version snapshot'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'মডেল কনফিগারেশন, 100 GB স্টোরেজ প্ল্যান, ট্রেনিং ডেটাসেট ও টেস্ট কেস একসাথে সংরক্ষিত হবে।'
                    : 'Saves model config, 100 GB storage plan, training datasets, and test suite.'}
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bn ? 'JSON ইম্পোর্ট' : 'Import JSON'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="snap-label" className="block text-xs font-medium text-slate-700">
                  {bn ? 'ভার্সন লেবেল' : 'Version label'}
                </label>
                <input
                  id="snap-label"
                  type="text"
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                  placeholder="v1.1 — Accurate Bengali QA"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="snap-note" className="block text-xs font-medium text-slate-700">
                  {bn ? 'নোট' : 'Release note'}
                </label>
                <input
                  id="snap-note"
                  type="text"
                  value={snapNote}
                  onChange={(e) => setSnapNote(e.target.value)}
                  placeholder={bn ? 'কী পরিবর্তন করা হয়েছে…' : 'What changed in this snapshot…'}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1f447e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163360]"
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                <span>{bn ? 'ব্যাকআপ সংরক্ষণ করুন' : 'Create snapshot'}</span>
              </button>
            </div>
          </form>

          {/* Snapshots List */}
          <section className="overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white">
            <div className="divide-y divide-[#eef2f6]">
              {backups.map((snap) => (
                <article
                  key={snap.id}
                  className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-[15px] font-semibold text-slate-900">{snap.versionLabel}</h3>
                    <p className="text-sm text-slate-600">{snap.note}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {new Date(snap.createdAt).toLocaleString()} · {snap.datasetCount} datasets ·{' '}
                      {snap.testCount} tests
                      {snap.avgAccuracy !== null ? ` · ${snap.avgAccuracy}% avg` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreSnapshot(snap);
                        setBackupNotice({
                          type: 'ok',
                          text: bn
                            ? `"${snap.versionLabel}" রিস্টোর করা হয়েছে।`
                            : `Restored "${snap.versionLabel}".`,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bn ? 'রিস্টোর' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportSnapshot(snap)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>JSON</span>
                    </button>
                    {backups.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(snap.id)}
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                        aria-label={`${bn ? 'ব্যাকআপ মুছুন' : 'Delete snapshot'}: ${snap.versionLabel}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
