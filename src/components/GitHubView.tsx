import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import type { GitHubRepoItem, GitHubStatusResponse, Language } from '../types/foros';
import { ConfirmActionModal } from './ConfirmActionModal';

interface GitHubViewProps {
  language: Language;
  accessToken: string;
  onAuthExpired: () => void;
  onOpenAndroidRelease?: () => void;
}

export function GitHubView({ language, accessToken, onAuthExpired, onOpenAndroidRelease }: GitHubViewProps) {
  const bn = language === 'bn';
  const [status, setStatus] = useState<GitHubStatusResponse | null>(null);
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Create repository form
  const [repoName, setRepoName] = useState('Foros-Creation-AI');
  const [repoDesc, setRepoDesc] = useState('Unified Foros Creation AI frontend, backend, sandbox, and Hugging Face deployment');
  const [repoPrivate, setRepoPrivate] = useState(true);

  // Push file form
  const [selectedRepo, setSelectedRepo] = useState('');
  const [filePath, setFilePath] = useState('notes/foros-update.md');
  const [fileContent, setFileContent] = useState('# Foros Creation AI\n\nSynced securely from the integrated workspace.\n');
  const [commitMessage, setCommitMessage] = useState('Update workspace note from Foros Creation AI');

  // Confirmation modal state
  const [pendingAction, setPendingAction] = useState<'create' | 'push' | null>(null);
  const [busy, setBusy] = useState(false);

  const loadGitHubData = useCallback(async () => {
    setLoading(true);
    try {
      const statusResp = await fetch('/api/github/status', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (statusResp.status === 401) {
        onAuthExpired();
        return;
      }
      const statusJson = (await statusResp.json()) as GitHubStatusResponse;
      setStatus(statusJson);

      if (statusJson.connected) {
        const reposResp = await fetch('/api/github/repos', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (reposResp.ok) {
          const reposJson = (await reposResp.json()) as { repos: GitHubRepoItem[] };
          const list = Array.isArray(reposJson.repos) ? reposJson.repos : [];
          setRepos(list);
          if (list.length > 0 && !selectedRepo) {
            setSelectedRepo(list[0].fullName);
          }
        }
      } else {
        setRepos([]);
      }
    } catch {
      setStatus({
        configured: false,
        connected: false,
        message: bn ? 'GitHub স্ট্যাটাস যাচাই করা যায়নি।' : 'Unable to reach GitHub status endpoint.',
      });
    } finally {
      setLoading(false);
    }
  }, [accessToken, bn, onAuthExpired, selectedRepo]);

  useEffect(() => {
    void loadGitHubData();
  }, [loadGitHubData]);

  const handleConfirm = async () => {
    if (!pendingAction) return;
    setBusy(true);
    setNotice(null);

    try {
      if (pendingAction === 'create') {
        const resp = await fetch('/api/github/create-repo', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: repoName.trim(),
            description: repoDesc.trim(),
            isPrivate: repoPrivate,
            confirmed: true,
          }),
        });
        if (resp.status === 401) {
          onAuthExpired();
          return;
        }
        const data = (await resp.json()) as { ok?: boolean; repo?: GitHubRepoItem; error?: string };
        if (!resp.ok || !data.ok || !data.repo) {
          setNotice({ kind: 'error', text: data.error || 'Could not create repository.' });
        } else {
          setNotice({
            kind: 'ok',
            text: bn
              ? `রিপোজিটরি তৈরি হয়েছে: ${data.repo.fullName}`
              : `Repository created: ${data.repo.fullName}`,
          });
          setSelectedRepo(data.repo.fullName);
          await loadGitHubData();
        }
      } else if (pendingAction === 'push') {
        const [owner, repo] = selectedRepo.split('/');
        if (!owner || !repo) {
          setNotice({ kind: 'error', text: bn ? 'প্রথমে একটি রিপোজিটরি নির্বাচন করুন।' : 'Select a target repository first.' });
          return;
        }
        const resp = await fetch('/api/github/push-file', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            owner,
            repo,
            filePath: filePath.trim(),
            content: fileContent,
            commitMessage: commitMessage.trim(),
            confirmed: true,
          }),
        });
        if (resp.status === 401) {
          onAuthExpired();
          return;
        }
        const data = (await resp.json()) as { ok?: boolean; htmlUrl?: string; error?: string };
        if (!resp.ok || !data.ok) {
          setNotice({ kind: 'error', text: data.error || 'Failed to push file.' });
        } else {
          setNotice({
            kind: 'ok',
            text: bn
              ? `সফলভাবে ${selectedRepo}/${filePath} কমিট করা হয়েছে।`
              : `Successfully committed ${filePath} to ${selectedRepo}.`,
          });
        }
      }
    } catch {
      setNotice({ kind: 'error', text: bn ? 'নেটওয়ার্ক ত্রুটি হয়েছে।' : 'Network error calling GitHub API.' });
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  };

  const requiredSecrets = [
    { name: 'GITHUB_TOKEN', desc: bn ? 'সার্ভার-সাইড GitHub API অ্যাক্সেসের জন্য (Environment Secret)' : 'Server-side secret for GitHub repo & commit API (never in browser)' },
    { name: 'HF_TOKEN', desc: bn ? 'GitHub Actions থেকে Hugging Face Spaces ডিপ্লয়ের টোকেন' : 'GitHub Repository Secret with Hugging Face write permission' },
    { name: 'HF_USERNAME', desc: bn ? 'আপনার Hugging Face ইউজারনেম বা অর্গানাইজেশন' : 'Your Hugging Face account or organization slug' },
    { name: 'HF_SPACE_NAME', desc: bn ? 'টার্গেট Docker Space-এর নাম' : 'Target Hugging Face Docker Space name' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {bn ? 'GitHub ও Hugging Face ডিপ্লয়মেন্ট' : 'GitHub & Hugging Face Deployment'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {bn
              ? 'একই রিপোজিটরি থেকে ফ্রন্টএন্ড, ব্যাকএন্ড, স্যান্ডবক্স ও Hugging Face Spaces ডিপ্লয়মেন্ট পরিচালনা করুন। সব টোকেন সার্ভারেই সুরক্ষিত থাকে।'
              : 'Manage your unified repository and automated Hugging Face Spaces workflow. Tokens remain strictly server-side.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenAndroidRelease && (
            <button
              type="button"
              onClick={onOpenAndroidRelease}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0a6c2f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#085424]"
            >
              <Rocket className="h-3.5 w-3.5" />
              {bn ? 'Android .aab / .apk জেনারেটর' : 'Android .aab / .apk Generator'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadGitHubData()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {bn ? 'রিফ্রেশ' : 'Refresh Status'}
          </button>
        </div>
      </div>

      {/* Live GitHub Connection Status */}
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                status?.connected ? 'bg-emerald-50 text-[#0a6c2f]' : 'bg-slate-100 text-slate-500'
              }`}
            >
              {status?.connected ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                {loading
                  ? bn ? 'সংযোগ যাচাই হচ্ছে…' : 'Checking GitHub API…'
                  : status?.connected
                    ? bn ? `সংযুক্ত: @${status.login ?? 'github'}` : `Connected as @${status.login ?? 'github'}`
                    : bn ? 'GitHub সংযুক্ত নয়' : 'GitHub Not Connected'}
              </p>
              <p className="text-xs text-slate-600">{status?.message}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-[#1f447e]" />
            <span>{bn ? 'পাসওয়ার্ড বা ব্রাউজার টোকেন সংরক্ষণ করা হয় না' : 'No passwords or browser-stored tokens'}</span>
          </div>
        </div>

        {notice && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-[#0a6c2f]'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {notice.text}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Create Repository */}
        <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#1f447e]" />
            <h2 className="text-sm font-bold text-slate-900">
              {bn ? 'নতুন রিপোজিটরি তৈরি করুন' : 'Create Unified Repository'}
            </h2>
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {bn ? 'রিপোজিটরির নাম' : 'Repository Name'}
              </label>
              <input
                type="text"
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {bn ? 'বিবরণ' : 'Description'}
              </label>
              <input
                type="text"
                value={repoDesc}
                onChange={(e) => setRepoDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={repoPrivate}
                onChange={(e) => setRepoPrivate(e.target.checked)}
                className="rounded border-slate-300"
              />
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              {bn ? 'প্রাইভেট রিপোজিটরি হিসেবে তৈরি করুন' : 'Create as private repository'}
            </label>
            <button
              type="button"
              disabled={!status?.connected || !repoName.trim()}
              onClick={() => setPendingAction('create')}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#1f447e] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163360] disabled:bg-slate-200 disabled:text-slate-500"
            >
              <GitBranch className="h-4 w-4" />
              {bn ? 'নিশ্চিত করে রিপোজিটরি তৈরি করুন' : 'Create Repository (Confirm)'}
            </button>
          </div>
        </section>

        {/* Push File / Commit */}
        <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#1f447e]" />
            <h2 className="text-sm font-bold text-slate-900">
              {bn ? 'ফাইল কমিট ও পুশ করুন' : 'Push File Commit'}
            </h2>
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {bn ? 'টার্গেট রিপোজিটরি' : 'Target Repository'}
              </label>
              <select
                value={selectedRepo}
                onChange={(e) => setSelectedRepo(e.target.value)}
                disabled={repos.length === 0}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
              >
                {repos.length === 0 ? (
                  <option value="">{bn ? 'কোনো সংযুক্ত রিপোজিটরি পাওয়া যায়নি' : 'No connected repositories yet'}</option>
                ) : (
                  repos.map((r) => (
                    <option key={r.id} value={r.fullName}>
                      {r.fullName} {r.private ? '(private)' : '(public)'}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {bn ? 'ফাইল পাথ' : 'File Path'}
                </label>
                <input
                  type="text"
                  value={filePath}
                  onChange={(e) => setFilePath(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {bn ? 'কমিট মেসেজ' : 'Commit Message'}
                </label>
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {bn ? 'ফাইলের কন্টেন্ট' : 'File Content'}
              </label>
              <textarea
                rows={3}
                value={fileContent}
                onChange={(e) => setFileContent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <button
              type="button"
              disabled={!status?.connected || !selectedRepo || !filePath.trim()}
              onClick={() => setPendingAction('push')}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#0a6c2f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#085424] disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Upload className="h-4 w-4" />
              {bn ? 'নিশ্চিত করে কমিট পুশ করুন' : 'Push Commit (Confirm)'}
            </button>
          </div>
        </section>
      </div>

      {/* Repositories list */}
      {repos.length > 0 && (
        <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
          <h2 className="text-sm font-bold text-slate-900">
            {bn ? 'সংযুক্ত GitHub রিপোজিটরি' : 'Connected Repositories'}
          </h2>
          <div className="mt-3 divide-y divide-slate-100">
            {repos.slice(0, 12).map((repo) => (
              <div key={repo.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-semibold text-slate-900">{repo.fullName}</p>
                  <p className="truncate text-xs text-slate-500">{repo.description || '—'}</p>
                </div>
                <a
                  href={repo.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1f447e] hover:underline"
                >
                  {bn ? 'GitHub-এ দেখুন' : 'Open'}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hugging Face Deployment Workflow */}
      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex items-center gap-2">
          <Rocket className="h-4 w-4 text-[#0a6c2f]" />
          <h2 className="text-sm font-bold text-slate-900">
            {bn ? 'Hugging Face Spaces স্বয়ংক্রিয় ডিপ্লয়মেন্ট ওয়ার্কফ্লো' : 'Hugging Face Spaces Deployment Workflow'}
          </h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          {bn
            ? 'রিপোজিটরির `.github/workflows/deploy-huggingface.yml` প্রতিটি `main` পুশে ইউনিট টেস্ট, ফ্রন্টএন্ড বিল্ড ও Python সিনট্যাক্স যাচাই করে স্বয়ংক্রিয়ভাবে Docker Space (port 7860)-এ ডিপ্লয় করবে।'
            : 'Every push to main triggers .github/workflows/deploy-huggingface.yml to run unit tests, build dist/, syntax-check Python modules, and deploy to your Hugging Face Docker Space (port 7860).'}
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4 font-semibold">Secret / Variable</th>
                <th className="py-2 font-semibold">{bn ? 'ব্যবহার' : 'Purpose'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requiredSecrets.map((s) => (
                <tr key={s.name}>
                  <td className="py-2 pr-4 font-mono font-semibold text-slate-800">{s.name}</td>
                  <td className="py-2 text-slate-600">{s.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmActionModal
        open={pendingAction !== null}
        title={
          pendingAction === 'create'
            ? bn ? 'GitHub রিপোজিটরি তৈরি নিশ্চিত করুন' : 'Confirm Repository Creation'
            : bn ? 'GitHub কমিট পুশ নিশ্চিত করুন' : 'Confirm File Commit Push'
        }
        description={
          pendingAction === 'create'
            ? bn
              ? `আপনার GitHub অ্যাকাউন্টে "${repoName}" (${repoPrivate ? 'private' : 'public'}) রিপোজিটরি তৈরি করা হবে।`
              : `This will create "${repoName}" (${repoPrivate ? 'private' : 'public'}) under your authenticated GitHub account.`
            : bn
              ? `"${selectedRepo}" রিপোজিটরিতে "${filePath}" ফাইলটি কমিট ও পুশ করা হবে।`
              : `This will commit "${filePath}" directly to "${selectedRepo}" with message "${commitMessage}".`
        }
        commandPreview={
          pendingAction === 'create'
            ? `POST /user/repos  { name: "${repoName}", private: ${repoPrivate} }`
            : `PUT /repos/${selectedRepo}/contents/${filePath}`
        }
        confirmLabel={bn ? 'নিশ্চিত ও সম্পন্ন করুন' : 'Confirm & Proceed'}
        cancelLabel={bn ? 'বাতিল' : 'Cancel'}
        destructive={false}
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
