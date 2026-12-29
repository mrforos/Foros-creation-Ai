import { useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type {
  Language,
  ModelConfig,
  ResponseLanguage,
  ResponseStyle,
  ThinkingLevel,
} from '../types/foros';
import {
  estimateTokensAndBytes,
  SUPPORTED_RESPONSE_LANGUAGES,
  tokenizePreview,
} from '../utils/forosLogic';

interface ConfigViewProps {
  language: Language;
  modelConfig: ModelConfig;
  modelFilesGb: number;
  tokenizerGb: number;
  fineTuningGb: number;
  onUpdateConfig: (next: ModelConfig) => void;
}

export function ConfigView({
  language,
  modelConfig,
  modelFilesGb,
  tokenizerGb,
  fineTuningGb,
  onUpdateConfig,
}: ConfigViewProps) {
  const bn = language === 'bn';
  const [sampleText, setSampleText] = useState(
    'Foros Creation AI — নিজস্ব AI প্রকল্প। মোট লক্ষ্য স্টোরেজ 100 GB এবং প্রতিটি উত্তর নির্ভুল।',
  );
  const [newToken, setNewToken] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const tokenAnalysis = useMemo(() => estimateTokensAndBytes(sampleText), [sampleText]);
  const previewTokens = useMemo(() => tokenizePreview(sampleText, 48), [sampleText]);

  const patch = <K extends keyof ModelConfig>(key: K, value: ModelConfig[K]) => {
    onUpdateConfig({ ...modelConfig, [key]: value });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const handleAddSpecialToken = () => {
    const clean = newToken.trim();
    if (!clean || modelConfig.specialTokens.includes(clean)) return;
    patch('specialTokens', [...modelConfig.specialTokens, clean]);
    setNewToken('');
  };

  const handleRemoveSpecialToken = (token: string) => {
    patch(
      'specialTokens',
      modelConfig.specialTokens.filter((t) => t !== token),
    );
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {bn ? 'মডেল ও Tokenizer কনফিগারেশন' : 'Model & Tokenizer Configuration'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {bn
              ? `AI Model files (${modelFilesGb} GB) · Tokenizer ও configuration (${tokenizerGb} GB) · Fine-tuning ও অন্যান্য (${fineTuningGb} GB)`
              : `AI Model files (${modelFilesGb} GB) · Tokenizer & config (${tokenizerGb} GB) · Fine-tuning (${fineTuningGb} GB)`}
          </p>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0a6c2f]">
            <Check className="h-4 w-4" aria-hidden="true" />
            {bn ? 'স্বয়ংক্রিয়ভাবে সংরক্ষিত' : 'Changes saved'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Core Identity & Accuracy Behavior */}
        <section className="space-y-6 rounded-2xl border border-[#e3e8f0] bg-white p-6 lg:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {bn ? 'মডেলের পরিচয় ও আচরণ' : 'Model identity & behavior'}
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cfg-model-name" className="block text-xs font-medium text-slate-700">
                  {bn ? 'মডেলের নাম' : 'Model name'}
                </label>
                <input
                  id="cfg-model-name"
                  type="text"
                  value={modelConfig.modelName}
                  onChange={(e) => patch('modelName', e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                />
              </div>

              <div>
                <label htmlFor="cfg-owner" className="block text-xs font-medium text-slate-700">
                  {bn ? 'মালিক / নির্মাতা' : 'Owner / creator'}
                </label>
                <input
                  id="cfg-owner"
                  type="text"
                  value={modelConfig.ownerName}
                  onChange={(e) => patch('ownerName', e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                />
              </div>

              <div>
                <label htmlFor="cfg-quant" className="block text-xs font-medium text-slate-700">
                  {bn ? `কোয়ান্টাইজেশন (${modelFilesGb} GB)` : `Quantization (${modelFilesGb} GB)`}
                </label>
                <select
                  id="cfg-quant"
                  value={modelConfig.quantization}
                  onChange={(e) =>
                    patch('quantization', e.target.value as ModelConfig['quantization'])
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  <option value="FP16">FP16 (Maximum precision)</option>
                  <option value="INT8">INT8 (High precision)</option>
                  <option value="Q5_K_M">Q5_K_M (Balanced quality)</option>
                  <option value="Q4_K_M">Q4_K_M (Recommended for 40 GB)</option>
                </select>
              </div>

              <div>
                <label htmlFor="cfg-context" className="block text-xs font-medium text-slate-700">
                  {bn ? 'কনটেক্সট উইন্ডো' : 'Context window'}
                </label>
                <select
                  id="cfg-context"
                  value={modelConfig.contextWindow}
                  onChange={(e) =>
                    patch('contextWindow', Number(e.target.value) as ModelConfig['contextWindow'])
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  <option value={8192}>8,192 tokens</option>
                  <option value={32768}>32,768 tokens</option>
                  <option value={131072}>131,072 tokens</option>
                </select>
              </div>

              <div>
                <label htmlFor="cfg-thinking" className="block text-xs font-medium text-slate-700">
                  {bn ? 'ডিফল্ট থিংকিং লেভেল' : 'Default thinking level'}
                </label>
                <select
                  id="cfg-thinking"
                  value={modelConfig.thinkingLevel}
                  onChange={(e) => patch('thinkingLevel', e.target.value as ThinkingLevel)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  <option value="minimal">{bn ? 'Minimal (সবচেয়ে দ্রুত)' : 'Minimal (fastest)'}</option>
                  <option value="low">{bn ? 'Low (দ্রুত)' : 'Low (quick)'}</option>
                  <option value="medium">{bn ? 'Medium (সুষম নির্ভুল)' : 'Medium (balanced accuracy)'}</option>
                  <option value="high">{bn ? 'High (সর্বোচ্চ গভীর বিশ্লেষণ)' : 'High (deep accuracy)'}</option>
                </select>
              </div>

              <div>
                <label htmlFor="cfg-style" className="block text-xs font-medium text-slate-700">
                  {bn ? 'উত্তরের ধরন' : 'Response style'}
                </label>
                <select
                  id="cfg-style"
                  value={modelConfig.responseStyle}
                  onChange={(e) => patch('responseStyle', e.target.value as ResponseStyle)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  <option value="concise">{bn ? 'সংক্ষিপ্ত ও সরাসরি' : 'Concise'}</option>
                  <option value="balanced">{bn ? 'সুষম ও সহজবোধ্য' : 'Balanced'}</option>
                  <option value="detailed">{bn ? 'বিস্তারিত ব্যাখ্যা' : 'Detailed'}</option>
                  <option value="structured">{bn ? 'হেডিং ও পয়েন্ট আকারে' : 'Structured'}</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="cfg-resp-lang" className="block text-xs font-medium text-slate-700">
                  {bn ? 'ডিফল্ট উত্তরের ভাষা (মাল্টি-ল্যাংগুয়েজ)' : 'Default response language (multilingual)'}
                </label>
                <select
                  id="cfg-resp-lang"
                  value={modelConfig.defaultResponseLanguage ?? 'auto'}
                  onChange={(e) =>
                    patch('defaultResponseLanguage', e.target.value as ResponseLanguage)
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  {SUPPORTED_RESPONSE_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {bn
                        ? `${lang.labelBn} (${lang.nativeName})`
                        : `${lang.labelEn} (${lang.nativeName})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="border-t border-[#e3e8f0] pt-5 space-y-4">
            <div>
              <label htmlFor="cfg-system" className="block text-xs font-medium text-slate-700">
                {bn ? 'সিস্টেম নির্দেশনা (System Instruction)' : 'System instruction'}
              </label>
              <textarea
                id="cfg-system"
                rows={4}
                value={modelConfig.systemInstruction}
                onChange={(e) => patch('systemInstruction', e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              />
            </div>

            <div>
              <label htmlFor="cfg-rules" className="block text-xs font-medium text-slate-700">
                {bn ? `ফাইন-টিউনিং ও নির্ভুলতার নিয়মাবলি (${fineTuningGb} GB)` : `Fine-tuning & accuracy rules (${fineTuningGb} GB)`}
              </label>
              <textarea
                id="cfg-rules"
                rows={3}
                value={modelConfig.customRules}
                onChange={(e) => patch('customRules', e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              />
            </div>
          </div>

          <div className="border-t border-[#e3e8f0] pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {bn ? 'নির্ভুলতা সুরক্ষা সেটিংস' : 'Accuracy guardrails'}
            </h3>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={modelConfig.autoWebSearch !== false}
                onChange={(e) => patch('autoWebSearch', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#1f447e]"
              />
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  {bn ? 'অটো লাইভ ইন্টারনেট সার্চ (৭ নিয়ম সক্রিয়)' : 'Automatic live internet search'}
                </span>
                <span className="block text-xs text-slate-500">
                  {bn
                    ? 'বর্তমান তথ্য চাইলে নিজেই লাইভ ওয়েব সার্চ করে Source URL ও তারিখ-সময় দেয়; সাধারণ প্রশ্নে সার্চ করে না।'
                    : 'Automatically searches the web for current queries with Source URLs and timestamps; skips search for general questions.'}
                </span>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={modelConfig.strictFactualMode}
                onChange={(e) => patch('strictFactualMode', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#1f447e]"
              />
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  {bn ? 'Strict Factual Mode (অনুমান নিষিদ্ধ)' : 'Strict factual mode'}
                </span>
                <span className="block text-xs text-slate-500">
                  {bn
                    ? 'কোনো তথ্য নিশ্চিত না হলে মডেল বানিয়ে উত্তর দেবে না, বরং স্পষ্টভাবে জানিয়ে দেবে।'
                    : 'Prevents guessing when data is uncertain or absent from context.'}
                </span>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={modelConfig.bilingualAutoDetect}
                onChange={(e) => patch('bilingualAutoDetect', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#1f447e]"
              />
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  {bn ? 'বাংলা ও ইংরেজি স্বয়ংক্রিয় ভাষা ম্যাচ' : 'Auto-detect Bengali & English'}
                </span>
                <span className="block text-xs text-slate-500">
                  {bn
                    ? 'প্রশ্ন বাংলায় হলে প্রমিত বাংলায় এবং ইংরেজিতে হলে ইংরেজিতে উত্তর দেবে।'
                    : 'Matches the prompt language automatically for natural replies.'}
                </span>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={modelConfig.citeDatasetSources}
                onChange={(e) => patch('citeDatasetSources', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#1f447e]"
              />
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  {bn ? 'ট্রেনিং ডেটাসেটের উৎস উল্লেখ করুন' : 'Reference matched dataset titles'}
                </span>
                <span className="block text-xs text-slate-500">
                  {bn
                    ? 'সংযুক্ত ডেটাসেট থেকে তথ্য ব্যবহার করলে তার শিরোনাম শেষে উল্লেখ করবে।'
                    : 'Mentions the source dataset title whenever grounded facts are used.'}
                </span>
              </div>
            </label>
          </div>
        </section>

        {/* Right: Tokenizer Playground & Special Tokens */}
        <section className="space-y-6 rounded-2xl border border-[#e3e8f0] bg-white p-6 lg:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {bn ? `Tokenizer ও configuration (${tokenizerGb} GB)` : `Tokenizer & config (${tokenizerGb} GB)`}
            </h2>
            <div className="mt-3">
              <label htmlFor="cfg-tokenizer" className="block text-xs font-medium text-slate-700">
                {bn ? 'ভোকাবুলারি প্রিসেট' : 'Vocabulary preset'}
              </label>
              <select
                id="cfg-tokenizer"
                value={modelConfig.tokenizerPreset}
                onChange={(e) =>
                  patch('tokenizerPreset', e.target.value as ModelConfig['tokenizerPreset'])
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              >
                <option value="bpe-bn-en-128k">BPE Bengali-English 128K (Recommended)</option>
                <option value="tiktoken-hybrid-100k">Tiktoken Hybrid 100K</option>
                <option value="sentencepiece-64k">SentencePiece Compact 64K</option>
              </select>
            </div>
          </div>

          <div className="border-t border-[#e3e8f0] pt-5">
            <label htmlFor="tokenizer-sample" className="block text-xs font-medium text-slate-700">
              {bn ? 'লাইভ টোকেনাইজার পরীক্ষা' : 'Live tokenizer preview'}
            </label>
            <textarea
              id="tokenizer-sample"
              rows={3}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
            />

            <div className="mt-3 grid grid-cols-3 divide-x divide-[#e3e8f0] rounded-lg border border-[#e3e8f0] bg-slate-50 text-center">
              <div className="p-2.5">
                <p className="text-[11px] text-slate-500">{bn ? 'টোকেন' : 'Tokens'}</p>
                <p className="font-mono text-base font-bold text-[#1f447e] tabular-nums">
                  {tokenAnalysis.estimatedTokens}
                </p>
              </div>
              <div className="p-2.5">
                <p className="text-[11px] text-slate-500">{bn ? 'শব্দ' : 'Words'}</p>
                <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {tokenAnalysis.words}
                </p>
              </div>
              <div className="p-2.5">
                <p className="text-[11px] text-slate-500">UTF-8 Bytes</p>
                <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {tokenAnalysis.utf8Bytes}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {previewTokens.map((tok, i) => (
                <span
                  key={`${tok}-${i}`}
                  className={`rounded px-1.5 py-0.5 font-mono text-xs ${
                    i % 3 === 0
                      ? 'bg-[#e8eff9] text-[#1f447e]'
                      : i % 3 === 1
                        ? 'bg-[#dff5e6] text-[#0a6c2f]'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tok}
                </span>
              ))}
            </div>
          </div>

          <div className="border-t border-[#e3e8f0] pt-5">
            <p className="text-xs font-medium text-slate-700">
              {bn ? 'স্পেশাল টোকেন' : 'Special tokens'}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {modelConfig.specialTokens.map((token) => (
                <span
                  key={token}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-800"
                >
                  <span>{token}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSpecialToken(token)}
                    className="text-slate-400 hover:text-red-600"
                    aria-label={`${bn ? 'মুছে ফেলুন' : 'Remove'} ${token}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <label htmlFor="new-special-token" className="sr-only">
                {bn ? 'নতুন স্পেশাল টোকেন' : 'New special token'}
              </label>
              <input
                id="new-special-token"
                type="text"
                value={newToken}
                onChange={(e) => setNewToken(e.target.value)}
                placeholder="<|verify|>"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#1f447e] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddSpecialToken}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bn ? 'যোগ' : 'Add'}</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
