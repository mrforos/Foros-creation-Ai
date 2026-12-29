import { useMemo, useState } from 'react';
import {
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DatasetCategory,
  DatasetEntry,
  Language,
} from '../types/foros';
import {
  calculateDatasetStats,
  formatBytesReadable,
  generateJsonlExport,
} from '../utils/forosLogic';

interface DatasetsViewProps {
  language: Language;
  datasets: DatasetEntry[];
  allocatedGb: number;
  onAddDataset: (entry: Omit<DatasetEntry, 'id' | 'updatedAt'>) => void;
  onUpdateDataset: (id: string, entry: Omit<DatasetEntry, 'id' | 'updatedAt'>) => void;
  onDeleteDataset: (id: string) => void;
  onToggleDatasetActive: (id: string) => void;
}

const CATEGORY_LABELS: Record<DatasetCategory, { bn: string; en: string }> = {
  identity: { bn: 'পরিচয়', en: 'Identity' },
  bengali: { bn: 'বাংলা ভাষা', en: 'Bengali' },
  coding: { bn: 'কোডিং', en: 'Coding' },
  education: { bn: 'শিক্ষা ও গণিত', en: 'Education' },
  business: { bn: 'ব্যবসা', en: 'Business' },
  custom: { bn: 'কাস্টম', en: 'Custom' },
};

