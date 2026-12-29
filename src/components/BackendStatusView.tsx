import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  HardDrive,
  RefreshCw,
  Rocket,
  Server,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { Language, PhotoEditorHealthResponse, SystemStatusResponse } from '../types/foros';

interface BackendStatusViewProps {
  language: Language;
  accessToken: string;
  onAuthExpired: () => void;
}

export function BackendStatusView({ language, accessToken, onAuthExpired }: BackendStatusViewProps) {
  const bn = language === 'bn';
  const [data, setData] = useState<SystemStatusResponse | null>(null);
  const [photoEditor, setPhotoEditor] = useState<PhotoEditorHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sysResp, photoResp] = await Promise.all([
        fetch('/api/system/status', {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
        fetch('/api/photo-editor/health?refresh=1', {
          headers: { Authorization: `Bearer ${accessToken}` },
        }).catch(() => null),
      ]);
      if (sysResp.status === 401) {
        onAuthExpired();
        return;
      }
      if (!sysResp.ok) {
        setError(`HTTP ${sysResp.status}`);
        return;
      }
      setData((await sysResp.json()) as SystemStatusResponse);
      if (photoResp && photoResp.ok) {
        setPhotoEditor((await photoResp.json()) as PhotoEditorHealthResponse);
      }
    } catch {
      setError(bn ? 'ব্যাকএন্ড স্ট্যাটাস পাওয়া যায়নি।' : 'Could not fetch live backend status.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, bn, onAuthExpired]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const indicators = data
    ? [
        { key: 'aiModel', title: 'AI Model', ready: data.indicators.aiModel.ready, detail: data.indicators.aiModel.label, icon: Cpu },
        { key: 'backend', title: 'Backend', ready: data.indicators.backend.ready, detail: data.indicators.backend.label, icon: Server },
        { key: 'terminal', title: 'Terminal', ready: data.indicators.terminal.ready, detail: data.indicators.terminal.label, icon: Terminal },
        { key: 'sandbox', title: 'Sandbox', ready: data.indicators.sandbox.ready, detail: data.indicators.sandbox.label, icon: ShieldCheck },
        { key: 'googleDrive', title: 'Google Drive', ready: data.indicators.googleDrive.ready, detail: data.indicators.googleDrive.label, icon: HardDrive },
        { key: 'github', title: 'GitHub', ready: data.indicators.github.ready, detail: data.indicators.github.label, icon: Activity },
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {bn ? 'ব্যাকএন্ড ও সিস্টেম স্ট্যাটাস' : 'Backend & System Status'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {bn
              ? 'সব সার্ভিস, রানটাইম, এনভায়রনমেন্ট ভ্যারিয়েবল ও Hugging Face ডিপ্লয়মেন্ট প্রস্তুতির লাইভ অবস্থা।'
              : 'Live health diagnostics for AI model, backend API, terminal sandbox, Google Drive, GitHub, and deployment configuration.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loading}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {bn ? 'আবার যাচাই করুন' : 'Refresh Diagnostics'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* 6 Status Indicators */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {loading && !data
          ? Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl border border-[#e3e8f0] bg-white p-4" />
            ))
          : indicators.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-[#e3e8f0] bg-white p-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-[#1f447e]" aria-hidden="true" />
                      <span className="text-xs font-bold text-slate-900">{item.title}</span>
                    </div>
                    <p className="mt-2 truncate font-mono text-xs text-slate-600">{item.detail}</p>
                  </div>
                  <span
                    className={`mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${
                      item.ready ? 'text-[#0a6c2f]' : 'text-amber-700'
                    }`}
                  >
                    {item.ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    {item.ready ? (bn ? 'সক্রিয়' : 'Ready') : bn ? 'সেটআপ বাকি' : 'Pending'}
                  </span>
                </div>
              );
            })}
      </section>

      {data && (
        <>
          {/* Deployment & Same-Origin Summary */}
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
              <div className="flex items-center gap-2">
                <Rocket className="h-4 w-4 text-[#0a6c2f]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {bn ? 'ডিপ্লয়মেন্ট ও আর্কিটেকচার' : 'Deployment & Same-Origin Config'}
                </h2>
              </div>
              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Environment</dt>
                  <dd className="font-mono font-semibold text-slate-800">{data.deployment.environment}</dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Hugging Face Space</dt>
                  <dd className="font-mono font-semibold text-slate-800">
                    {data.huggingFace.runningOnSpace ? 'Detected' : 'Local / Preview'}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">HF Actions Workflow</dt>
                  <dd className={`font-semibold ${data.huggingFace.workflowConfigured ? 'text-[#0a6c2f]' : 'text-slate-600'}`}>
                    {data.huggingFace.workflowConfigured ? 'Present (.github/workflows)' : 'Missing'}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Public Base URL</dt>
                  <dd className="truncate font-mono text-slate-800">
                    {data.deployment.publicBaseUrl ?? (bn ? 'Same-origin relative' : 'Same-origin relative')}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Internal Auth Secret</dt>
                  <dd className="font-mono text-slate-800">{data.deployment.internalSecretMode}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Structured AI Tools</dt>
                  <dd className="font-mono font-semibold text-[#1f447e]">{data.aiToolCount} registered</dd>
                </div>
              </dl>
            </div>

            {/* Sandbox Isolation Notice */}
            <div className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#1f447e]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {bn ? 'স্যান্ডবক্স নিরাপত্তা ও সীমা' : 'Sandbox Isolation & Limits'}
                </h2>
              </div>
              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Mode</dt>
                  <dd className="font-mono font-semibold text-slate-800">{data.indicators.sandbox.mode}</dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Timeout Limit</dt>
                  <dd className="font-mono text-slate-800">
                    {data.sandboxLimits.defaultTimeoutSec}s (max {data.sandboxLimits.maxTimeoutSec}s)
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Memory Limit</dt>
                  <dd className="font-mono text-slate-800">{data.sandboxLimits.memoryLimitMb} MB</dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Host Docker Socket</dt>
                  <dd className="font-semibold text-[#0a6c2f]">Never exposed</dd>
                </div>
                <div className="pt-1 text-xs leading-relaxed text-slate-600">
                  {data.indicators.sandbox.externalConfigured
                    ? bn
                      ? 'বাহ্যিক আইসোলেটেড স্যান্ডবক্স ওয়ার্কার সংযুক্ত।'
                      : 'Dedicated external isolated sandbox worker is configured.'
                    : bn
                      ? 'OpenJDK, Maven, Gradle ও apt-ভিত্তিক বিল্ডের জন্য আলাদা Docker স্যান্ডবক্স ওয়ার্কার (/sandbox/worker.py) ডিপ্লয় করুন। মেইন সার্ভারে কখনো অনিরাপদ প্যাকেজ ইনস্টল করা হয় না।'
                      : 'For OpenJDK, Maven, Gradle, and isolated pip builds, deploy /sandbox/worker.py using deployment/docker-compose.yml. FastAPI fails closed without silently falling back to unsafe host execution.'}
                </div>
              </dl>
            </div>
          </section>

          {/* Environment Variable Checklist (Booleans Only — Never Secrets) */}
          <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">
              {bn ? 'এনভায়রনমেন্ট ভ্যারিয়েবল চেকলিস্ট' : 'Environment Variables Checklist'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {bn
                ? 'নিরাপত্তার স্বার্থে কোনো গোপন মান এখানে প্রদর্শিত হয় না—শুধু কনফিগারেশন অবস্থা দেখানো হয়।'
                : 'Secret values are never returned to the browser—only boolean configuration status is shown.'}
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-semibold">Variable</th>
                    <th className="py-2 pr-4 font-semibold">Requirement</th>
                    <th className="py-2 pr-4 font-semibold">Scope</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.variables.map((v) => (
                    <tr key={v.name}>
                      <td className="py-2 pr-4 font-mono font-semibold text-slate-800">{v.name}</td>
                      <td className="py-2 pr-4 text-slate-600">{v.required ? 'Required' : 'Optional'}</td>
                      <td className="py-2 pr-4 font-mono text-slate-500">{v.scope}</td>
                      <td className="py-2">
                        <span
                          className={`font-semibold ${
                            v.configured ? 'text-[#0a6c2f]' : v.required ? 'text-red-600' : 'text-slate-500'
                          }`}
                        >
                          {v.configured ? 'Configured' : 'Not set'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {photoEditor && (
            <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {bn
                      ? 'ইউনিফায়েড ফটো এডিটিং ইঞ্জিন (Qwen/Qwen-Image-2.1)'
                      : 'Unified Photo Editing Engine (Qwen/Qwen-Image-2.1)'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">{photoEditor.readiness.reason}</p>
                </div>
                <span
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    photoEditor.readiness.canExecute
                      ? 'bg-emerald-50 text-[#0a6c2f]'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {photoEditor.readiness.mode}
                </span>
              </div>
              <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-slate-500">GPU / VRAM</dt>
                  <dd className="mt-1 font-mono font-semibold text-slate-800">
                    {photoEditor.hardware.gpuName
                      ? `${photoEditor.hardware.gpuName} (${Math.round((photoEditor.hardware.vramTotalMb ?? 0) / 1024)} GB)`
                      : 'No CUDA GPU (CPU only)'}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-slate-500">External Qwen Worker</dt>
                  <dd className="mt-1 font-mono font-semibold text-slate-800">
                    {photoEditor.externalWorker.configured
                      ? photoEditor.externalWorker.healthy
                        ? `Healthy (${photoEditor.externalWorker.urlLabel})`
                        : `Unreachable`
                      : 'Not configured'}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-slate-500">Queue Concurrency / Credits</dt>
                  <dd className="mt-1 font-mono font-semibold text-slate-800">
                    Max {photoEditor.queue.maxConcurrency} · No daily limit
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-slate-500">License & Paid Keys</dt>
                  <dd className="mt-1 font-semibold text-slate-800">
                    Qwen Research · Paid keys: None
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* Runtime Matrix */}
          <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">
              {bn ? 'প্রোবকৃত রানটাইম ও টুলস' : 'Detected Runtimes & Build Tools'}
            </h2>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {data.runtimes.map((rt) => (
                <div
                  key={rt.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{rt.label}</p>
                    <p className="truncate font-mono text-[11px] text-slate-500">
                      {rt.version || rt.note || 'Not installed'}
                    </p>
                  </div>
                  <span className={`shrink-0 font-semibold ${rt.available ? 'text-[#0a6c2f]' : 'text-slate-400'}`}>
                    {rt.available ? 'Available' : 'Missing'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
