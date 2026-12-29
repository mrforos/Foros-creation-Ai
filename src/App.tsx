import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  Database,
  Download,
  FolderCode,
  FolderGit2,
  GitBranch,
  HardDrive,
  History,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatThread,
  DatasetEntry,
  DriveWorkspaceMap,
  ExecutionAuditEntry,
  ModelConfig,
  PackageSpecRecord,
  StorageSlotKey,
  SystemStatusResponse,
  TerminalBackendInfo,
  TerminalSettings,
  TestCaseItem,
  TestRunResult,
  ThinkingLevel,
  WorkspaceBackupSnapshot,
  WorkspaceProject,
  WorkspaceState,
  WorkspaceView,
} from './types/foros';
import {
  INITIAL_STORAGE_ALLOCATIONS,
  INITIAL_WORKSPACE_STATE,
} from './data/seedData';
import {
  normalizeAllocationsToTarget,
  summarizeAccuracyResults,
  updateStorageSlot,
} from './utils/forosLogic';
import { googleSignIn, initAuth, logout } from './services/googleAuth';
import {
  DriveAuthError,
  createOrUpdateDriveFile,
  ensureForosWorkspace,
} from './services/googleDrive';
import { ForosLogo } from './components/ForosLogo';
import { GoogleConnectScreen } from './components/GoogleConnectScreen';
import { OverviewView } from './components/OverviewView';
import { ChatView } from './components/ChatView';
import { TerminalView } from './components/TerminalView';
import { FileExplorerView } from './components/FileExplorerView';
import { ProjectsView } from './components/ProjectsView';
import { PackagesView } from './components/PackagesView';
import { GoogleDriveView } from './components/GoogleDriveView';
import { GitHubView } from './components/GitHubView';
import { AndroidReleaseView } from './components/AndroidReleaseView';
import { ExecutionHistoryView } from './components/ExecutionHistoryView';
import { BackendStatusView } from './components/BackendStatusView';
import { DatasetsView } from './components/DatasetsView';
import { ConfigView } from './components/ConfigView';
import { TestingBackupsView } from './components/TestingBackupsView';
import { DownloadLinksModal } from './components/DownloadLinksModal';

const STORAGE_KEY = 'foros-creation-ai-workspace-v1';

const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  timeoutSec: 15,
  autoSyncLogsToDrive: false,
  confirmBeforeInstall: true,
  confirmBeforeDestructive: true,
};

function loadInitialState(): WorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_WORKSPACE_STATE;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (!parsed.modelConfig || !Array.isArray(parsed.storageAllocations)) {
      return INITIAL_WORKSPACE_STATE;
    }
    return {
      ...INITIAL_WORKSPACE_STATE,
      ...parsed,
      threads:
        Array.isArray(parsed.threads) && parsed.threads.length > 0
          ? parsed.threads
          : INITIAL_WORKSPACE_STATE.threads,
      backups:
        Array.isArray(parsed.backups) && parsed.backups.length > 0
          ? parsed.backups
          : INITIAL_WORKSPACE_STATE.backups,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      executionHistory: Array.isArray(parsed.executionHistory) ? parsed.executionHistory : [],
      packageSpecs: Array.isArray(parsed.packageSpecs) ? parsed.packageSpecs : [],
      terminalSettings: parsed.terminalSettings ?? DEFAULT_TERMINAL_SETTINGS,
    };
  } catch {
    return INITIAL_WORKSPACE_STATE;
  }
}

