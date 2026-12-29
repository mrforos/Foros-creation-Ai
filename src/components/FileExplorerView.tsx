import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  Folder,
  FolderPlus,
  Link,
  PackageCheck,
  Play,
  RefreshCw,
  Save,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { DriveWorkspaceMap, Language, SandboxFileEntry } from '../types/foros';
import { createOrUpdateDriveFile } from '../services/googleDrive';
import { ConfirmActionModal } from './ConfirmActionModal';

interface FileExplorerViewProps {
  language: Language;
  accessToken: string;
  driveWorkspace: DriveWorkspaceMap | null;
  onRunInTerminal: (command: string) => void;
  onAuthExpired: () => void;
}

export function FileExplorerView({
  language,
  accessToken,
  driveWorkspace,
  onRunInTerminal,
  onAuthExpired,
}: FileExplorerViewProps) {
  const bn = language === 'bn';
  const [cwd, setCwd] = useState('');
  const [items, setItems] = useState<SandboxFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [saving, setSaving] = useState(false);

  const [newName, setNewName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SandboxFileEntry | null>(null);
  const [showLinks, setShowLinks] = useState(true);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = async (text: string, key: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      // fallback
    }
  };

  const loadDirectory = async (targetDir: string) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/terminal/files?path=${encodeURIComponent(targetDir)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.status === 401) {
        onAuthExpired();
        return;
      }
      const data = (await resp.json()) as { items?: SandboxFileEntry[]; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Could not load directory.');
      setItems(data.items ?? []);
      setCwd(targetDir);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read files.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectory('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const openFile = async (entry: SandboxFileEntry) => {
    if (entry.type === 'directory') {
      void loadDirectory(entry.path);
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const resp = await fetch(`/api/terminal/file?path=${encodeURIComponent(entry.path)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.status === 401) {
        onAuthExpired();
        return;
      }
      const data = (await resp.json()) as { content?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Could not read file.');
      setSelectedPath(entry.path);
      setEditorContent(data.content ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open file.');
    }
  };

  const handleSaveFile = async () => {
    if (!selectedPath) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await fetch('/api/terminal/file', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ path: selectedPath, content: editorContent }),
      });
      if (resp.status === 401) {
        onAuthExpired();
        return;
      }
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Save failed.');
      setNotice(bn ? 'ফাইল সংরক্ষিত হয়েছে।' : 'File saved inside sandbox.');
      void loadDirectory(cwd);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save file.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFile = async () => {
    const clean = newName.trim();
    if (!clean) return;
    const rel = cwd ? `${cwd}/${clean}` : clean;
    const resp = await fetch('/api/terminal/file', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ path: rel, content: '' }),
    });
    if (resp.ok) {
      setNewName('');
      await loadDirectory(cwd);
      setSelectedPath(rel);
      setEditorContent('');
    } else {
      const d = await resp.json().catch(() => ({}));
      setError(d.error || 'Could not create file.');
    }
  };

  const handleCreateFolder = async () => {
    const clean = newName.trim();
    if (!clean) return;
    const rel = cwd ? `${cwd}/${clean}` : clean;
    const resp = await fetch('/api/terminal/mkdir', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ path: rel }),
    });
    if (resp.ok) {
      setNewName('');
      await loadDirectory(cwd);
    } else {
      const d = await resp.json().catch(() => ({}));
      setError(d.error || 'Could not create folder.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    const resp = await fetch('/api/terminal/file', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ path: target.path, confirmed: true }),
    });
    if (resp.ok) {
      if (selectedPath === target.path) {
        setSelectedPath(null);
        setEditorContent('');
      }
      await loadDirectory(cwd);
      setNotice(bn ? `"${target.name}" মুছে ফেলা হয়েছে।` : `Deleted "${target.name}".`);
    }
  };

  const handleSyncFileToDrive = async () => {
    if (!selectedPath || !driveWorkspace) {
      setError(bn ? 'আগে Google Drive ওয়ার্কস্পেস চালু করুন।' : 'Initialize Google Drive workspace first.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const fileName = selectedPath.split('/').pop() || selectedPath;
      await createOrUpdateDriveFile(accessToken, {
        name: fileName,
        content: editorContent,
        parentId: driveWorkspace.folders.sourceCode,
      });
      setNotice(
        bn
          ? `"${fileName}" Google Drive Source-Code ফোল্ডারে সেভ হয়েছে।`
          : `Saved "${fileName}" to Google Drive Source-Code/.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive sync failed.');
    } finally {
      setSaving(false);
    }
  };

  const breadcrumbs = cwd ? cwd.split('/').filter(Boolean) : [];
  const runCmdForFile = (filePath: string) => {
    if (filePath.endsWith('.py')) return `python3 ${filePath}`;
    if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return `node ${filePath}`;
    if (filePath.endsWith('.cpp')) return `g++ ${filePath} -o app_out`;
    return `cat ${filePath}`;
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      {/* Direct APK & AAB Quick Download Banner & Link Viewer */}
      <section className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0a6c2f] text-white">
              <Download className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {bn ? 'ডাইরেক্ট রিলিজ APK ও AAB ডাউনলোড কেন্দ্র' : 'Direct Release APK & AAB Download Center'}
              </h2>
              <p className="text-xs text-slate-600">
                {bn
                  ? 'কোড বা ফাইল অপশন থেকে যেকোনো সময় সরাসরি ডাউনলোড করুন অথবা সরাসরি লিংক কপি করুন।'
                  : 'Download release binaries directly or copy the direct links to your clipboard.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/Foros-Creation-AI-1.0.0-release.apk"
              download="Foros-Creation-AI-1.0.0-release.apk"
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#0a6c2f] px-4 py-2 text-xs font-bold text-white hover:bg-[#085424]"
            >
              <Download className="h-4 w-4" />
              {bn ? 'ডাউনলোড APK (.apk)' : 'DOWNLOAD APK (.apk)'}
            </a>
            <a
              href="/Foros-Creation-AI-1.0.0-release.aab"
              download="Foros-Creation-AI-1.0.0-release.aab"
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#1f447e] px-4 py-2 text-xs font-bold text-white hover:bg-[#163360]"
            >
              <Download className="h-4 w-4" />
              {bn ? 'ডাউনলোড AAB (.aab)' : 'DOWNLOAD AAB (.aab)'}
            </a>
            <button
              type="button"
              onClick={() => setShowLinks(!showLinks)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Link className="h-3.5 w-3.5 text-[#1f447e]" />
              {showLinks ? (bn ? 'লিংক লুকান' : 'Hide Links') : (bn ? 'লিংক দেখুন' : 'Show Links')}
            </button>
          </div>
        </div>

        {/* Detailed direct download link boxes */}
        {showLinks && (
          <div className="mt-2 space-y-2 border-t border-emerald-200/80 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 p-2.5 ring-1 ring-slate-200">
              <div className="flex items-center gap-2">
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0a6c2f]">
                  APK LINK
                </span>
                <span className="font-mono text-xs text-slate-800 select-all truncate max-w-[280px] sm:max-w-[420px] md:max-w-none">
                  {typeof window !== 'undefined' ? `${window.location.origin}/Foros-Creation-AI-1.0.0-release.apk` : '/Foros-Creation-AI-1.0.0-release.apk'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const u = `${window.location.origin}/Foros-Creation-AI-1.0.0-release.apk`;
                    void copyToClipboard(u, 'apk-banner');
                  }}
                  className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  {copiedKey === 'apk-banner' ? (
                    <>
                      <Check className="h-3 w-3 text-[#0a6c2f]" />
                      <span className="text-[#0a6c2f]">{bn ? 'কপি হয়েছে' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{bn ? 'কপি লিংক' : 'Copy Link'}</span>
                    </>
                  )}
                </button>
                <a
                  href="/Foros-Creation-AI-1.0.0-release.apk"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  title="Open APK link"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 p-2.5 ring-1 ring-slate-200">
              <div className="flex items-center gap-2">
                <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1f447e]">
                  AAB LINK
                </span>
                <span className="font-mono text-xs text-slate-800 select-all truncate max-w-[280px] sm:max-w-[420px] md:max-w-none">
                  {typeof window !== 'undefined' ? `${window.location.origin}/Foros-Creation-AI-1.0.0-release.aab` : '/Foros-Creation-AI-1.0.0-release.aab'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const u = `${window.location.origin}/Foros-Creation-AI-1.0.0-release.aab`;
                    void copyToClipboard(u, 'aab-banner');
                  }}
                  className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  {copiedKey === 'aab-banner' ? (
                    <>
                      <Check className="h-3 w-3 text-[#0a6c2f]" />
                      <span className="text-[#0a6c2f]">{bn ? 'কপি হয়েছে' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{bn ? 'কপি লিংক' : 'Copy Link'}</span>
                    </>
                  )}
                </button>
                <a
                  href="/Foros-Creation-AI-1.0.0-release.aab"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  title="Open AAB link"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      {/* Left: File Tree */}
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-4">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-bold text-slate-900">
            {bn ? 'ফাইল এক্সপ্লোরার' : 'File Explorer'}
          </h1>
          <button
            type="button"
            onClick={() => void loadDirectory(cwd)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Refresh files"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Breadcrumbs */}
        <div className="mt-3 flex flex-wrap items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
          <button
            type="button"
            onClick={() => void loadDirectory('')}
            className="font-mono font-semibold text-[#1f447e] hover:underline"
          >
            sandbox
          </button>
          {breadcrumbs.map((seg, idx) => {
            const target = breadcrumbs.slice(0, idx + 1).join('/');
            return (
              <span key={target} className="inline-flex items-center gap-1">
                <ChevronRight className="h-3 w-3 text-slate-400" />
                <button
                  type="button"
                  onClick={() => void loadDirectory(target)}
                  className="font-mono text-slate-700 hover:underline"
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </div>

        {/* New File / Folder Input */}
        <div className="mt-3 flex gap-1.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={bn ? 'নতুন ফাইল বা ফোল্ডার' : 'New file or folder'}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#1f447e] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCreateFile()}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
            title={bn ? 'নতুন ফাইল' : 'New file'}
          >
            <FilePlus2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleCreateFolder()}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
            title={bn ? 'নতুন ফোল্ডার' : 'New folder'}
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        <ul className="mt-4 max-h-[420px] space-y-1 overflow-y-auto">
          {items.length === 0 && !loading && (
            <li className="rounded-lg bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
              {bn ? 'এই ফোল্ডারে কোনো ফাইল নেই।' : 'This folder is empty.'}
            </li>
          )}
          {items.map((item) => (
            <li
              key={item.path}
              className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs ${
                selectedPath === item.path ? 'bg-[#eef3fa] text-[#1f447e]' : 'hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => void openFile(item)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {item.type === 'directory' ? (
                  <Folder className="h-4 w-4 shrink-0 text-[#1f447e]" />
                ) : (
                  <FileCode2 className="h-4 w-4 shrink-0 text-slate-500" />
                )}
                <span className="truncate font-mono">{item.name}</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(item)}
                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                aria-label={`Delete ${item.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Right: Code Editor */}
      <section className="flex flex-col rounded-2xl border border-[#e3e8f0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h2 className="truncate font-mono text-sm font-semibold text-slate-900">
              {selectedPath || (bn ? 'এডিট করতে বাম দিক থেকে ফাইল নির্বাচন করুন' : 'Select a file to edit')}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Always-visible Export Menu in Code Section */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0a6c2f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085424] shadow-xs"
                title={bn ? 'এক্সপোর্ট মেনু (APK / AAB)' : 'Export Menu (APK / AAB)'}
                data-testid="code-export-menu-btn"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{bn ? 'এক্সপোর্ট মেনু' : 'Export Menu'}</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {exportMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-1.5 w-72 z-50 rounded-xl border border-slate-200 bg-white p-2 shadow-2xl ring-1 ring-slate-900/5"
                  data-testid="code-export-dropdown"
                >
                  <div className="border-b border-slate-100 px-2.5 py-1.5">
                    <p className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                      {bn ? 'রিলিজ ও কোড এক্সপোর্ট' : 'Release & Code Export'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {bn ? 'সরাসরি ডিভাইসে ইনস্টল বা প্লে স্টোরে জমা' : 'Direct install or Google Play submit'}
                    </p>
                  </div>
                  <div className="mt-1 space-y-1">
                    <a
                      href="/Foros-Creation-AI-1.0.0-release.apk"
                      download="Foros-Creation-AI-1.0.0-release.apk"
                      onClick={() => setExportMenuOpen(false)}
                      className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-[#0a6c2f]"
                      data-testid="export-apk-option"
                    >
                      <div className="flex items-center gap-2">
                        <Smartphone className="h-4 w-4 text-[#0a6c2f]" />
                        <div>
                          <span className="font-bold text-slate-900 block">{bn ? 'ডাউনলোড APK (.apk)' : 'Download APK (.apk)'}</span>
                          <span className="text-[10px] text-slate-500 block">{bn ? 'Android ফোনে সরাসরি ইনস্টল' : 'Direct Android device install'}</span>
                        </div>
                      </div>
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                    </a>

                    <a
                      href="/Foros-Creation-AI-1.0.0-release.aab"
                      download="Foros-Creation-AI-1.0.0-release.aab"
                      onClick={() => setExportMenuOpen(false)}
                      className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-[#1f447e]"
                      data-testid="export-aab-option"
                    >
                      <div className="flex items-center gap-2">
                        <PackageCheck className="h-4 w-4 text-[#1f447e]" />
                        <div>
                          <span className="font-bold text-slate-900 block">{bn ? 'ডাউনলোড AAB (.aab)' : 'Download AAB (.aab)'}</span>
                          <span className="text-[10px] text-slate-500 block">{bn ? 'গুগল প্লে স্টোর বান্ডিল' : 'Google Play App Bundle'}</span>
                        </div>
                      </div>
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                    </a>

                    <a
                      href="/Foros-Creation-AI-Release.zip"
                      download="Foros-Creation-AI-Release.zip"
                      onClick={() => setExportMenuOpen(false)}
                      className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      data-testid="export-zip-option"
                    >
                      <div className="flex items-center gap-2">
                        <Download className="h-4 w-4 text-slate-600" />
                        <div>
                          <span className="font-semibold text-slate-900 block">{bn ? 'সম্পূর্ণ রিলিজ প্যাকেজ (.zip)' : 'Full Release Bundle (.zip)'}</span>
                          <span className="text-[10px] text-slate-500 block">APK + AAB + Source</span>
                        </div>
                      </div>
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                    </a>

                    <a
                      href="/api/android/download-source"
                      download="Foros-Creation-AI-Android-Studio-Project.zip"
                      onClick={() => setExportMenuOpen(false)}
                      className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      data-testid="export-source-option"
                    >
                      <div className="flex items-center gap-2">
                        <FileCode2 className="h-4 w-4 text-slate-600" />
                        <div>
                          <span className="font-semibold text-slate-900 block">{bn ? 'Android Studio সোর্স (.zip)' : 'Android Studio Source (.zip)'}</span>
                          <span className="text-[10px] text-slate-500 block">{bn ? 'Kotlin সোর্স প্রজেক্ট' : 'Native Kotlin project'}</span>
                        </div>
                      </div>
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                    </a>
                  </div>

                  <div className="mt-1 border-t border-slate-100 pt-1.5 flex gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const u = `${window.location.origin}/Foros-Creation-AI-1.0.0-release.apk`;
                        void copyToClipboard(u, 'menu-apk');
                      }}
                      className="flex-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      {copiedKey === 'menu-apk' ? 'Copied APK Link!' : 'Copy APK Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const u = `${window.location.origin}/Foros-Creation-AI-1.0.0-release.aab`;
                        void copyToClipboard(u, 'menu-aab');
                      }}
                      className="flex-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      {copiedKey === 'menu-aab' ? 'Copied AAB Link!' : 'Copy AAB Link'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Direct Quick Download Buttons */}
            <a
              href="/Foros-Creation-AI-1.0.0-release.apk"
              download="Foros-Creation-AI-1.0.0-release.apk"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0a6c2f] bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-[#0a6c2f] hover:bg-emerald-100"
              title={bn ? 'সরাসরি APK ডাউনলোড' : 'Direct APK Download'}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>APK (.apk)</span>
            </a>
            <a
              href="/Foros-Creation-AI-1.0.0-release.aab"
              download="Foros-Creation-AI-1.0.0-release.aab"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#1f447e] bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-[#1f447e] hover:bg-blue-100"
              title={bn ? 'সরাসরি AAB ডাউনলোড' : 'Direct AAB Download'}
            >
              <PackageCheck className="h-3.5 w-3.5" />
              <span>AAB (.aab)</span>
            </a>

            {selectedPath && (
              <>
                <button
                  type="button"
                  onClick={() => onRunInTerminal(runCmdForFile(selectedPath))}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0b1220] px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-slate-800"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {bn ? 'টার্মিনালে রান' : 'Run'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncFileToDrive()}
                  disabled={saving}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-[#0a6c2f]" />
                  {bn ? 'Drive-এ সেভ' : 'Sync to Drive'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveFile()}
                  disabled={saving}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1f447e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163360]"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving…' : bn ? 'সেভ' : 'Save'}
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <textarea
          value={editorContent}
          onChange={(e) => setEditorContent(e.target.value)}
          disabled={!selectedPath}
          placeholder={bn ? 'সোর্স কোড বা কনফিগারেশন…' : 'Source code or configuration…'}
          className="mt-3 min-h-[380px] flex-1 resize-y rounded-xl border border-slate-200 bg-[#0b1220] p-4 font-mono text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:border-[#1f447e] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
          spellCheck={false}
        />
      </section>
      </div>

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title={bn ? 'ফাইল মুছে ফেলবেন?' : 'Delete item?'}
        description={
          deleteTarget
            ? bn
              ? `"${deleteTarget.path}" স্যান্ডবক্স থেকে স্থায়ীভাবে মুছে ফেলা হবে।`
              : `This will permanently delete "${deleteTarget.path}" from your sandbox workspace.`
            : ''
        }
        confirmLabel={bn ? 'মুছে ফেলুন' : 'Delete'}
        cancelLabel={bn ? 'বাতিল' : 'Cancel'}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
