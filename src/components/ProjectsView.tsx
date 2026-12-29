import { useState } from 'react';
import { CloudUpload, Download, FolderGit2, Play, Plus, Trash2 } from 'lucide-react';
import type {
  DriveWorkspaceMap,
  Language,
  ProjectRuntime,
  WorkspaceProject,
} from '../types/foros';
import { buildProjectTemplate } from '../utils/terminalLogic';
import { createDriveFolder, createOrUpdateDriveFile } from '../services/googleDrive';
import { ConfirmActionModal } from './ConfirmActionModal';
import { AndroidReleaseView } from './AndroidReleaseView';

interface ProjectsViewProps {
  language: Language;
  accessToken: string;
  projects: WorkspaceProject[];
  driveWorkspace: DriveWorkspaceMap | null;
  onAddProject: (project: WorkspaceProject) => void;
  onUpdateProject: (id: string, patch: Partial<WorkspaceProject>) => void;
  onDeleteProject: (id: string) => void;
  onRunInTerminal: (command: string) => void;
  onAuthExpired: () => void;
  onOpenGitHub?: () => void;
}

const RUNTIME_BADGE: Record<ProjectRuntime, string> = {
  python: 'Python 3',
  node: 'Node.js',
  java: 'Java / OpenJDK',
  cpp: 'C / C++',
};