export default function App() {
  const [state, setState] = useState<WorkspaceState>(loadInitialState);
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Firebase Auth & in-memory Google Drive OAuth token state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  // Drive workspace & runtime state
  const [driveWorkspace, setDriveWorkspace] = useState<DriveWorkspaceMap | null>(null);
  const [initializingDrive, setInitializingDrive] = useState(false);
  const [backendInfo, setBackendInfo] = useState<TerminalBackendInfo | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [pendingRunCommand, setPendingRunCommand] = useState<{
    command: string;
    cwd?: string;
    id: string;
  } | null>(null);

  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const bn = state.language === 'bn';
  const terminalSettings = state.terminalSettings ?? DEFAULT_TERMINAL_SETTINGS;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota exceeded or blocked
    }
  }, [state]);

  useEffect(() => {
    if (typeof window !== 'undefined' && (window.location.search.includes('demo=1') || window.location.search.includes('preview=1'))) {
      const mockUser = {
        email: 'developer@foros.ai',
        displayName: 'Foros Developer',
        uid: 'demo-dev-user',
      } as unknown as User;
      setUser(mockUser);
      setAccessToken('preview-token-foros-dev-mode');
      setNeedsAuth(false);
      setIsCheckingAuth(false);
      return;
    }

    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setDriveWorkspace(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const fetchRuntimes = useCallback(async (token: string) => {
    try {
      const resp = await fetch('/api/terminal/runtimes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        return;
      }
      if (resp.ok) {
        setBackendInfo((await resp.json()) as TerminalBackendInfo);
      }
    } catch {
      // Keep UI usable even if probe fails briefly
    }
  }, []);

  const fetchSystemStatus = useCallback(async (token: string) => {
    try {
      const resp = await fetch('/api/system/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        setSystemStatus((await resp.json()) as SystemStatusResponse);
      }
    } catch {
      // Non-blocking indicator refresh
    }
  }, []);

  useEffect(() => {
    if (accessToken) {
      void fetchRuntimes(accessToken);
      void fetchSystemStatus(accessToken);
    }
  }, [accessToken, fetchRuntimes, fetchSystemStatus]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setAccessToken(result.accessToken);
        setNeedsAuth(false);
      }
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : bn
            ? 'Google সাইন-ইন বাতিল বা ব্লক হয়েছে। পপ-আপ চালু করে আবার চেষ্টা করুন।'
            : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
    setDriveWorkspace(null);
    setNeedsAuth(true);
    setActiveView('overview');
  };

  const handleAuthExpired = useCallback(() => {
    setAccessToken(null);
    setNeedsAuth(true);
    setAuthNotice(
      bn
        ? 'আপনার Google Drive সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় সাইন-ইন করুন।'
        : 'Your Google Drive session expired. Please sign in again.',
    );
  }, [bn]);

  const handleInitializeDriveWorkspace = async () => {
    if (!accessToken) return;
    setInitializingDrive(true);
    try {
      const map = await ensureForosWorkspace(accessToken);
      setDriveWorkspace(map);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
      } else {
        setAuthNotice(err instanceof Error ? err.message : 'Could not initialize Drive workspace.');
      }
    } finally {
      setInitializingDrive(false);
    }
  };

  const handleBackupWorkspaceToDrive = async () => {
    if (!accessToken) return;
    const map = driveWorkspace ?? (await ensureForosWorkspace(accessToken));
    if (!driveWorkspace) setDriveWorkspace(map);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const payload = {
      exportedAt: new Date().toISOString(),
      modelConfig: state.modelConfig,
      storageAllocations: state.storageAllocations,
      datasets: state.datasets,
      projects: state.projects ?? [],
      packageSpecs: state.packageSpecs ?? [],
      testCases: state.testCases,
    };
    await createOrUpdateDriveFile(accessToken, {
      name: `foros-backup-${stamp}.json`,
      content: JSON.stringify(payload, null, 2),
      mimeType: 'application/json',
      parentId: map.folders.backups,
    });
  };

  const accuracySummary = useMemo(
    () => summarizeAccuracyResults(state.testResults),
    [state.testResults],
  );

  const storageByKey = useMemo(() => {
    const map = new Map<StorageSlotKey, number>();
    state.storageAllocations.forEach((item) => map.set(item.key, item.gb));
    return map;
  }, [state.storageAllocations]);

  const navItems: Array<{
    id: WorkspaceView;
    labelBn: string;
    labelEn: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'overview', labelBn: 'ওভারভিউ', labelEn: 'Overview', icon: LayoutGrid },
    { id: 'chat', labelBn: 'AI চ্যাট ও ফটো এডিটর', labelEn: 'AI Chat & Photo Editor', icon: MessageSquare },
    { id: 'terminal', labelBn: 'AI টার্মিনাল', labelEn: 'AI Terminal', icon: Terminal },
    { id: 'files', labelBn: 'ফাইল এক্সপ্লোরার', labelEn: 'File Explorer', icon: FolderCode },
    { id: 'projects', labelBn: 'প্রজেক্ট', labelEn: 'Projects', icon: FolderGit2 },
    { id: 'packages', labelBn: 'প্যাকেজ ম্যানেজার', labelEn: 'Package Manager', icon: Package },
    { id: 'drive', labelBn: 'Google Drive', labelEn: 'Google Drive', icon: HardDrive },
    { id: 'github', labelBn: 'GitHub', labelEn: 'GitHub', icon: GitBranch },
    { id: 'android', labelBn: 'Android .aab / .apk', labelEn: 'Android .aab / .apk', icon: Smartphone },
    { id: 'history', labelBn: 'এক্সিকিউশন লগ', labelEn: 'Execution History', icon: History },
    { id: 'status', labelBn: 'ব্যাকএন্ড স্ট্যাটাস', labelEn: 'Backend Status', icon: Activity },
    { id: 'datasets', labelBn: 'ট্রেইনিং ডেটাসেট', labelEn: 'Datasets', icon: Database },
    { id: 'testing', labelBn: 'পরীক্ষা ও ব্যাকআপ', labelEn: 'Tests & Backups', icon: ShieldCheck },
    { id: 'config', labelBn: 'সেটিংস', labelEn: 'Settings', icon: SlidersHorizontal },
  ];

  const handleNavigate = (view: WorkspaceView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const handleRunInTerminal = (command: string, cwd?: string) => {
    setPendingRunCommand({ command, cwd, id: `run-${Date.now()}` });
    setActiveView('terminal');
  };

  const handleRecordAudit = (entry: ExecutionAuditEntry) => {
    setState((prev) => ({
      ...prev,
      executionHistory: [entry, ...(prev.executionHistory ?? [])].slice(0, 200),
    }));
  };

  const handleUpdateSlot = (key: StorageSlotKey, gb: number) => {
    setState((prev) => ({
      ...prev,
      storageAllocations: updateStorageSlot(
        prev.storageAllocations,
        key,
        gb,
        prev.modelConfig.storageLimitGb,
      ),
    }));
  };

  const handleAutoBalance = () => {
    setState((prev) => ({
      ...prev,
      storageAllocations: normalizeAllocationsToTarget(
        prev.storageAllocations,
        prev.modelConfig.storageLimitGb,
      ),
    }));
  };

  const handleResetBlueprint = () => {
    setState((prev) => ({
      ...prev,
      storageAllocations: INITIAL_STORAGE_ALLOCATIONS,
    }));
  };

  const handleUpdateConfig = (next: ModelConfig) => {
    setState((prev) => ({ ...prev, modelConfig: next }));
  };

  const handleChangeThinkingLevel = (level: ThinkingLevel) => {
    setState((prev) => ({
      ...prev,
      modelConfig: { ...prev.modelConfig, thinkingLevel: level },
    }));
  };

  const handleAddDataset = (entry: Omit<DatasetEntry, 'id' | 'updatedAt'>) => {
    const newItem: DatasetEntry = {
      ...entry,
      id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, datasets: [newItem, ...prev.datasets] }));
  };

  const handleUpdateDataset = (id: string, entry: Omit<DatasetEntry, 'id' | 'updatedAt'>) => {
    setState((prev) => ({
      ...prev,
      datasets: prev.datasets.map((item) =>
        item.id === id ? { ...item, ...entry, updatedAt: new Date().toISOString() } : item,
      ),
    }));
  };

  const handleDeleteDataset = (id: string) => {
    setState((prev) => ({
      ...prev,
      datasets: prev.datasets.filter((item) => item.id !== id),
    }));
  };

  const handleToggleDatasetActive = (id: string) => {
    setState((prev) => ({
      ...prev,
      datasets: prev.datasets.map((item) =>
        item.id === id ? { ...item, active: !item.active } : item,
      ),
    }));
  };

  const handleNewThread = () => {
    const thread: ChatThread = {
      id: `thread-${Date.now()}`,
      title: bn ? 'নতুন কথোপকথন' : 'New chat',
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setState((prev) => ({
      ...prev,
      threads: [thread, ...prev.threads],
      activeThreadId: thread.id,
    }));
  };

  const handleDeleteThread = (id: string) => {
    setState((prev) => {
      const remaining = prev.threads.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh: ChatThread = {
          id: `thread-${Date.now()}`,
          title: bn ? 'নতুন কথোপকথন' : 'New chat',
          updatedAt: new Date().toISOString(),
          messages: [],
        };
        return { ...prev, threads: [fresh], activeThreadId: fresh.id };
      }
      return {
        ...prev,
        threads: remaining,
        activeThreadId: prev.activeThreadId === id ? remaining[0].id : prev.activeThreadId,
      };
    });
  };

  const handleUpdateThreadMessages = (
    threadId: string,
    messages: ChatMessage[],
    maybeTitle?: string,
  ) => {
    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((thread) =>
        thread.id === threadId
          ? {
              ...thread,
              title: maybeTitle ?? thread.title,
              updatedAt: new Date().toISOString(),
              messages,
            }
          : thread,
      ),
    }));
  };

  const handleAddTestCase = (tc: Omit<TestCaseItem, 'id'>) => {
    const newCase: TestCaseItem = {
      ...tc,
      id: `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    setState((prev) => ({ ...prev, testCases: [newCase, ...prev.testCases] }));
  };

  const handleDeleteTestCase = (id: string) => {
    setState((prev) => ({
      ...prev,
      testCases: prev.testCases.filter((tc) => tc.id !== id),
      testResults: prev.testResults.filter((r) => r.testCaseId !== id),
    }));
  };

  const handleRecordTestResult = (result: TestRunResult) => {
    setState((prev) => ({
      ...prev,
      testResults: [result, ...prev.testResults],
    }));
  };

  const handleCreateSnapshot = (versionLabel: string, note: string) => {
    const snapshot: WorkspaceBackupSnapshot = {
      id: `snap-${Date.now()}`,
      versionLabel,
      note,
      createdAt: new Date().toISOString(),
      sizeMb: Number((JSON.stringify(state.datasets).length / 1024 + 12.1).toFixed(1)),
      datasetCount: state.datasets.length,
      testCount: state.testCases.length,
      avgAccuracy:
        accuracySummary.latestPerTestCount > 0 ? accuracySummary.averageAccuracy : null,
      payload: {
        modelConfig: state.modelConfig,
        storageAllocations: state.storageAllocations,
        datasets: state.datasets,
        testCases: state.testCases,
      },
    };
    setState((prev) => ({ ...prev, backups: [snapshot, ...prev.backups] }));
  };

  const handleRestoreSnapshot = (snapshot: WorkspaceBackupSnapshot) => {
    setState((prev) => ({
      ...prev,
      modelConfig: snapshot.payload.modelConfig,
      storageAllocations: snapshot.payload.storageAllocations,
      datasets: snapshot.payload.datasets,
      testCases: snapshot.payload.testCases,
    }));
  };

  const handleDeleteSnapshot = (id: string) => {
    setState((prev) => ({
      ...prev,
      backups: prev.backups.filter((b) => b.id !== id),
    }));
  };

  const handleImportPayload = (payload: WorkspaceBackupSnapshot['payload']) => {
    setState((prev) => ({
      ...prev,
      modelConfig: payload.modelConfig,
      storageAllocations: payload.storageAllocations,
      datasets: payload.datasets,
      testCases: payload.testCases,
    }));
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f7fb]">
        <div className="flex flex-col items-center gap-3">
          <ForosLogo size={44} />
          <p className="text-sm font-medium text-slate-600">
            {bn ? 'Foros Creation AI লোড হচ্ছে…' : 'Loading Foros Creation AI…'}
          </p>
        </div>
      </div>
    );
  }

  if (needsAuth || !accessToken || !user) {
    return (
      <GoogleConnectScreen
        language={state.language}
        isSigningIn={isLoggingIn}
        notice={authNotice}
        onSignIn={() => void handleLogin()}
        onToggleLanguage={(lang) => setState((prev) => ({ ...prev, language: lang }))}
      />
    );
  }

  const activeNavLabel = navItems.find((item) => item.id === activeView);
  const userEmail = user.email || user.displayName || 'Google User';

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[256px] shrink-0 flex-col justify-between overflow-y-auto border-r border-[#e3e8f0] bg-white lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="p-4">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="flex w-full items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e]"
          >
            <ForosLogo size={38} />
            <div className="min-w-0">
              <span className="block truncate text-[15px] font-bold tracking-tight text-slate-900">
                {state.modelConfig.modelName}
              </span>
              <span className="block truncate text-[11px] font-medium text-[#0a6c2f]">
                {bn ? state.modelConfig.projectLabelBn : state.modelConfig.projectLabelEn}
              </span>
            </div>
          </button>

          <nav aria-label={bn ? 'প্রধান নেভিগেশন' : 'Main navigation'} className="mt-5 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-[#eef3fa] text-[#1f447e]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                  <span>{bn ? item.labelBn : item.labelEn}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-[#e3e8f0] p-4">
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f8fafd] px-2.5 py-2 text-[11px]">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-800">{userEmail}</p>
              <p className="text-[#0a6c2f]">
                {driveWorkspace
                  ? bn
                    ? 'Drive ওয়ার্কস্পেস সক্রিয়'
                    : 'Drive workspace ready'
                  : bn
                    ? 'Drive সংযুক্ত'
                    : 'Google Drive connected'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
              title={bn ? 'সাইন আউট' : 'Sign out'}
              aria-label={bn ? 'সাইন আউট' : 'Sign out'}
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleNavigate('status')}
            className="grid w-full grid-cols-2 gap-x-2 gap-y-1.5 rounded-lg bg-[#f8fafd] px-2.5 py-2 text-left text-[10px] hover:bg-slate-100"
          >
            {[
              { label: 'AI Model', ready: systemStatus?.indicators.aiModel.ready ?? true },
              { label: 'Backend', ready: systemStatus?.indicators.backend.ready ?? true },
              { label: 'Terminal', ready: systemStatus?.indicators.terminal.ready ?? true },
              { label: 'Sandbox', ready: systemStatus?.indicators.sandbox.ready ?? Boolean(backendInfo) },
              { label: 'Drive', ready: true },
              { label: 'GitHub', ready: systemStatus?.indicators.github.ready ?? false },
            ].map((dot) => (
              <span key={dot.label} className="flex items-center gap-1.5 truncate font-medium text-slate-600">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot.ready ? 'bg-[#0a6c2f]' : 'bg-amber-400'}`}
                  aria-hidden="true"
                />
                {dot.label}
              </span>
            ))}
          </button>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{bn ? 'স্টোরেজ লক্ষ্য' : 'Storage cap'}</span>
            <span className="font-mono font-semibold text-[#0a6c2f] tabular-nums">
              {state.modelConfig.storageLimitGb} GB
            </span>
          </div>

          <div
            role="group"
            aria-label={bn ? 'ভাষা নির্বাচন' : 'Language selector'}
            className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              onClick={() => setState((prev) => ({ ...prev, language: 'bn' }))}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setState((prev) => ({ ...prev, language: 'en' }))}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                !bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative flex w-72 max-w-[82vw] flex-col justify-between overflow-y-auto bg-white p-5 shadow-xl">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ForosLogo size={34} />
                  <span className="truncate text-sm font-bold text-slate-900">
                    {state.modelConfig.modelName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                  aria-label={bn ? 'মেনু বন্ধ করুন' : 'Close navigation'}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-5 space-y-0.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive ? 'bg-[#eef3fa] text-[#1f447e]' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span>{bn ? item.labelBn : item.labelEn}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                {bn ? 'সাইন আউট' : 'Sign out'}
              </button>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setState((prev) => ({ ...prev, language: 'bn' }))}
                  className={`rounded-md py-2 text-xs font-semibold ${
                    bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => setState((prev) => ({ ...prev, language: 'en' }))}
                  className={`rounded-md py-2 text-xs font-semibold ${
                    !bn ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#e3e8f0] bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-label={bn ? 'মেনু খুলুন' : 'Open navigation'}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate font-semibold text-slate-900 whitespace-nowrap">
                {state.modelConfig.modelName}
              </span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="truncate text-slate-600 whitespace-nowrap">
                {activeNavLabel ? (bn ? activeNavLabel.labelBn : activeNavLabel.labelEn) : ''}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href="/Foros-Creation-AI-1.0.0-release.apk"
              download="Foros-Creation-AI-1.0.0-release.apk"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0a6c2f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085424]"
              title={bn ? 'সরাসরি APK ডাউনলোড' : 'Download APK'}
            >
              <Download className="h-3.5 w-3.5" />
              <span>APK (.apk)</span>
            </a>
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              title={bn ? 'ডাউনলোড লিংক দেখুন' : 'Show Download Links'}
            >
              <Smartphone className="h-3.5 w-3.5 text-[#0a6c2f]" />
              <span>{bn ? 'এক্সপোর্ট (APK/AAB)' : 'Export (APK/AAB)'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('terminal')}
              className="hidden min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0b1220] px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-slate-800 sm:inline-flex"
            >
              <Terminal className="h-3.5 w-3.5" />
              {bn ? 'টার্মিনাল' : 'Terminal'}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(activeView === 'chat' ? 'drive' : 'chat')}
              className="inline-flex min-h-[36px] items-center rounded-lg bg-[#1f447e] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#163360] whitespace-nowrap"
            >
              {activeView === 'chat'
                ? 'Google Drive'
                : bn
                  ? 'AI চ্যাট'
                  : 'Open Chat'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          {activeView === 'overview' && (
            <OverviewView
              language={state.language}
              modelConfig={state.modelConfig}
              storageAllocations={state.storageAllocations}
              datasets={state.datasets}
              accuracySummary={accuracySummary}
              backupCount={state.backups.length}
              testCaseCount={state.testCases.length}
              onUpdateSlot={handleUpdateSlot}
              onAutoBalance={handleAutoBalance}
              onResetBlueprint={handleResetBlueprint}
              onNavigate={handleNavigate}
            />
          )}

          {activeView === 'chat' && (
            <ChatView
              language={state.language}
              modelConfig={state.modelConfig}
              storageAllocations={state.storageAllocations}
              datasets={state.datasets}
              threads={state.threads}
              activeThreadId={state.activeThreadId}
              accessToken={accessToken}
              driveWorkspace={driveWorkspace}
              onDriveWorkspaceReady={setDriveWorkspace}
              onAuthExpired={handleAuthExpired}
              onSelectThread={(id) => setState((prev) => ({ ...prev, activeThreadId: id }))}
              onNewThread={handleNewThread}
              onDeleteThread={handleDeleteThread}
              onUpdateThreadMessages={handleUpdateThreadMessages}
              onChangeThinkingLevel={handleChangeThinkingLevel}
            />
          )}

          {activeView === 'terminal' && (
            <TerminalView
              language={state.language}
              accessToken={accessToken}
              userEmail={userEmail}
              backendInfo={backendInfo}
              driveWorkspace={driveWorkspace}
              executionHistory={state.executionHistory ?? []}
              timeoutSec={terminalSettings.timeoutSec}
              pendingRunCommand={pendingRunCommand}
              onConsumePendingCommand={() => setPendingRunCommand(null)}
              onRecordAudit={handleRecordAudit}
              onBackupWorkspaceToDrive={handleBackupWorkspaceToDrive}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeView === 'files' && (
            <FileExplorerView
              language={state.language}
              accessToken={accessToken}
              driveWorkspace={driveWorkspace}
              onRunInTerminal={handleRunInTerminal}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeView === 'projects' && (
            <ProjectsView
              language={state.language}
              accessToken={accessToken}
              projects={state.projects ?? []}
              driveWorkspace={driveWorkspace}
              onAddProject={(proj: WorkspaceProject) =>
                setState((prev) => ({ ...prev, projects: [proj, ...(prev.projects ?? [])] }))
              }
              onUpdateProject={(id, patch) =>
                setState((prev) => ({
                  ...prev,
                  projects: (prev.projects ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)),
                }))
              }
              onDeleteProject={(id) =>
                setState((prev) => ({
                  ...prev,
                  projects: (prev.projects ?? []).filter((p) => p.id !== id),
                }))
              }
              onRunInTerminal={handleRunInTerminal}
              onAuthExpired={handleAuthExpired}
              onOpenGitHub={() => handleNavigate('github')}
            />
          )}

          {activeView === 'packages' && (
            <PackagesView
              language={state.language}
              accessToken={accessToken}
              backendInfo={backendInfo}
              driveWorkspace={driveWorkspace}
              packageSpecs={state.packageSpecs ?? []}
              onRefreshRuntimes={() => void fetchRuntimes(accessToken)}
              onSaveSpec={(spec: PackageSpecRecord) =>
                setState((prev) => ({
                  ...prev,
                  packageSpecs: [
                    spec,
                    ...(prev.packageSpecs ?? []).filter((s) => s.ecosystem !== spec.ecosystem),
                  ],
                }))
              }
            />
          )}

          {activeView === 'drive' && (
            <GoogleDriveView
              language={state.language}
              accessToken={accessToken}
              userEmail={userEmail}
              driveWorkspace={driveWorkspace}
              initializingWorkspace={initializingDrive}
              onInitializeWorkspace={handleInitializeDriveWorkspace}
              onBackupWorkspaceToDrive={handleBackupWorkspaceToDrive}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeView === 'github' && (
            <GitHubView
              language={state.language}
              accessToken={accessToken}
              onAuthExpired={handleAuthExpired}
              onOpenAndroidRelease={() => handleNavigate('android')}
            />
          )}

          {activeView === 'android' && (
            <AndroidReleaseView
              language={state.language}
              accessToken={accessToken}
              onAuthExpired={handleAuthExpired}
              onOpenGitHub={() => handleNavigate('github')}
            />
          )}

          {activeView === 'history' && (
            <ExecutionHistoryView
              language={state.language}
              accessToken={accessToken}
              entries={state.executionHistory ?? []}
              driveWorkspace={driveWorkspace}
            />
          )}

          {activeView === 'status' && (
            <BackendStatusView
              language={state.language}
              accessToken={accessToken}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeView === 'datasets' && (
            <DatasetsView
              language={state.language}
              datasets={state.datasets}
              allocatedGb={storageByKey.get('trainingDatasets') ?? 35}
              onAddDataset={handleAddDataset}
              onUpdateDataset={handleUpdateDataset}
              onDeleteDataset={handleDeleteDataset}
              onToggleDatasetActive={handleToggleDatasetActive}
            />
          )}

          {activeView === 'config' && (
            <div className="space-y-6">
              <section className="mx-auto max-w-5xl rounded-2xl border border-[#e3e8f0] bg-white p-5">
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'টার্মিনাল নিরাপত্তা ও Google Drive সেটিংস' : 'Terminal Security & Google Drive Settings'}
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {bn ? 'কমান্ড টাইমআউট (সেকেন্ড)' : 'Execution Timeout (sec)'}
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={terminalSettings.timeoutSec}
                      onChange={(e) =>
                        setState((prev) => ({
                          ...prev,
                          terminalSettings: {
                            ...(prev.terminalSettings ?? DEFAULT_TERMINAL_SETTINGS),
                            timeoutSec: Math.max(5, Math.min(60, Number(e.target.value) || 15)),
                          },
                        }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-semibold text-slate-700">
                      {bn ? 'এক্সিকিউশন ইঞ্জিন' : 'Execution Engine'}
                    </p>
                    <p className="mt-1 font-mono text-xs text-slate-600">
                      {backendInfo?.mode === 'external-docker-fastapi'
                        ? 'Docker FastAPI'
                        : 'Local Sandbox (preview)'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-700">Google Drive</p>
                      <p className="truncate text-[11px] text-[#0a6c2f]">{userEmail}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {bn ? 'সাইন আউট' : 'Sign Out'}
                    </button>
                  </div>
                </div>
              </section>

              <ConfigView
                language={state.language}
                modelConfig={state.modelConfig}
                modelFilesGb={storageByKey.get('modelFiles') ?? 40}
                tokenizerGb={storageByKey.get('tokenizerConfig') ?? 5}
                fineTuningGb={storageByKey.get('fineTuning') ?? 10}
                onUpdateConfig={handleUpdateConfig}
              />
            </div>
          )}

          {activeView === 'testing' && (
            <TestingBackupsView
              language={state.language}
              modelConfig={state.modelConfig}
              storageAllocations={state.storageAllocations}
              datasets={state.datasets}
              testCases={state.testCases}
              testResults={state.testResults}
              backups={state.backups}
              backupsGb={storageByKey.get('backups') ?? 10}
              onAddTestCase={handleAddTestCase}
              onDeleteTestCase={handleDeleteTestCase}
              onRecordTestResult={handleRecordTestResult}
              onCreateSnapshot={handleCreateSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onImportPayload={handleImportPayload}
            />
          )}
        </main>
      </div>

      <DownloadLinksModal
        open={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        language={state.language}
      />
    </div>
  );
}