export function DatasetsView({
  language,
  datasets,
  allocatedGb,
  onAddDataset,
  onUpdateDataset,
  onDeleteDataset,
  onToggleDatasetActive,
}: DatasetsViewProps) {
  const bn = language === 'bn';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DatasetCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DatasetCategory>('custom');
  const [prompt, setPrompt] = useState('');
  const [expectedResponse, setExpectedResponse] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const stats = useMemo(() => calculateDatasetStats(datasets), [datasets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return datasets.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q) ||
        item.expectedResponse.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [datasets, search, categoryFilter]);

  const openCreateForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('custom');
    setPrompt('');
    setExpectedResponse('');
    setTagsText('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (entry: DatasetEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setCategory(entry.category);
    setPrompt(entry.prompt);
    setExpectedResponse(entry.expectedResponse);
    setTagsText(entry.tags.join(', '));
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !prompt.trim() || !expectedResponse.trim()) {
      setFormError(
        bn
          ? 'অনুগ্রহ করে শিরোনাম, প্রশ্ন (Prompt) এবং নির্ভুল উত্তর লিখুন।'
          : 'Please fill in title, prompt, and verified answer.',
      );
      return;
    }
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload: Omit<DatasetEntry, 'id' | 'updatedAt'> = {
      title: title.trim(),
      category,
      prompt: prompt.trim(),
      expectedResponse: expectedResponse.trim(),
      tags,
      active: editingId
        ? (datasets.find((d) => d.id === editingId)?.active ?? true)
        : true,
    };

    if (editingId) {
      onUpdateDataset(editingId, payload);
    } else {
      onAddDataset(payload);
    }
    setIsFormOpen(false);
    setEditingId(null);
  };

  const handleExportJsonl = () => {
    const jsonl = generateJsonlExport(datasets);
    const blob = new Blob([jsonl], { type: 'application/jsonl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'foros-creation-ai-datasets.jsonl';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {bn ? 'Training datasets' : 'Training datasets'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {bn
              ? `বরাদ্দকৃত স্টোরেজ: ${allocatedGb} GB · এখানে যোগ করা প্রতিটি সক্রিয় তথ্য সরাসরি Foros Creation AI চ্যাটে নির্ভুলতা বাড়ায়।`
              : `Allocated budget: ${allocatedGb} GB · Every active entry directly grounds Foros Creation AI responses for higher accuracy.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportJsonl}
            disabled={stats.activeEntries === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{bn ? 'JSONL এক্সপোর্ট' : 'Export JSONL'}</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1f447e] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#163360] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{bn ? 'নতুন ডেটা যোগ করুন' : 'Add dataset entry'}</span>
          </button>
        </div>
      </div>

      {/* Inline Stats Bar */}
      <div className="grid grid-cols-2 divide-y divide-[#e3e8f0] overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500">{bn ? 'মোট এন্ট্রি' : 'Total entries'}</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{stats.totalEntries}</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500">{bn ? 'সক্রিয় গ্রাউন্ডিং' : 'Active in chat'}</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0a6c2f] tabular-nums">{stats.activeEntries}</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500">{bn ? 'আনুমানিক টোকেন' : 'Estimated tokens'}</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {stats.totalTokens.toLocaleString()}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500">{bn ? 'JSONL সাইজ / স্লট' : 'JSONL size / slot'}</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {formatBytesReadable(stats.totalBytes)}
            <span className="ml-1 text-xs font-normal text-slate-500">/ {allocatedGb} GB</span>
          </p>
        </div>
      </div>

      {/* Add / Edit Inline Drawer Form */}
      {isFormOpen && (
        <section
          aria-label={editingId ? 'Edit dataset entry' : 'Add new dataset entry'}
          className="rounded-2xl border border-[#1f447e]/30 bg-white p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId
                ? bn
                  ? 'ডেটাসেট এন্ট্রি সম্পাদনা করুন'
                  : 'Edit dataset entry'
                : bn
                  ? 'নতুন নির্ভুল প্রশ্নোত্তর (Q&A) যোগ করুন'
                  : 'Add verified Q&A training entry'}
            </h2>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label={bn ? 'ফর্ম বন্ধ করুন' : 'Close form'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {formError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {formError}
              </p>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="ds-title" className="block text-xs font-medium text-slate-700">
                  {bn ? 'শিরোনাম' : 'Title'}
                </label>
                <input
                  id="ds-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={bn ? 'যেমন: Foros Creation AI পরিচয়' : 'e.g., Product refund policy'}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                />
              </div>

              <div>
                <label htmlFor="ds-category" className="block text-xs font-medium text-slate-700">
                  {bn ? 'ক্যাটাগরি' : 'Category'}
                </label>
                <select
                  id="ds-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DatasetCategory)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
                >
                  {(Object.keys(CATEGORY_LABELS) as DatasetCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {bn ? CATEGORY_LABELS[key].bn : CATEGORY_LABELS[key].en}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="ds-prompt" className="block text-xs font-medium text-slate-700">
                {bn ? 'প্রশ্ন / ইনপুট প্রম্পট' : 'Prompt / user question'}
              </label>
              <textarea
                id="ds-prompt"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={bn ? 'ব্যবহারকারী কী প্রশ্ন করতে পারে?' : 'What might a user ask?'}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              />
            </div>

            <div>
              <label htmlFor="ds-response" className="block text-xs font-medium text-slate-700">
                {bn ? 'নির্ভুল ও যাচাইকৃত উত্তর' : 'Verified accurate response'}
              </label>
              <textarea
                id="ds-response"
                rows={3}
                value={expectedResponse}
                onChange={(e) => setExpectedResponse(e.target.value)}
                placeholder={bn ? 'মডেল ঠিক কোন তথ্য ব্যবহার করে উত্তর দেবে তা লিখুন…' : 'Write the exact ground-truth answer the model should learn…'}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              />
            </div>

            <div>
              <label htmlFor="ds-tags" className="block text-xs font-medium text-slate-700">
                {bn ? 'কীওয়ার্ড / ট্যাগ (কমা দিয়ে)' : 'Keywords / tags (comma separated)'}
              </label>
              <input
                id="ds-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="foros, 100gb, বাংলা, accuracy"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#1f447e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163360]"
              >
                {editingId ? (bn ? 'আপডেট করুন' : 'Save changes') : bn ? 'সংরক্ষণ করুন' : 'Save entry'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="dataset-search" className="sr-only">
            {bn ? 'ডেটাসেট খুঁজুন' : 'Search datasets'}
          </label>
          <input
            id="dataset-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={bn ? 'ডেটাসেট বা প্রশ্ন খুঁজুন…' : 'Search entries, prompts, or tags…'}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/60 p-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              categoryFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {bn ? 'সব' : 'All'}
          </button>
          {(Object.keys(CATEGORY_LABELS) as DatasetCategory[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategoryFilter(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                categoryFilter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {bn ? CATEGORY_LABELS[key].bn : CATEGORY_LABELS[key].en}
            </button>
          ))}
        </div>
      </div>

      {/* Dataset List Table */}
      <section className="overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {bn ? 'কোনো ট্রেনিং ডেটাসেট পাওয়া যায়নি।' : 'No matching dataset entries found.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {bn ? 'ফিল্টার পরিবর্তন করুন অথবা নতুন এন্ট্রি যোগ করুন।' : 'Adjust your search filter or add a new entry.'}
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1f447e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163360]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bn ? 'প্রথম এন্ট্রি যোগ করুন' : 'Add entry'}</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#eef2f6]">
            {filtered.map((entry) => (
              <article
                key={entry.id}
                className="flex flex-col gap-3 p-5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="text-[15px] font-semibold text-slate-900">{entry.title}</h3>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-500">
                      {bn ? CATEGORY_LABELS[entry.category].bn : CATEGORY_LABELS[entry.category].en}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className={`text-xs font-medium ${entry.active ? 'text-[#0a6c2f]' : 'text-slate-400'}`}>
                      {entry.active ? (bn ? 'সক্রিয়' : 'Active') : bn ? 'নিষ্ক্রিয়' : 'Paused'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">
                    <span className="font-medium text-slate-900">{bn ? 'প্রশ্ন:' : 'Q:'}</span> {entry.prompt}
                  </p>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    <span className="font-medium text-slate-800">{bn ? 'উত্তর:' : 'A:'}</span> {entry.expectedResponse}
                  </p>
                  {entry.tags.length > 0 && (
                    <p className="pt-0.5 text-xs text-slate-500">
                      {entry.tags.join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2 sm:pl-4">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={entry.active}
                      onChange={() => onToggleDatasetActive(entry.id)}
                      className="h-4 w-4 rounded border-slate-300 accent-[#0a6c2f]"
                    />
                    <span>{bn ? 'ব্যবহার করুন' : 'Use'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => openEditForm(entry)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-white hover:text-[#1f447e]"
                    aria-label={`${bn ? 'সম্পাদনা করুন' : 'Edit'}: ${entry.title}`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteDataset(entry.id)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700"
                    aria-label={`${bn ? 'মুছে ফেলুন' : 'Delete'}: ${entry.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
