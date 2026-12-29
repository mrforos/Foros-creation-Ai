import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  Smartphone,
  X,
  PackageCheck,
  Sparkles,
} from 'lucide-react';
import type { Language } from '../types/foros';

interface DownloadLinksModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
}

export function DownloadLinksModal({ open, onClose, language }: DownloadLinksModalProps) {
  const bn = language === 'bn';
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const apkUrl = `${origin}/Foros-Creation-AI-1.0.0-release.apk`;
  const aabUrl = `${origin}/Foros-Creation-AI-1.0.0-release.aab`;
  const zipUrl = `${origin}/Foros-Creation-AI-Release.zip`;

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
      // Fallback
    }
  };

  const links = [
    {
      id: 'apk',
      title: bn ? 'রিলিজ APK (.apk) — অ্যান্ড্রয়েড ডিভাইসে সরাসরি ইনস্টল' : 'Release APK (.apk) — Direct Android Install',
      filename: 'Foros-Creation-AI-1.0.0-release.apk',
      url: apkUrl,
      description: bn
        ? 'যেকোনো অ্যান্ড্রয়েড ফোনে সরাসরি ডাউনলোড ও ইনস্টল করার জন্য প্রস্তুত।'
        : 'Ready for direct installation on any Android phone or tablet.',
      accent: 'bg-[#0a6c2f] hover:bg-[#085424] text-white',
      badge: 'APK v1.0.0',
    },
    {
      id: 'aab',
      title: bn ? 'রিলিজ AAB (.aab) — গুগল প্লে স্টোর আপলোড' : 'Release AAB (.aab) — Google Play Store Upload',
      filename: 'Foros-Creation-AI-1.0.0-release.aab',
      url: aabUrl,
      description: bn
        ? 'গুগল প্লে কনসোলে প্রোডাকশন বা ইন্টারনাল টেস্ট ট্র্যাকে আপলোডের জন্য।'
        : 'Optimized App Bundle format for Google Play Console production/testing tracks.',
      accent: 'bg-[#1f447e] hover:bg-[#163360] text-white',
      badge: 'AAB v1.0.0',
    },
    {
      id: 'zip',
      title: bn ? 'সম্পূর্ণ রিলিজ প্যাকেজ (.zip)' : 'Full Release Package (.zip)',
      filename: 'Foros-Creation-AI-Release.zip',
      url: zipUrl,
      description: bn
        ? 'APK, AAB, এবং সোর্স কোড একসাথে জিপ আকারে ডাউনলোড।'
        : 'Complete bundle containing APK, AAB, and native Android Studio project files.',
      accent: 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-800',
      badge: 'ZIP Bundle',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#0a6c2f] ring-1 ring-emerald-200">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <h2 id="download-modal-title" className="text-lg font-bold text-slate-900">
                {bn ? 'ডাইরেক্ট APK ও AAB ডাউনলোড লিংক' : 'Direct APK & AAB Download Links'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'নিচের সরাসরি ডাউনলোড লিংক কপি করুন বা সরাসরি বাটনে ক্লিক করে ফাইল ডাউনলোড করুন।'
                  : 'Copy the direct download links below or click to download immediately.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {links.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition-all hover:border-slate-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                    {item.badge}
                  </span>
                  <span className="font-semibold text-slate-900 text-sm">{item.title}</span>
                </div>
                <span className="font-mono text-xs text-slate-500">{item.filename}</span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{item.description}</p>

              {/* Direct URL Box */}
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700 select-all">
                  {item.url}
                </span>
                <button
                  type="button"
                  onClick={() => void copyToClipboard(item.url, item.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  title="Copy direct link"
                >
                  {copiedKey === item.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#0a6c2f]" />
                      <span className="text-[#0a6c2f]">{bn ? 'কপি হয়েছে' : 'Copied!'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>{bn ? 'লিংক কপি' : 'Copy Link'}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Action Buttons */}
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={item.url}
                  download={item.filename}
                  className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${item.accent}`}
                >
                  <Download className="h-4 w-4" />
                  {bn ? `ডাউনলোড ${item.badge}` : `DOWNLOAD ${item.badge}`}
                </a>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                  {bn ? 'ব্রাউজারে খুলুন' : 'Open in New Tab'}
                </a>
              </div>
            </div>
          ))}
        </div>

        {/* Device installation guide */}
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-slate-700">
          <p className="font-bold text-[#0a6c2f] flex items-center gap-1.5">
            <PackageCheck className="h-4 w-4" />
            {bn ? 'ইনস্টলেশন নির্দেশিকা:' : 'Android Installation Note:'}
          </p>
          <p className="mt-1 leading-relaxed">
            {bn
              ? 'ডাউনলোড করা APK ফাইলটি অ্যান্ড্রয়েড ডিভাইসে ইনস্টল করতে ফোনের ফাইল ম্যানেজার থেকে ট্যাপ করুন। প্রম্পট আসলে "Install unknown apps" অনুমতি এনাবল করুন।'
              : 'To install the downloaded APK on your Android device, tap the file in your notification bar or file manager. If prompted, allow "Install unknown apps" in Android settings.'}
          </p>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {bn ? 'বন্ধ করুন' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
