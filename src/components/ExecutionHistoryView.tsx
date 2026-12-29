import { useMemo, useState } from 'react';
import { CloudUpload, Download, History, Search } from 'lucide-react';
import type { DriveWorkspaceMap, ExecutionAuditEntry, Language } from '../types/foros';
import { formatExecutionHistoryMarkdown } from '../utils/terminalLogic';
import { createOrUpdateDriveFile } from '../services/googleDrive';

interface ExecutionHistoryViewProps {
  language: Language;
  accessToken: string;
  entries: ExecutionAuditEntry[];
  driveWorkspace: DriveWorkspaceMap | null;
}

const STATUS_STYLE: Record<ExecutionAuditEntry['status'], string> = {
  success: 'bg-emerald-50 text-emerald-700',
  error: 'bg-red-50 text-red-700',
  stopped: 'bg-amber-50 text-amber-700',
  blocked: 'bg-slate-200 text-slate-700',
  pending_confirm: 'bg-blue-50 text-blue-700',
};

export function ExecutionHistoryView({
  language,
  accessToken,
  entries,
  driveWorkspace,
}: ExecutionHistoryViewProps) {
  const bn = language === 'bn';
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'manual' | 'ai'>('all');
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (modeFilter !== 'all' && e.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        e.commandOrAction.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        e.status.toLowerCase().includes(q)
      );
    });
  }, [entries, modeFilter, query]);

  const handleExportMarkdown = () => {
    const md = formatExecutionHistoryMarkdown(filtered);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `foros-execution-log-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSyncToDrive = async () => {
    if (!driveWorkspace) {
      setNotice(bn ? 'আগে Google Drive ওয়ার্কস্পেস চালু করুন।' : 'Initialize Google Drive workspace first.');
      return;
    }
    setSyncing(true);
    setNotice(null);
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      await createOrUpdateDriveFile(accessToken, {
        name: `execution-log-${stamp}.md`,
        content: formatExecutionHistoryMarkdown(filtered),
        mimeType: 'text/markdown',
        parentId: driveWorkspace.folders.executionLogs,
      });
      setNotice(bn ? 'লগ Google Drive Execution-Logs/ ফোল্ডারে সেভ হয়েছে।' : 'Saved to Google Drive Execution-Logs/.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-[#1f447e]" />
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                {bn ? 'এক্সিকিউশন হিস্ট্রি ও অডিট লগ' : 'Execution History & Audit Logs'}
              </h1>
              <p className="text-xs text-slate-500">
                {bn ? `মোট রেকর্ড: ${entries.length}` : `${entries.length} recorded event(s)`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => void handleSyncToDrive()}
              disabled={syncing}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0a6c2f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#085525]"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {syncing ? 'Saving…' : bn ? 'Drive-এ সেভ' : 'Sync to Drive'}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={bn ? 'কমান্ড বা স্ট্যাটাস খুঁজুন…' : 'Search commands or status…'}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs focus:border-[#1f447e] focus:outline-none"
            />
          </div>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'all' | 'manual' | 'ai')}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="all">{bn ? 'সব মোড' : 'All modes'}</option>
            <option value="manual">{bn ? 'ম্যানুয়াল' : 'Manual'}</option>
            <option value="ai">{bn ? 'AI মোড' : 'AI Mode'}</option>
          </select>
        </div>

        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">{bn ? 'সময়' : 'Time'}</th>
                <th className="px-4 py-2.5 font-semibold">{bn ? 'মোড' : 'Mode'}</th>
                <th className="px-4 py-2.5 font-semibold">{bn ? 'কমান্ড / টুল' : 'Command / Action'}</th>
                <th className="px-4 py-2.5 font-semibold">{bn ? 'স্ট্যাটাস' : 'Status'}</th>
                <th className="px-4 py-2.5 text-right font-semibold">{bn ? 'সময়কাল' : 'Duration'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    {bn ? 'এখনো কোনো এক্সিকিউশন লগ নেই।' : 'No execution logs yet.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {new Date(item.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5 font-semibold uppercase text-slate-700">{item.mode}</td>
                    <td className="max-w-[340px] truncate px-4 py-2.5 font-mono text-slate-900">
                      {item.commandOrAction}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[item.status]}`}>
                        {item.status}
                        {item.exitCode !== null ? ` (${item.exitCode})` : ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                      {item.durationMs}ms
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
