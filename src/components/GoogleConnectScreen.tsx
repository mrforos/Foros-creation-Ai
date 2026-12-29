import { Download, FolderGit2, HardDrive, Lock, Terminal } from 'lucide-react';
import type { Language } from '../types/foros';
import { ForosLogo } from './ForosLogo';

interface GoogleConnectScreenProps {
  language: Language;
  isSigningIn: boolean;
  notice: string | null;
  onSignIn: () => void;
  onToggleLanguage: (lang: Language) => void;
}

export function GoogleConnectScreen({
  language,
  isSigningIn,
  notice,
  onSignIn,
  onToggleLanguage,
}: GoogleConnectScreenProps) {
  const bn = language === 'bn';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f5f7fb] px-4 py-10">
      <div className="w-full max-w-xl rounded-2xl border border-[#e3e8f0] bg-white p-6 shadow-sm sm:p-10">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <ForosLogo size={48} />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Foros Creation AI
              </h1>
              <span className="mt-1 inline-block rounded-full bg-[#dff5e6] px-2.5 py-0.5 text-xs font-semibold text-[#0a6c2f]">
                {bn ? 'নিজস্ব AI প্রকল্প · 100 GB' : 'Personal AI Project · 100 GB'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onToggleLanguage('bn')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onToggleLanguage('en')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                !bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              English
            </button>
          </div>
        </div>

        <p className="mt-6 text-sm leading-relaxed text-slate-600 sm:text-[15px]">
          {bn
            ? 'আপনার Google অ্যাকাউন্ট সংযুক্ত করে ইন্টিগ্রেটেড AI ও ম্যানুয়াল টার্মিনাল, আইসোলেটেড কোড এক্সিকিউশন এবং আপনার ব্যক্তিগত Google Drive ওয়ার্কস্পেস (Foros-Creation-AI/) চালু করুন।'
            : 'Connect your Google account to unlock the integrated AI & Manual Terminal, isolated code execution sandbox, and your persistent Google Drive workspace (Foros-Creation-AI/).'}
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#e3e8f0] bg-[#f8fafd] p-3.5">
            <Terminal className="h-4 w-4 text-[#1f447e]" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-slate-900">
              {bn ? 'AI ও ম্যানুয়াল টার্মিনাল' : 'AI & Manual Terminal'}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              {bn ? 'Python, Node.js, C/C++, Git ও লাইভ আউটপুট' : 'Python, Node.js, C/C++, Git & live streaming'}
            </p>
          </div>
          <div className="rounded-xl border border-[#e3e8f0] bg-[#f8fafd] p-3.5">
            <HardDrive className="h-4 w-4 text-[#0a6c2f]" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-slate-900">
              {bn ? 'Google Drive ওয়ার্কস্পেস' : 'Google Drive Workspace'}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              {bn ? 'প্রজেক্ট, কোড, লগ ও ব্যাকআপ স্থায়ীভাবে সংরক্ষণ' : 'Persist projects, code, logs & backups'}
            </p>
          </div>
          <div className="rounded-xl border border-[#e3e8f0] bg-[#f8fafd] p-3.5">
            <FolderGit2 className="h-4 w-4 text-[#1f447e]" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-slate-900">
              {bn ? 'নিরাপদ আইসোলেশন' : 'Sandboxed Isolation'}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              {bn ? 'প্রতিটি ধ্বংসাত্মক কাজের আগে অনুমতি' : 'Explicit approval for risky actions'}
            </p>
          </div>
        </div>

        {notice && (
          <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            {notice}
          </div>
        )}

        <div className="mt-7 flex flex-col items-center">
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="flex min-h-[46px] w-full max-w-xs items-center justify-center gap-3 rounded-lg border border-[#747775] bg-white px-5 py-2.5 text-sm font-medium text-[#1f1f1f] shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e] disabled:opacity-60"
          >
            <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            <span>
              {isSigningIn
                ? bn
                  ? 'সংযুক্ত হচ্ছে…'
                  : 'Connecting…'
                : 'Sign in with Google'}
            </span>
          </button>

          <p className="mt-4 flex items-center gap-1.5 text-center text-[11px] text-slate-500">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#0a6c2f]" aria-hidden="true" />
            {bn
              ? 'কখনো Google পাসওয়ার্ড চাওয়া বা সংরক্ষণ করা হয় না। শুধু আপনার অনুমোদিত Foros-Creation-AI ফাইলগুলোতেই অ্যাক্সেস নেওয়া হয়।'
              : 'We never request or store Google passwords. Access is limited to files created in Foros-Creation-AI.'}
          </p>

          {/* Direct APK & AAB Quick Download for Mobile Users */}
          <div className="mt-6 w-full rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">
                {bn ? 'Android রিলিজ সরাসরি ডাউনলোড' : 'Direct Android Release Downloads'}
              </span>
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-[#0a6c2f]">
                v1.0.0
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <a
                href="/Foros-Creation-AI-1.0.0-release.apk"
                download="Foros-Creation-AI-1.0.0-release.apk"
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0a6c2f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085424]"
              >
                <Download className="h-3.5 w-3.5" />
                DOWNLOAD APK (.apk)
              </a>
              <a
                href="/Foros-Creation-AI-1.0.0-release.aab"
                download="Foros-Creation-AI-1.0.0-release.aab"
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1f447e] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#163360]"
              >
                <Download className="h-3.5 w-3.5" />
                DOWNLOAD AAB (.aab)
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
