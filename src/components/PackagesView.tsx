import { useState } from 'react';
import { CheckCircle2, CloudUpload, Package, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import type {
  DriveWorkspaceMap,
  Language,
  PackageSpecRecord,
  TerminalBackendInfo,
} from '../types/foros';
import { createOrUpdateDriveFile } from '../services/googleDrive';

interface PackagesViewProps {
  language: Language;
  accessToken: string;
  backendInfo: TerminalBackendInfo | null;
  driveWorkspace: DriveWorkspaceMap | null;
  packageSpecs: PackageSpecRecord[];
  onRefreshRuntimes: () => void;
  onSaveSpec: (spec: PackageSpecRecord) => void;
}

const DEFAULT_SPECS: Record<'python' | 'node' | 'java', { filename: string; content: string }> = {
  python: {
    filename: 'requirements.txt',
    content: '# Python package specifications (stored in Google Drive Packages/Python/)\nrequests>=2.32.0\nfastapi>=0.115.0\n',
  },
  node: {
    filename: 'package.json',
    content: JSON.stringify(
      {
        name: 'foros-workspace-packages',
        version: '1.0.0',
        dependencies: {},
      },
      null,
      2,
    ),
  },
  java: {
    filename: 'pom.xml',
    content: `<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>ai.foros</groupId>\n  <artifactId>workspace-deps</artifactId>\n  <version>1.0.0</version>\n</project>\n`,
  },
};

export function PackagesView({
  language,
  accessToken,
  backendInfo,
  driveWorkspace,
  packageSpecs,
  onRefreshRuntimes,
  onSaveSpec,
}: PackagesViewProps) {
  const bn = language === 'bn';
  const [ecosystem, setEcosystem] = useState<'python' | 'node' | 'java'>('python');
  const existing = packageSpecs.find((s) => s.ecosystem === ecosystem);
  const [draft, setDraft] = useState<string>(existing?.content ?? DEFAULT_SPECS.python.content);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSwitchEcosystem = (next: 'python' | 'node' | 'java') => {
    setEcosystem(next);
    const found = packageSpecs.find((s) => s.ecosystem === next);
    setDraft(found?.content ?? DEFAULT_SPECS[next].content);
    setNotice(null);
    setError(null);
  };

  const handleSaveSpec = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    const filename = DEFAULT_SPECS[ecosystem].filename;

    try {
      // Save inside sandbox
      await fetch('/api/terminal/file', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ path: `packages/${ecosystem}/${filename}`, content: draft }),
      });

      // Persist specification in Google Drive Packages/<Ecosystem>/
      let driveFileId = existing?.driveFileId;
      if (driveWorkspace) {
        const folderKey =
          ecosystem === 'python'
            ? 'packagesPython'
            : ecosystem === 'node'
              ? 'packagesNode'
              : 'packagesJava';
        const uploaded = await createOrUpdateDriveFile(accessToken, {
          name: filename,
          content: draft,
          mimeType: filename.endsWith('.json') ? 'application/json' : filename.endsWith('.xml') ? 'application/xml' : 'text/plain',
          parentId: driveWorkspace.folders[folderKey],
          existingFileId: existing?.driveFileId,
        });
        driveFileId = uploaded.id;
      }

      onSaveSpec({
        id: `spec-${ecosystem}`,
        ecosystem,
        filename,
        content: draft,
        driveFileId,
        updatedAt: new Date().toISOString(),
      });

      setNotice(
        driveFileId
          ? bn
            ? `${filename} Google Drive (Packages/${ecosystem}/) ও স্যান্ডবক্সে সংরক্ষিত হয়েছে।`
            : `${filename} saved to sandbox and Google Drive Packages/${ecosystem}/.`
          : bn
            ? `${filename} স্যান্ডবক্সে সংরক্ষিত হয়েছে। Google Drive চালু করলে অটো-সিঙ্ক হবে।`
            : `${filename} saved to sandbox. Initialize Google Drive to persist specs.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save package specification.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Live Runtime Matrix */}
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {bn ? 'রানটাইম ও প্যাকেজ ম্যানেজমেন্ট' : 'Runtimes & Package Manager'}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {bn
                ? 'মেইন সার্ভারে সরাসরি কোনো প্যাকেজ বা apt ইনস্টল হয় না—প্যাকেজ স্পেক Google Drive-এ থাকে এবং Docker আইসোলেটেড ব্যাকএন্ডে রান হয়।'
                : 'Packages are never installed on the main server. Store specs in Google Drive and run isolated installs via /execution-backend.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshRuntimes}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {bn ? 'পুনরায় যাচাই' : 'Re-check'}
          </button>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {(backendInfo?.runtimes ?? []).map((rt) => (
            <div key={rt.id} className="flex items-start justify-between gap-2 rounded-xl border border-[#e3e8f0] bg-[#f8fafd] p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{rt.label}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                  {rt.version || rt.note || (bn ? 'Docker ব্যাকএন্ড প্রয়োজন' : 'Requires Docker backend')}
                </p>
              </div>
              {rt.available ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0a6c2f]" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            {bn
              ? 'নিরাপত্তা নীতি: apt/dpkg, pip ও npm ইনস্টল মূল সার্ভারে বন্ধ রাখা হয়েছে। সম্পূর্ণ আইসোলেটেড ইনস্টলের জন্য /execution-backend/docker-compose.yml ডিপ্লয় করুন এবং EXECUTION_BACKEND_URL সেট করুন।'
              : 'Security policy: apt/dpkg, global pip, and host npm installs are disabled on the main server. Deploy /execution-backend/docker-compose.yml and configure EXECUTION_BACKEND_URL for full per-user Docker installs.'}
          </p>
        </div>
      </section>

      {/* Recoverable Package Specifications (Persisted to Google Drive) */}
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-[#1f447e]" />
            <h2 className="text-base font-bold text-slate-900">
              {bn ? 'প্যাকেজ স্পেসিফিকেশন (Google Drive সিঙ্ক)' : 'Recoverable Package Specs (Google Drive)'}
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
            {(['python', 'node', 'java'] as const).map((eco) => (
              <button
                key={eco}
                type="button"
                onClick={() => handleSwitchEcosystem(eco)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  ecosystem === eco ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {eco === 'python' ? 'Python' : eco === 'node' ? 'Node.js' : 'Java'}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-2 font-mono text-xs text-slate-500">
          Foros-Creation-AI/Packages/{ecosystem === 'python' ? 'Python' : ecosystem === 'node' ? 'NodeJS' : 'Java'}/{DEFAULT_SPECS[ecosystem].filename}
        </p>

        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mt-3 h-56 w-full resize-y rounded-xl border border-slate-200 bg-[#0b1220] p-4 font-mono text-xs text-slate-100 focus:border-[#1f447e] focus:outline-none"
          spellCheck={false}
        />

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
        )}
        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => void handleSaveSpec()}
            disabled={saving}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0a6c2f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#085525] disabled:bg-slate-300"
          >
            <CloudUpload className="h-4 w-4" />
            {saving ? 'Saving…' : bn ? 'Drive ও স্যান্ডবক্সে সেভ করুন' : 'Save Spec to Drive'}
          </button>
        </div>
      </section>
    </div>
  );
}
