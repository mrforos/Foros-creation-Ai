import { ArrowRight, CheckCircle2, RotateCcw, SlidersHorizontal, AlertTriangle } from 'lucide-react';
import type {
  Language,
  ModelConfig,
  StorageAllocationItem,
  StorageSlotKey,
  WorkspaceView,
} from '../types/foros';
import {
  calculateDatasetStats,
  calculateStorageSummary,
  formatBytesReadable,
  type AccuracySummary,
} from '../utils/forosLogic';
import { ForosLogo } from './ForosLogo';
import type { DatasetEntry } from '../types/foros';

interface OverviewViewProps {
  language: Language;
  modelConfig: ModelConfig;
  storageAllocations: StorageAllocationItem[];
  datasets: DatasetEntry[];
  accuracySummary: AccuracySummary;
  backupCount: number;
  testCaseCount: number;
  onUpdateSlot: (key: StorageSlotKey, gb: number) => void;
  onAutoBalance: () => void;
  onResetBlueprint: () => void;
  onNavigate: (view: WorkspaceView) => void;
}

export function OverviewView({
  language,
  modelConfig,
  storageAllocations,
  datasets,
  accuracySummary,
  backupCount,
  testCaseCount,
  onUpdateSlot,
  onAutoBalance,
  onResetBlueprint,
  onNavigate,
}: OverviewViewProps) {
  const bn = language === 'bn';
  const summary = calculateStorageSummary(storageAllocations, modelConfig.storageLimitGb);
  const datasetStats = calculateDatasetStats(datasets);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      {/* Main Blueprint Grid: Faithful Screenshot Card + Interactive Allocation Panel */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Left: Exact Foros Creation AI Blueprint Card matching user screenshot */}
        <section
          aria-label={bn ? 'Foros Creation AI স্টোরেজ ব্লুপ্রিন্ট' : 'Foros Creation AI storage blueprint'}
          className="flex flex-col justify-between rounded-2xl border border-[#e3e8f0] bg-white p-5 sm:p-6 lg:col-span-6"
        >
          <div>
            {/* Identity Header matching screenshot */}
            <div className="flex items-start gap-4">
              <ForosLogo size={58} />
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                  {modelConfig.modelName}
                </h1>
                <p className="mt-1 inline-block rounded-md bg-[#dff5e6] px-2.5 py-0.5 text-sm font-medium text-[#0a6c2f]">
                  {bn ? modelConfig.projectLabelBn : modelConfig.projectLabelEn}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Model name: <span className="font-medium text-slate-800">{modelConfig.modelName}</span>
                </p>
              </div>
            </div>

            <div className="my-4 border-t border-[#e3e8f0]" />

            {/* Hero Storage Number */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div
                  data-testid="total-storage-display"
                  className={`text-4xl font-bold tracking-tight tabular-nums leading-none sm:text-[42px] ${
                    summary.isOverLimit ? 'text-red-700' : 'text-[#0a6c2f]'
                  }`}
                >
                  {summary.totalGb} GB
                </div>
                <p className="mt-1.5 text-sm text-slate-600">
                  {bn ? 'লক্ষ্য স্টোরেজ ক্যাপাসিটি' : 'Target storage capacity'}
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="tabular-nums">
                    {bn
                      ? `সীমা ${modelConfig.storageLimitGb} GB`
                      : `Limit ${modelConfig.storageLimitGb} GB`}
                  </span>
                </p>
              </div>
              {summary.isExactLimit ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0a6c2f]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {bn ? 'নিখুঁত 100 GB বণ্টন' : 'Balanced at 100 GB'}
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    summary.isOverLimit ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  {summary.isOverLimit
                    ? bn
                      ? `${Math.abs(summary.remainingGb)} GB সীমা অতিক্রম করেছে`
                      : `${Math.abs(summary.remainingGb)} GB over target`
                    : bn
                      ? `${summary.remainingGb} GB অবশিষ্ট আছে`
                      : `${summary.remainingGb} GB remaining`}
                </span>
              )}
            </div>

            {/* Segmented Visual Bar */}
            <div
              className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
              role="img"
              aria-label={bn ? '100 জিবি স্টোরেজ বণ্টন চার্ট' : '100 GB storage allocation bar'}
            >
              {summary.segments.map((seg) => (
                <div
                  key={seg.key}
                  style={{ width: `${Math.max(0, seg.percentage)}%`, backgroundColor: seg.color }}
                  className="h-full transition-opacity hover:opacity-85"
                  title={`${seg.key}: ${seg.gb} GB`}
                />
              ))}
            </div>

            {/* Exact Screenshot Breakdown Table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#e3e8f0] text-sm font-semibold text-slate-900">
                    <th className="py-2 pr-4">{bn ? 'অংশ' : 'Component'}</th>
                    <th className="py-2 text-right">{bn ? 'পরিকল্পিত ব্যবহার' : 'Planned usage'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef2f6] text-[15px]">
                  {storageAllocations.map((item) => (
                    <tr key={item.key} className="transition-colors hover:bg-slate-50/80">
                      <td className="py-2.5 pr-4 text-slate-800">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{bn ? item.labelBn : item.labelEn}</span>
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {item.gb} GB
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-slate-300 font-semibold text-slate-900">
                    <td className="py-2.5 pr-4">{bn ? 'মোট' : 'Total'}</td>
                    <td
                      className={`py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        summary.isOverLimit ? 'text-red-700' : 'text-[#0a6c2f]'
                      }`}
                    >
                      {summary.totalGb} GB
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#1f447e] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#163360] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <span>{bn ? 'Foros AI চ্যাট শুরু করুন' : 'Open Foros AI Chat'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('testing')}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e] whitespace-nowrap shrink-0"
            >
              <span>{bn ? 'নির্ভুলতা পরীক্ষা চালান' : 'Run Accuracy Tests'}</span>
            </button>
          </div>
        </section>

        {/* Right: Interactive 100 GB Planner & Readiness */}
        <section
          aria-label={bn ? 'স্টোরেজ সমন্বয় ও কনফিগারেশন' : 'Storage adjustment and configuration'}
          className="flex flex-col justify-between rounded-2xl border border-[#e3e8f0] bg-white p-5 sm:p-6 lg:col-span-6"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {bn ? '100 GB স্টোরেজ সমন্বয় করুন' : 'Tune 100 GB Allocation'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {bn
                    ? 'প্রয়োজন অনুযায়ী প্রতিটি অংশের GB পরিবর্তন করুন। মোট সীমা 100 GB।'
                    : 'Adjust each component’s GB budget while keeping total within 100 GB.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!summary.isExactLimit && (
                  <button
                    type="button"
                    onClick={onAutoBalance}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#dff5e6] px-3 py-1.5 text-xs font-semibold text-[#0a6c2f] transition-colors hover:bg-[#cdeed7] whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bn ? '100 GB ব্যালেন্স' : 'Balance to 100 GB'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetBlueprint}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                  aria-label={bn ? 'মূল স্ক্রিনশট বণ্টনে রিসেট করুন' : 'Reset to original blueprint'}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bn ? 'রিসেট' : 'Reset'}</span>
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-3.5">
              {storageAllocations.map((item) => {
                const percent = Math.round((item.gb / Math.max(1, modelConfig.storageLimitGb)) * 100);
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={`slider-${item.key}`}
                        className="text-sm font-medium text-slate-900"
                      >
                        {bn ? item.labelBn : item.labelEn}
                      </label>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {item.gb} GB
                        <span className="ml-1.5 text-xs font-normal text-slate-500">
                          ({percent}%)
                        </span>
                      </span>
                    </div>
                    <input
                      id={`slider-${item.key}`}
                      type="range"
                      min={0}
                      max={80}
                      step={1}
                      value={item.gb}
                      onChange={(e) => onUpdateSlot(item.key, Number(e.target.value))}
                      className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#1f447e]"
                    />
                    <p className="text-xs text-slate-500">
                      {bn ? item.descriptionBn : item.descriptionEn}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Model Specification Footer */}
          <div className="mt-5 border-t border-[#e3e8f0] pt-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
              <span>
                {bn ? 'কোয়ান্টাইজেশন:' : 'Quantization:'}{' '}
                <strong className="font-mono font-semibold text-slate-900">{modelConfig.quantization}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>
                {bn ? 'কনটেক্সট:' : 'Context:'}{' '}
                <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                  {modelConfig.contextWindow.toLocaleString()} tokens
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>
                {bn ? 'থিংকিং মোড:' : 'Thinking:'}{' '}
                <strong className="font-mono font-semibold text-slate-900">{modelConfig.thinkingLevel}</strong>
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom 4-column Summary Row (Full Width below split) */}
      <section
        aria-label={bn ? 'প্রকল্পের সারাংশ' : 'Workspace summary'}
        className="grid grid-cols-2 divide-y divide-[#e3e8f0] overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white md:grid-cols-4 md:divide-x md:divide-y-0"
      >
        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">
            {bn ? 'সক্রিয় ট্রেনিং ডেটা' : 'Active Dataset Entries'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {datasetStats.activeEntries}
            <span className="ml-1 text-sm font-normal text-slate-500">/ {datasetStats.totalEntries}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatBytesReadable(datasetStats.totalBytes)} · {datasetStats.totalTokens.toLocaleString()} tokens
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">
            {bn ? 'গড় নির্ভুলতা (টেস্ট থেকে)' : 'Measured Accuracy'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#0a6c2f] tabular-nums">
            {accuracySummary.latestPerTestCount > 0 ? `${accuracySummary.averageAccuracy}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {accuracySummary.latestPerTestCount > 0
              ? bn
                ? `${accuracySummary.passCount}/${accuracySummary.latestPerTestCount} টি টেস্ট পাস`
                : `${accuracySummary.passCount}/${accuracySummary.latestPerTestCount} tests passed`
              : bn
                ? `${testCaseCount} টি টেস্ট প্রস্তুত`
                : `${testCaseCount} tests ready to run`}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">
            {bn ? 'কাস্টম রুলস ও গার্ডরেইল' : 'Factual Guardrail'}
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">
            {modelConfig.strictFactualMode
              ? bn
                ? 'সক্রিয়'
                : 'Enabled'
              : bn
                ? 'নমনীয়'
                : 'Relaxed'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {bn ? '১২+ ভাষা · ওয়েব · ভিশন · ভয়েস' : '12+ languages · Web · Vision · Voice'}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">
            {bn ? 'সংরক্ষিত ভার্সন ব্যাকআপ' : 'Saved Version Snapshots'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {backupCount}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => onNavigate('config')}
              className="font-medium text-[#1f447e] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e]"
            >
              {bn ? 'মডেল কনফিগারেশন' : 'Edit config'}
            </button>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => onNavigate('android')}
              className="font-medium text-[#0a6c2f] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a6c2f]"
            >
              {bn ? 'Android .aab / .apk' : 'Android .aab / .apk'}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}
