import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownMessageProps {
  content: string;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.88em] text-[#1f447e]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${i}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = match.index + token.length;
    i += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2 text-xs text-slate-300">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          aria-label={copied ? 'Code copied' : 'Copy code block'}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Safe React-only Markdown renderer without dangerouslySetInnerHTML.
 */
export function MarkdownMessage({ content }: MarkdownMessageProps) {
  const parts = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-[15px] leading-[1.68] text-slate-800">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const inner = part.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline >= 0 ? inner.slice(firstNewline + 1) : inner;
          return <CodeBlock key={`code-${idx}`} language={lang} code={code.replace(/\n$/, '')} />;
        }

        const lines = part.split('\n');
        const elements: ReactNode[] = [];
        let listBuffer: { ordered: boolean; items: string[] } | null = null;

        const flushList = (keySuffix: string) => {
          if (!listBuffer) return;
          const Tag = listBuffer.ordered ? 'ol' : 'ul';
          elements.push(
            <Tag
              key={`list-${idx}-${keySuffix}`}
              className={`space-y-1.5 pl-5 ${listBuffer.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {listBuffer.items.map((item, liIdx) => (
                <li key={liIdx} className="leading-[1.6]">
                  {renderInline(item, `li-${idx}-${keySuffix}-${liIdx}`)}
                </li>
              ))}
            </Tag>,
          );
          listBuffer = null;
        };

        lines.forEach((rawLine, lineIdx) => {
          const line = rawLine.trimEnd();
          const trimmed = line.trim();

          if (!trimmed) {
            flushList(`empty-${lineIdx}`);
            return;
          }

          if (trimmed.startsWith('### ')) {
            flushList(`h3-${lineIdx}`);
            elements.push(
              <h4 key={`h3-${idx}-${lineIdx}`} className="pt-2 text-[15px] font-semibold text-slate-900">
                {renderInline(trimmed.slice(4), `h3i-${idx}-${lineIdx}`)}
              </h4>,
            );
            return;
          }

          if (trimmed.startsWith('## ')) {
            flushList(`h2-${lineIdx}`);
            elements.push(
              <h3 key={`h2-${idx}-${lineIdx}`} className="pt-2 text-base font-semibold text-slate-900">
                {renderInline(trimmed.slice(3), `h2i-${idx}-${lineIdx}`)}
              </h3>,
            );
            return;
          }

          if (trimmed.startsWith('# ')) {
            flushList(`h1-${lineIdx}`);
            elements.push(
              <h3 key={`h1-${idx}-${lineIdx}`} className="pt-2 text-lg font-semibold text-slate-900">
                {renderInline(trimmed.slice(2), `h1i-${idx}-${lineIdx}`)}
              </h3>,
            );
            return;
          }

          const ulMatch = trimmed.match(/^[-*]\s+(.*)$/);
          if (ulMatch) {
            if (!listBuffer || listBuffer.ordered) {
              flushList(`ul-${lineIdx}`);
              listBuffer = { ordered: false, items: [] };
            }
            listBuffer.items.push(ulMatch[1]);
            return;
          }

          const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
          if (olMatch) {
            if (!listBuffer || !listBuffer.ordered) {
              flushList(`ol-${lineIdx}`);
              listBuffer = { ordered: true, items: [] };
            }
            listBuffer.items.push(olMatch[1]);
            return;
          }

          flushList(`p-${lineIdx}`);
          elements.push(
            <p key={`p-${idx}-${lineIdx}`} className="whitespace-pre-wrap">
              {renderInline(trimmed, `pi-${idx}-${lineIdx}`)}
            </p>,
          );
        });

        flushList('end');
        return <div key={`seg-${idx}`} className="space-y-2">{elements}</div>;
      })}
    </div>
  );
}
