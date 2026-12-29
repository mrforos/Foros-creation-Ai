import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  CloudUpload,
  Eraser,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type {
  DriveWorkspaceMap,
  ExecutionAuditEntry,
  Language,
  PendingToolAction,
  TerminalBackendInfo,
  TerminalLine,
  TerminalSession,
} from '../types/foros';
import { createOrUpdateDriveFile } from '../services/googleDrive';
import { formatExecutionHistoryMarkdown } from '../utils/terminalLogic';
import { ConfirmActionModal } from './ConfirmActionModal';

interface TerminalViewProps {
  language: Language;
  accessToken: string;
  userEmail: string;
  backendInfo: TerminalBackendInfo | null;
  driveWorkspace: DriveWorkspaceMap | null;
  executionHistory: ExecutionAuditEntry[];
  timeoutSec: number;
  pendingRunCommand: { command: string; cwd?: string; id: string } | null;
  onConsumePendingCommand: () => void;
  onRecordAudit: (entry: ExecutionAuditEntry) => void;
  onBackupWorkspaceToDrive: () => Promise<void>;
  onAuthExpired: () => void;
}

const SUGGESTIONS_BN = [
  { label: 'ফাইল তালিকা', command: 'ls -la', mode: 'manual' as const },
  { label: 'Python ভার্সন', command: 'python3 --version', mode: 'manual' as const },
  { label: 'Node ভার্সন', command: 'node --version', mode: 'manual' as const },
  { label: 'Python অ্যাপ তৈরি ও রান', command: 'একটি Python অ্যাপ তৈরি করো যা ১ থেকে ১০ এর যোগফল দেখায় এবং রান করে আউটপুট দেখাও।', mode: 'ai' as const },
];

const SUGGESTIONS_EN = [
  { label: 'List files', command: 'ls -la', mode: 'manual' as const },
  { label: 'Python version', command: 'python3 --version', mode: 'manual' as const },
  { label: 'Node version', command: 'node --version', mode: 'manual' as const },
  { label: 'Build & run Python app', command: 'Create a Python app in projects/hello-py that prints a greeting and runs it.', mode: 'ai' as const },
];

function makeSession(index: number, mode: 'ai' | 'manual' = 'manual'): TerminalSession {
  const now = new Date().toISOString();
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: `Terminal ${index}`,
    mode,
    cwd: '',
    status: 'idle',
    history: [],
    createdAt: now,
    lines: [
      {
        id: `sys-${Date.now()}`,
        kind: 'system',
        text: 'Foros Creation AI — Isolated Terminal Ready. Switch between Manual Mode and AI Terminal Mode anytime.',
        timestamp: now,
      },
    ],
  };
}