export function ProjectsView({
  language,
  accessToken,
  projects,
  driveWorkspace,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onRunInTerminal,
  onAuthExpired,
  onOpenGitHub,
}: ProjectsViewProps) {
  const bn = language === 'bn';
  const [name, setName] = useState('');
  const [runtime, setRuntime] = useState<ProjectRuntime>('python');
  const [creating, setCreating] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceProject | null>(null);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    setNotice(null);

    try {
      const tpl = buildProjectTemplate(runtime, name);
      const sandboxDir = `projects/${tpl.name}`;

      // Write real project files inside the user's isolated sandbox.
      for (const file of tpl.files) {
        const resp = await fetch('/api/terminal/file', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ path: `${sandboxDir}/${file.path}`, content: file.content }),
        });
        if (resp.status === 401) {
          onAuthExpired();
          return;
        }
        if (!resp.ok) {
          const data = await resp.json().catch(() => ({}));
          throw new Error(data.error || `Failed to create ${file.path}`);
        }
      }

      // Optionally sync immediately into Google Drive Workspace/Projects/<name>/ if initialized.
      let driveFolderId: string | undefined;
      if (driveWorkspace) {
        const folder = await createDriveFolder(accessToken, tpl.name, driveWorkspace.folders.projects);
        driveFolderId = folder.id;
        for (const file of tpl.files) {
          await createOrUpdateDriveFile(accessToken, {
            name: file.path,
            content: file.content,
            parentId: folder.id,
          });
        }
      }

      const now = new Date().toISOString();
      onAddProject({
        id: `proj-${Date.now()}`,
        name: tpl.name,
        runtime,
        entryFile: tpl.entryFile,
        description: tpl.description,
        sandboxDir,
        driveFolderId,
        files: tpl.files.map((f) => f.path),
        createdAt: now,
        updatedAt: now,
      });

      setName('');
      setNotice(
        driveFolderId
          ? bn
            ? `প্রজেক্ট "${tpl.name}" স্যান্ডবক্স এবং Google Drive-এ তৈরি হয়েছে।`
            : `Project "${tpl.name}" created in sandbox and saved to Google Drive.`
          : bn
            ? `প্রজেক্ট "${tpl.name}" স্যান্ডবক্সে তৈরি হয়েছে। Drive-এ সেভ করতে "Sync to Drive" চাপুন।`
            : `Project "${tpl.name}" created in sandbox. Click "Sync to Drive" to persist it.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Project creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleSyncToDrive = async (project: WorkspaceProject) => {
    if (!driveWorkspace) {
      setError(bn ? 'আগে Google Drive ট্যাব থেকে ওয়ার্কস্পেস চালু করুন।' : 'Initialize Google Drive workspace first.');
      return;
    }
    setSyncingId(project.id);
    setError(null);
    try {
      const folderId =
        project.driveFolderId ||
        (await createDriveFolder(accessToken, project.name, driveWorkspace.folders.projects)).id;

      for (const relFile of project.files) {
        const fileResp = await fetch(
          `/api/terminal/file?path=${encodeURIComponent(`${project.sandboxDir}/${relFile}`)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!fileResp.ok) continue;
        const data = (await fileResp.json()) as { content?: string };
        await createOrUpdateDriveFile(accessToken, {
          name: relFile,
          content: data.content ?? '',
          parentId: folderId,
        });
      }

      onUpdateProject(project.id, { driveFolderId: folderId, updatedAt: new Date().toISOString() });
      setNotice(
        bn
          ? `"${project.name}" Google Drive Workspace/Projects/ ফোল্ডারে সিঙ্ক হয়েছে।`
          : `Synced "${project.name}" to Google Drive Workspace/Projects/.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive sync failed.');
    } finally {
      setSyncingId(null);
    }
  };

  const runCommandForProject = (project: WorkspaceProject): string => {
    if (project.runtime === 'python') return `python3 ${project.sandboxDir}/${project.entryFile}`;
    if (project.runtime === 'node') return `node ${project.sandboxDir}/${project.entryFile}`;
    if (project.runtime === 'cpp') return `g++ ${project.sandboxDir}/${project.entryFile} -o ${project.sandboxDir}/app`;
    return `cat ${project.sandboxDir}/${project.entryFile}`;
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <AndroidReleaseView
        language={language}
        accessToken={accessToken}
        onAuthExpired={onAuthExpired}
        onOpenGitHub={onOpenGitHub}
        embedded
      />

      <section className="rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <h1 className="text-lg font-bold text-slate-900">
          {bn ? 'প্রজেক্ট ওয়ার্কস্পেস' : 'Projects Workspace'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {bn
            ? 'Python, Node.js, Java বা C/C++ প্রজেক্ট তৈরি করে টার্মিনালে রান করুন এবং Google Drive-এ সংরক্ষণ করুন।'
            : 'Create starter projects, execute them inside the isolated terminal, and persist source files in Google Drive.'}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bn ? 'প্রজেক্টের নাম (যেমন: my-python-app)' : 'Project name (e.g., my-python-app)'}
            className="min-h-[42px] rounded-lg border border-slate-200 px-3 text-sm focus:border-[#1f447e] focus:outline-none"
          />
          <select
            value={runtime}
            onChange={(e) => setRuntime(e.target.value as ProjectRuntime)}
            className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-[#1f447e] focus:outline-none"
          >
            <option value="python">Python 3</option>
            <option value="node">Node.js</option>
            <option value="java">Java / OpenJDK</option>
            <option value="cpp">C / C++</option>
          </select>
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={creating || !name.trim()}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#1f447e] px-5 text-sm font-semibold text-white hover:bg-[#163360] disabled:bg-slate-300"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Creating…' : bn ? 'নতুন প্রজেক্ট' : 'Create Project'}
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}
      </section>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FolderGit2 className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-semibold text-slate-700">
            {bn ? 'এখনো কোনো প্রজেক্ট তৈরি করা হয়নি' : 'No projects yet'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {bn ? 'উপরে একটি নাম লিখে প্রথম প্রজেক্ট তৈরি করুন।' : 'Create your first starter project above.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((proj) => (
            <article key={proj.id} className="flex flex-col justify-between rounded-2xl border border-[#e3e8f0] bg-white p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-mono text-base font-bold text-slate-900">{proj.name}</h2>
                    <span className="mt-1 inline-block rounded-md bg-[#eef3fa] px-2 py-0.5 text-[11px] font-semibold text-[#1f447e]">
                      {RUNTIME_BADGE[proj.runtime]}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(proj)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label={`Delete ${proj.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2.5 text-xs text-slate-600">{proj.description}</p>
                <p className="mt-2 font-mono text-[11px] text-slate-500">
                  {proj.sandboxDir}/ ({proj.files.join(', ')})
                </p>
                {proj.driveFolderId && (
                  <p className="mt-1.5 text-[11px] font-medium text-[#0a6c2f]">
                    {bn ? 'Google Drive-এ সংরক্ষিত' : 'Synced to Google Drive'}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => onRunInTerminal(runCommandForProject(proj))}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0b1220] px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-slate-800"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {bn ? 'টার্মিনালে রান' : 'Run in Terminal'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncToDrive(proj)}
                  disabled={syncingId === proj.id}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-[#0a6c2f]" />
                  {syncingId === proj.id ? 'Syncing…' : bn ? 'Drive-এ সিঙ্ক' : 'Sync to Drive'}
                </button>
                <a
                  href="/Foros-Creation-AI-1.0.0-release.apk"
                  download="Foros-Creation-AI-1.0.0-release.apk"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#0a6c2f] hover:bg-emerald-100"
                  title={bn ? 'APK ডাউনলোড' : 'Download APK'}
                >
                  <Download className="h-3.5 w-3.5" />
                  APK
                </a>
                <a
                  href="/Foros-Creation-AI-1.0.0-release.aab"
                  download="Foros-Creation-AI-1.0.0-release.aab"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1f447e] hover:bg-blue-100"
                  title={bn ? 'AAB ডাউনলোড' : 'Download AAB'}
                >
                  <Download className="h-3.5 w-3.5" />
                  AAB
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title={bn ? 'প্রজেক্ট তালিকা থেকে মুছবেন?' : 'Remove project?'}
        description={
          deleteTarget
            ? bn
              ? `"${deleteTarget.name}" প্রজেক্টটি তালিকা থেকে সরানো হবে। Google Drive কপিটি নিরাপদে থাকবে।`
              : `Remove "${deleteTarget.name}" from your project list? Any copy already saved in Google Drive remains safe.`
            : ''
        }
        confirmLabel={bn ? 'সরান' : 'Remove'}
        cancelLabel={bn ? 'বাতিল' : 'Cancel'}
        onConfirm={() => {
          if (deleteTarget) onDeleteProject(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