export function TerminalView({
  language,
  accessToken,
  userEmail,
  backendInfo,
  driveWorkspace,
  executionHistory,
  timeoutSec,
  pendingRunCommand,
  onConsumePendingCommand,
  onRecordAudit,
  onBackupWorkspaceToDrive,
  onAuthExpired,
}: TerminalViewProps) {
  const bn = language === 'bn';
  const [sessions, setSessions] = useState<TerminalSession[]>(() => [makeSession(1, 'manual')]);
  const [activeId, setActiveId] = useState<string>(() => sessions[0]?.id ?? '');
  const [input, setInput] = useState('');
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsStatusText, setWsStatusText] = useState<string>(bn ? 'সংযুক্ত হচ্ছে…' : 'Connecting…');
  const [pendingAction, setPendingAction] = useState<PendingToolAction | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [syncingLogs, setSyncingLogs] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const outputEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeSession = sessions.find((s) => s.id === activeId) ?? sessions[0];
  const suggestions = bn ? SUGGESTIONS_BN : SUGGESTIONS_EN;

  const appendLine = (sessionId: string, kind: TerminalLine['kind'], text: string) => {
    const line: TerminalLine = {
      id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      text,
      timestamp: new Date().toISOString(),
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, lines: [...s.lines.slice(-400), line] } : s,
      ),
    );
  };

  useEffect(() => {
    outputEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession?.lines.length, aiBusy]);

  // Connect real WebSocket terminal session authenticated via message payload (never query string token).
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/terminal`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: accessToken }));
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      const sid = typeof msg.sessionId === 'string' ? msg.sessionId : activeId;

      if (type === 'ready') {
        setWsConnected(true);
        setWsStatusText(
          msg.isolation === 'docker-fastapi'
            ? bn
              ? 'Docker আইসোলেশন চালু'
              : 'Docker Sandbox Connected'
            : bn
              ? 'আইসোলেটেড স্যান্ডবক্স চালু (WS)'
              : 'Isolated Sandbox Ready (WS)',
        );
        return;
      }

      if (type === 'auth_error') {
        setWsConnected(false);
        setWsStatusText(bn ? 'পুনরায় সাইন-ইন প্রয়োজন' : 'Re-auth required');
        onAuthExpired();
        return;
      }

      if (type === 'status' && msg.status === 'running') {
        setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'running' } : s)));
        return;
      }

      if (type === 'stdout' && typeof msg.text === 'string') {
        appendLine(sid, 'stdout', msg.text);
        return;
      }

      if (type === 'stderr' && typeof msg.text === 'string') {
        appendLine(sid, 'stderr', msg.text);
        return;
      }

      if (type === 'result') {
        const status = String(msg.status || 'completed');
        const nextCwd = typeof msg.cwd === 'string' ? msg.cwd : '';
        const command = typeof msg.command === 'string' ? msg.command : '';
        const exitCode = typeof msg.exitCode === 'number' ? msg.exitCode : null;
        const durationMs = typeof msg.durationMs === 'number' ? msg.durationMs : 0;

        if (status === 'confirm_required') {
          setPendingAction({
            id: `act-${Date.now()}`,
            toolName: 'terminal_execute',
            args: { command, cwd: nextCwd, sessionId: sid },
            reason: String(msg.reason || 'This command requires confirmation.'),
            riskLevel: 'confirm',
            commandPreview: command,
            createdAt: new Date().toISOString(),
          });
          setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'idle' } : s)));
          return;
        }

        setSessions((prev) =>
          prev.map((s) =>
            s.id === sid
              ? {
                  ...s,
                  cwd: nextCwd,
                  status: status === 'completed' ? 'idle' : status === 'stopped' ? 'stopped' : 'error',
                }
              : s,
          ),
        );

        if (status === 'blocked' && typeof msg.reason === 'string') {
          appendLine(sid, 'system', `Blocked: ${msg.reason}`);
        } else if (exitCode !== null && exitCode !== 0) {
          appendLine(sid, 'system', `[exit ${exitCode} · ${durationMs}ms]`);
        }

        onRecordAudit({
          id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sessionId: sid,
          mode: 'manual',
          source: 'terminal',
          commandOrAction: command,
          status:
            status === 'completed'
              ? 'success'
              : status === 'stopped'
                ? 'stopped'
                : status === 'blocked'
                  ? 'blocked'
                  : 'error',
          exitCode,
          durationMs,
          cwd: nextCwd,
          summary: String(msg.reason || `Exit code ${exitCode ?? '—'}`),
          timestamp: new Date().toISOString(),
        });
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      setWsStatusText(bn ? 'সংযোগ বিচ্ছিন্ন (REST প্রস্তুত)' : 'Disconnected (REST fallback ready)');
    };

    ws.onerror = () => {
      setWsConnected(false);
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const executeManualCommand = async (rawCmd: string, confirmed = false, overrideSessionId?: string) => {
    const command = rawCmd.trim();
    if (!command) return;
    const sid = overrideSessionId ?? activeSession.id;
    const currentCwd = sessions.find((s) => s.id === sid)?.cwd ?? '';

    appendLine(sid, 'command', `${currentCwd ? `~/${currentCwd}` : '~'} $ ${command}`);
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sid
          ? {
              ...s,
              status: 'running',
              history: [command, ...s.history.filter((h) => h !== command)].slice(0, 60),
            }
          : s,
      ),
    );
    setHistoryCursor(-1);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'execute',
          sessionId: sid,
          command,
          cwd: currentCwd,
          confirmed,
          timeoutSec,
        }),
      );
      return;
    }

    // REST fallback if WebSocket is reconnecting
    try {
      const resp = await fetch('/api/terminal/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ command, cwd: currentCwd, sessionId: sid, confirmed, timeoutSec }),
      });
      if (resp.status === 401) {
        onAuthExpired();
        return;
      }
      const data = await resp.json();
      if (data.status === 'confirm_required') {
        setPendingAction({
          id: `act-${Date.now()}`,
          toolName: 'terminal_execute',
          args: { command, cwd: currentCwd, sessionId: sid },
          reason: data.reason || 'Confirmation required.',
          riskLevel: 'confirm',
          commandPreview: command,
          createdAt: new Date().toISOString(),
        });
        setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'idle' } : s)));
        return;
      }
      if (data.stdout) appendLine(sid, 'stdout', data.stdout);
      if (data.stderr) appendLine(sid, 'stderr', data.stderr);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sid
            ? {
                ...s,
                cwd: typeof data.nextCwd === 'string' ? data.nextCwd : s.cwd,
                status: data.status === 'completed' ? 'idle' : 'error',
              }
            : s,
        ),
      );
      onRecordAudit({
        id: `aud-${Date.now()}`,
        sessionId: sid,
        mode: 'manual',
        source: 'terminal',
        commandOrAction: command,
        status: data.status === 'completed' ? 'success' : data.status === 'blocked' ? 'blocked' : 'error',
        exitCode: data.exitCode ?? null,
        durationMs: data.durationMs ?? 0,
        cwd: data.nextCwd ?? currentCwd,
        summary: data.reason || `Exit ${data.exitCode ?? '—'}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      appendLine(sid, 'stderr', err instanceof Error ? err.message : 'Execution failed.');
      setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'error' } : s)));
    }
  };

  // Run command forwarded from Projects / File Explorer
  useEffect(() => {
    if (!pendingRunCommand || !activeSession) return;
    const cmd = pendingRunCommand.command;
    onConsumePendingCommand();
    void executeManualCommand(cmd, false, activeSession.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRunCommand?.id]);

  const executeAiInstruction = async (instruction: string) => {
    const prompt = instruction.trim();
    if (!prompt || aiBusy) return;
    const sid = activeSession.id;
    appendLine(sid, 'command', `[AI] ${prompt}`);
    setAiBusy(true);
    setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'running' } : s)));

    const started = Date.now();
    try {
      const resp = await fetch('/api/ai-terminal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          prompt,
          cwd: activeSession.cwd,
          sessionId: sid,
          language,
        }),
      });
      if (resp.status === 401) {
        onAuthExpired();
        return;
      }
      const data = (await resp.json()) as {
        reply?: string;
        error?: string;
        toolLogs?: Array<{ toolName: string; args: Record<string, unknown>; status: string; output: string }>;
        pendingConfirmations?: Array<{
          toolName: string;
          args: Record<string, unknown>;
          reason: string;
          riskLevel: 'confirm' | 'blocked';
          commandPreview?: string;
        }>;
        driveActions?: Array<{
          toolName: 'upload_to_drive' | 'download_from_drive' | 'backup_workspace';
          args: Record<string, unknown>;
          sandboxContent?: string;
          fileName?: string;
        }>;
      };

      if (Array.isArray(data.toolLogs)) {
        for (const t of data.toolLogs) {
          appendLine(sid, 'tool', `[tool:${t.toolName} · ${t.status}] ${t.output}`);
        }
      }

      if (Array.isArray(data.driveActions) && data.driveActions.length > 0 && driveWorkspace) {
        for (const action of data.driveActions) {
          if (action.toolName === 'upload_to_drive' && action.fileName && typeof action.sandboxContent === 'string') {
            const folderKey = String(action.args.targetFolder || 'outputs') as keyof DriveWorkspaceMap['folders'];
            const parentId = driveWorkspace.folders[folderKey] ?? driveWorkspace.folders.outputs;
            await createOrUpdateDriveFile(accessToken, {
              name: action.fileName,
              content: action.sandboxContent,
              parentId,
            });
            appendLine(sid, 'system', `Saved "${action.fileName}" to Google Drive (${folderKey}).`);
          } else if (action.toolName === 'backup_workspace') {
            await onBackupWorkspaceToDrive();
            appendLine(sid, 'system', 'Workspace backup saved to Google Drive Backups/.');
          }
        }
      }

      if (Array.isArray(data.pendingConfirmations) && data.pendingConfirmations.length > 0) {
        const first = data.pendingConfirmations[0];
        if (first.riskLevel === 'blocked') {
          appendLine(sid, 'stderr', `Blocked (${first.toolName}): ${first.reason}`);
        } else {
          setPendingAction({
            id: `ai-act-${Date.now()}`,
            toolName: first.toolName,
            args: first.args,
            reason: first.reason,
            riskLevel: 'confirm',
            commandPreview: first.commandPreview,
            createdAt: new Date().toISOString(),
          });
        }
      }

      if (data.error) {
        appendLine(sid, 'stderr', data.error);
      } else if (data.reply) {
        appendLine(sid, 'ai', data.reply);
      }

      onRecordAudit({
        id: `aud-${Date.now()}`,
        sessionId: sid,
        mode: 'ai',
        source: 'tool',
        commandOrAction: prompt,
        status: data.error ? 'error' : 'success',
        exitCode: data.error ? 1 : 0,
        durationMs: Date.now() - started,
        cwd: activeSession.cwd,
        summary: `${data.toolLogs?.length ?? 0} tool call(s)`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      appendLine(sid, 'stderr', err instanceof Error ? err.message : 'AI terminal request failed.');
    } finally {
      setAiBusy(false);
      setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'idle' } : s)));
    }
  };

  const handleSubmit = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    if (activeSession.mode === 'ai') {
      void executeAiInstruction(text);
    } else {
      void executeManualCommand(text, false);
    }
  };

  const handleStop = () => {
    const sid = activeSession.id;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop', sessionId: sid }));
    } else {
      void fetch('/api/terminal/stop', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ sessionId: sid }),
      });
    }
    setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, status: 'stopped' } : s)));
    appendLine(sid, 'system', '[Stop signal sent]');
  };

  const handleConfirmPending = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);

    if (action.toolName === 'terminal_execute' && typeof action.args.command === 'string') {
      await executeManualCommand(action.args.command, true, String(action.args.sessionId || activeSession.id));
    } else if (action.toolName === 'delete_file' && typeof action.args.path === 'string') {
      const resp = await fetch('/api/terminal/file', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ path: action.args.path, confirmed: true }),
      });
      const data = await resp.json();
      appendLine(
        activeSession.id,
        resp.ok ? 'system' : 'stderr',
        resp.ok ? `Deleted: ${data.deleted}` : data.error || 'Delete failed.',
      );
    } else if (action.toolName === 'install_package' && action.commandPreview) {
      appendLine(
        activeSession.id,
        'system',
        `Package install "${action.commandPreview}" requires the isolated Docker FastAPI backend (/execution-backend). Add the package spec in the Packages tab to persist it in Google Drive.`,
      );
    }
  };

  const handleSyncLogsToDrive = async () => {
    if (!driveWorkspace) {
      setSyncBanner(bn ? 'আগে Google Drive ট্যাব থেকে ওয়ার্কস্পেস চালু করুন।' : 'Initialize Google Drive workspace first.');
      return;
    }
    setSyncingLogs(true);
    setSyncBanner(null);
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const historyText = activeSession.history.join('\n') || '# No commands yet';
      await createOrUpdateDriveFile(accessToken, {
        name: `history-${stamp}.txt`,
        content: historyText,
        parentId: driveWorkspace.folders.commandHistory,
      });
      await createOrUpdateDriveFile(accessToken, {
        name: `execution-log-${stamp}.md`,
        content: formatExecutionHistoryMarkdown(executionHistory),
        mimeType: 'text/markdown',
        parentId: driveWorkspace.folders.executionLogs,
      });
      setSyncBanner(bn ? 'কমান্ড হিস্ট্রি ও লগ Google Drive-এ সংরক্ষিত হয়েছে।' : 'Command history & logs saved to Google Drive.');
    } catch (err) {
      setSyncBanner(err instanceof Error ? err.message : 'Could not sync logs.');
    } finally {
      setSyncingLogs(false);
    }
  };

  const handleAddSession = () => {
    const next = makeSession(sessions.length + 1, activeSession.mode);
    setSessions((prev) => [...prev, next]);
    setActiveId(next.id);
  };

  const handleCloseSession = (id: string) => {
    if (sessions.length <= 1) return;
    const remaining = sessions.filter((s) => s.id !== id);
    setSessions(remaining);
    if (activeId === id) setActiveId(remaining[0].id);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      {/* Header & Runtime Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3e8f0] bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0b1220] text-emerald-400">
            <TerminalIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {bn ? 'ইন্টিগ্রেটেড লিনাক্স ও AI টার্মিনাল' : 'Integrated Linux & AI Terminal'}
            </h1>
            <p className="text-xs text-slate-500">
              {wsStatusText} · {userEmail} ·{' '}
              {backendInfo?.mode === 'external-docker-fastapi'
                ? 'Docker FastAPI'
                : bn
                  ? 'নিরাপদ লোকাল স্যান্ডবক্স'
                  : 'Local Sandbox'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() =>
                setSessions((prev) =>
                  prev.map((s) => (s.id === activeSession.id ? { ...s, mode: 'manual' } : s)),
                )
              }
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeSession.mode === 'manual'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TerminalIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {bn ? 'ম্যানুয়াল' : 'Manual'}
            </button>
            <button
              type="button"
              onClick={() =>
                setSessions((prev) =>
                  prev.map((s) => (s.id === activeSession.id ? { ...s, mode: 'ai' } : s)),
                )
              }
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeSession.mode === 'ai'
                  ? 'bg-[#1f447e] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              {bn ? 'AI মোড' : 'AI Mode'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleSyncLogsToDrive}
            disabled={syncingLogs}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CloudUpload className="h-3.5 w-3.5 text-[#0a6c2f]" aria-hidden="true" />
            {syncingLogs ? 'Saving…' : bn ? 'Drive-এ লগ সেভ' : 'Save Logs to Drive'}
          </button>
        </div>
      </div>

      {syncBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
          {syncBanner}
        </div>
      )}

      {/* Main Dark Terminal Shell */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1220] text-slate-100 shadow-lg">
        {/* Session Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#11192c] px-3 py-2">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
            {sessions.map((sess) => {
              const active = sess.id === activeSession.id;
              return (
                <div
                  key={sess.id}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    active ? 'bg-[#1e2b45] text-white' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveId(sess.id)}
                    className="flex items-center gap-1.5"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        sess.status === 'running'
                          ? 'animate-pulse bg-amber-400'
                          : sess.status === 'error'
                            ? 'bg-red-400'
                            : 'bg-emerald-400'
                      }`}
                    />
                    <span>{sess.title}</span>
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleCloseSession(sess.id)}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-700 hover:text-white"
                      aria-label={`Close ${sess.title}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={handleAddSession}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label={bn ? 'নতুন টার্মিনাল সেশন' : 'New terminal session'}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {activeSession.status === 'running' && (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1 rounded-md bg-red-600/90 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                {bn ? 'বন্ধ করুন' : 'Stop'}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setSessions((prev) =>
                  prev.map((s) => (s.id === activeSession.id ? { ...s, lines: [] } : s)),
                )
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
              aria-label={bn ? 'টার্মিনাল ক্লিয়ার' : 'Clear terminal'}
            >
              <Eraser className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">{bn ? 'ক্লিয়ার' : 'Clear'}</span>
            </button>
          </div>
        </div>

        {/* Live Output Area */}
        <div className="h-[380px] overflow-y-auto px-4 py-3 font-mono text-[12.5px] leading-relaxed sm:h-[430px]">
          {activeSession.lines.length === 0 && (
            <p className="text-slate-500">
              {bn ? 'কমান্ড লিখুন অথবা AI মোডে নির্দেশ দিন…' : 'Enter a command or switch to AI Mode…'}
            </p>
          )}
          {activeSession.lines.map((line) => (
            <pre
              key={line.id}
              className={`whitespace-pre-wrap break-words font-mono ${
                line.kind === 'command'
                  ? 'mt-2 font-semibold text-sky-300'
                  : line.kind === 'stderr'
                    ? 'text-red-300'
                    : line.kind === 'ai'
                      ? 'my-1.5 rounded-lg border border-blue-900/60 bg-blue-950/40 px-3 py-2 text-blue-100'
                      : line.kind === 'tool'
                        ? 'text-amber-300'
                        : line.kind === 'system'
                          ? 'text-emerald-400/90'
                          : 'text-slate-200'
              }`}
            >
              {line.text}
            </pre>
          ))}
          {aiBusy && (
            <p className="mt-2 flex items-center gap-2 text-xs text-blue-300">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              {bn ? 'AI টুল কল করে কাজ করছে…' : 'AI agent executing structured tools…'}
            </p>
          )}
          <div ref={outputEndRef} />
        </div>

        {/* Mobile / Android Quick Keys */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-800/80 bg-[#0f172a] px-3 py-2">
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {bn ? 'সাজেশন:' : 'Quick:'}
          </span>
          {suggestions.map((sug) => (
            <button
              key={sug.label}
              type="button"
              onClick={() => {
                setSessions((prev) =>
                  prev.map((s) => (s.id === activeSession.id ? { ...s, mode: sug.mode } : s)),
                );
                if (sug.mode === 'manual') {
                  void executeManualCommand(sug.command, false);
                } else {
                  setInput(sug.command);
                  inputRef.current?.focus();
                }
              }}
              className="shrink-0 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              {sug.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (activeSession.history.length > 0) {
                const next = Math.min(historyCursor + 1, activeSession.history.length - 1);
                setHistoryCursor(next);
                setInput(activeSession.history[next]);
              }
            }}
            className="shrink-0 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-mono text-[11px] text-slate-300"
          >
            ↑
          </button>
        </div>

        {/* Command Input Row */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className="flex items-center gap-2 border-t border-slate-800 bg-[#11192c] px-3 py-2.5"
        >
          <span className="flex shrink-0 items-center gap-1 font-mono text-xs font-semibold text-emerald-400">
            {activeSession.mode === 'ai' ? (
              <Bot className="h-4 w-4 text-sky-400" aria-hidden="true" />
            ) : (
              <>
                <span className="hidden sm:inline">{activeSession.cwd ? `~/${activeSession.cwd}` : '~'}</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' && activeSession.history.length > 0) {
                e.preventDefault();
                const next = Math.min(historyCursor + 1, activeSession.history.length - 1);
                setHistoryCursor(next);
                setInput(activeSession.history[next]);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                const next = historyCursor - 1;
                if (next < 0) {
                  setHistoryCursor(-1);
                  setInput('');
                } else {
                  setHistoryCursor(next);
                  setInput(activeSession.history[next]);
                }
              }
            }}
            placeholder={
              activeSession.mode === 'ai'
                ? bn
                  ? 'AI-কে নির্দেশ দিন (যেমন: একটি Python অ্যাপ তৈরি ও রান করো)…'
                  : 'Instruct AI (e.g., Create and run a Python hello app)…'
                : bn
                  ? 'লিনাক্স কমান্ড লিখুন (যেমন: ls -la, python3 main.py)…'
                  : 'Type command (e.g., ls -la, python3 main.py)…'
            }
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-white placeholder-slate-500 focus:outline-none sm:text-[13px]"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={!input.trim() || activeSession.status === 'running' || aiBusy}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#0a6c2f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#085525] disabled:bg-slate-700 disabled:text-slate-400"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            {activeSession.mode === 'ai' ? (bn ? 'চালান' : 'Ask AI') : bn ? 'রান' : 'Run'}
          </button>
        </form>
      </section>

      {/* Security & Runtime Info Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e3e8f0] bg-white px-4 py-2.5 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#0a6c2f]" aria-hidden="true" />
          <span>
            {bn
              ? 'কমান্ড ভ্যালিডেশন, নন-রুট সীমা ও ধ্বংসাত্মক কাজের আগে অনুমতি সক্রিয়। মেইন সার্ভারে সরাসরি apt ইনস্টল হয় না।'
              : 'Command validation, sandbox confinement, and confirmation prompts active. Host apt/Docker access is blocked.'}
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
          WS: {wsConnected ? 'online' : 'fallback'} · Timeout: {timeoutSec}s
        </span>
      </div>

      <ConfirmActionModal
        open={Boolean(pendingAction)}
        title={bn ? 'নিরাপত্তা নিশ্চিতকরণ প্রয়োজন' : 'Confirmation Required'}
        description={pendingAction?.reason ?? ''}
        commandPreview={pendingAction?.commandPreview}
        confirmLabel={bn ? 'অনুমোদন ও চালান' : 'Approve & Run'}
        cancelLabel={bn ? 'বাতিল' : 'Cancel'}
        destructive={pendingAction?.toolName === 'delete_file' || Boolean(pendingAction?.commandPreview?.startsWith('rm'))}
        onConfirm={() => void handleConfirmPending()}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
