import { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DriveFileItem, DriveFolderKey, DriveWorkspaceMap, Language } from '../types/foros';
import { DRIVE_FOLDER_TREE } from '../utils/terminalLogic';
import {
  DriveAuthError,
  createDriveFolder,
  createOrUpdateDriveFile,
  deleteDriveItem,
  downloadDriveFile,
  listDriveItems,
  moveDriveItem,
  readDriveFileContent,
  renameDriveItem,
  uploadLocalFileToDrive,
} from '../services/googleDrive';
import { ConfirmActionModal } from './ConfirmActionModal';

interface GoogleDriveViewProps {
  language: Language;
  accessToken: string;
  userEmail: string;
  driveWorkspace: DriveWorkspaceMap | null;
  initializingWorkspace: boolean;
  onInitializeWorkspace: () => Promise<void>;
  onBackupWorkspaceToDrive: () => Promise<void>;
  onAuthExpired: () => void;
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function GoogleDriveView({
  language,
  accessToken,
  userEmail,
  driveWorkspace,
  initializingWorkspace,
  onInitializeWorkspace,
  onBackupWorkspaceToDrive,
  onAuthExpired,
}: GoogleDriveViewProps) {
  const bn = language === 'bn';
  const [selectedKey, setSelectedKey] = useState<DriveFolderKey>('root');
  const [items, setItems] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [editingItem, setEditingItem] = useState<DriveFileItem | null>(null);
  const [editContent, setEditContent] = useState('');
  const [renameTarget, setRenameTarget] = useState<DriveFileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTarget, setMoveTarget] = useState<DriveFileItem | null>(null);
  const [moveDestKey, setMoveDestKey] = useState<DriveFolderKey>('sourceCode');
  const [deleteTarget, setDeleteTarget] = useState<DriveFileItem | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeFolderId = driveWorkspace?.folders[selectedKey] ?? null;

  const refreshItems = async (folderId: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDriveItems(accessToken, folderId);
      setItems(list);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load Drive folder.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeFolderId) {
      void refreshItems(activeFolderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolderId, accessToken]);

  const handleCreateFolder = async () => {
    if (!activeFolderId || !newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createDriveFolder(accessToken, newName.trim(), activeFolderId);
      setNewName('');
      await refreshItems(activeFolderId);
      setNotice(bn ? 'ফোল্ডার তৈরি হয়েছে।' : 'Folder created in Google Drive.');
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Folder creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (files: FileList | null) => {
    if (!files || !activeFolderId || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        await uploadLocalFileToDrive(accessToken, file, activeFolderId);
      }
      await refreshItems(activeFolderId);
      setNotice(bn ? 'ফাইল আপলোড হয়েছে।' : 'Uploaded file(s) to Google Drive.');
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleOpenTextFile = async (item: DriveFileItem) => {
    if (item.mimeType === FOLDER_MIME) {
      const matched = Object.entries(driveWorkspace?.folders ?? {}).find(([, id]) => id === item.id);
      if (matched) setSelectedKey(matched[0] as DriveFolderKey);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const content = await readDriveFileContent(accessToken, item.id);
      setEditingItem(item);
      setEditContent(content);
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Could not open file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditedFile = async () => {
    if (!editingItem || !activeFolderId) return;
    setBusy(true);
    setError(null);
    try {
      await createOrUpdateDriveFile(accessToken, {
        name: editingItem.name,
        content: editContent,
        mimeType: editingItem.mimeType || 'text/plain',
        existingFileId: editingItem.id,
      });
      setNotice(bn ? `"${editingItem.name}" আপডেট হয়েছে।` : `Updated "${editingItem.name}".`);
      await refreshItems(activeFolderId);
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !renameValue.trim() || !activeFolderId) return;
    setBusy(true);
    try {
      await renameDriveItem(accessToken, renameTarget.id, renameValue.trim());
      setRenameTarget(null);
      await refreshItems(activeFolderId);
      setNotice(bn ? 'নাম পরিবর্তন হয়েছে।' : 'Item renamed.');
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Rename failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMove = async () => {
    if (!moveTarget || !driveWorkspace || !activeFolderId) return;
    const destId = driveWorkspace.folders[moveDestKey];
    if (destId === activeFolderId) {
      setMoveTarget(null);
      return;
    }
    setBusy(true);
    try {
      await moveDriveItem(accessToken, moveTarget.id, activeFolderId, destId);
      setMoveTarget(null);
      await refreshItems(activeFolderId);
      setNotice(bn ? 'ফাইল সরানো হয়েছে।' : 'Moved item to destination folder.');
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Move failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !activeFolderId) return;
    setBusy(true);
    try {
      await deleteDriveItem(accessToken, deleteTarget.id);
      if (editingItem?.id === deleteTarget.id) setEditingItem(null);
      setDeleteTarget(null);
      await refreshItems(activeFolderId);
      setNotice(bn ? 'Google Drive থেকে মুছে ফেলা হয়েছে।' : 'Deleted from Google Drive.');
    } catch (err) {
      if (err instanceof DriveAuthError) return onAuthExpired();
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!driveWorkspace) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#e3e8f0] bg-white p-8 text-center">
        <HardDrive className="mx-auto h-10 w-10 text-[#0a6c2f]" />
        <h1 className="mt-4 text-lg font-bold text-slate-900">
          {bn ? 'Google Drive ওয়ার্কস্পেস তৈরি করুন' : 'Initialize Google Drive Workspace'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {bn
            ? `সংযুক্ত অ্যাকাউন্ট: ${userEmail}। এটি আপনার Google Drive-এ Foros-Creation-AI/ ফোল্ডার কাঠামো তৈরি করবে।`
            : `Connected account: ${userEmail}. This creates the structured Foros-Creation-AI/ folder tree inside your Google Drive.`}
        </p>
        <div className="mt-5 rounded-xl bg-slate-50 p-4 text-left font-mono text-[11px] text-slate-600">
          {DRIVE_FOLDER_TREE.slice(0, 8).map((f) => (
            <div key={f.key}>{f.pathLabel}/</div>
          ))}
          <div>…</div>
        </div>
        <button
          type="button"
          onClick={() => void onInitializeWorkspace()}
          disabled={initializingWorkspace}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0a6c2f] px-6 text-sm font-semibold text-white hover:bg-[#085525] disabled:bg-slate-300"
        >
          <HardDrive className="h-4 w-4" />
          {initializingWorkspace
            ? bn
              ? 'তৈরি হচ্ছে…'
              : 'Creating workspace…'
            : bn
              ? 'Foros-Creation-AI/ তৈরি করুন'
              : 'Create Foros-Creation-AI/ Workspace'}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[270px_1fr]">
      {/* Folder Tree */}
      <aside className="rounded-2xl border border-[#e3e8f0] bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Foros-Creation-AI</h2>
          <button
            type="button"
            onClick={() => void onBackupWorkspaceToDrive()}
            className="rounded-lg bg-[#dff5e6] px-2.5 py-1 text-[11px] font-semibold text-[#0a6c2f] hover:bg-emerald-200"
          >
            {bn ? 'ব্যাকআপ' : 'Backup'}
          </button>
        </div>
        <p className="mt-1 truncate text-[11px] text-slate-500">{userEmail}</p>

        <nav className="mt-4 space-y-0.5">
          {DRIVE_FOLDER_TREE.map((def) => {
            const depth = def.pathLabel.split('/').length - 1;
            const active = selectedKey === def.key;
            return (
              <button
                key={def.key}
                type="button"
                onClick={() => setSelectedKey(def.key)}
                style={{ paddingLeft: `${depth * 14 + 10}px` }}
                className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-xs font-medium ${
                  active ? 'bg-[#eef3fa] text-[#1f447e]' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{def.name}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Folder Contents */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#e3e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <HardDrive className="h-4 w-4 text-[#0a6c2f]" />
            <ChevronRight className="h-4 w-4 text-slate-400" />
            <span className="font-mono text-xs sm:text-sm">
              {DRIVE_FOLDER_TREE.find((d) => d.key === selectedKey)?.pathLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1f447e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163360]"
            >
              <Upload className="h-3.5 w-3.5" />
              {bn ? 'আপলোড' : 'Upload'}
            </button>
            <button
              type="button"
              onClick={() => activeFolderId && void refreshItems(activeFolderId)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh Drive"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={bn ? 'নতুন ফোল্ডারের নাম…' : 'New subfolder name…'}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-[#1f447e] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCreateFolder()}
            disabled={!newName.trim() || busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {bn ? 'ফোল্ডার' : 'Folder'}
          </button>
        </div>

        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">{bn ? 'নাম' : 'Name'}</th>
                <th className="hidden px-3 py-2 font-semibold sm:table-cell">{bn ? 'আপডেট' : 'Modified'}</th>
                <th className="px-3 py-2 text-right font-semibold">{bn ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-400">
                    {bn ? 'Google Drive থেকে লোড হচ্ছে…' : 'Loading from Google Drive…'}
                  </td>
                </tr>
              )}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-400">
                    {bn ? 'এই ফোল্ডারে এখনো কোনো ফাইল নেই।' : 'This folder is empty.'}
                  </td>
                </tr>
              )}
              {!loading &&
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleOpenTextFile(item)}
                        className="flex items-center gap-2 font-medium text-slate-900 hover:text-[#1f447e]"
                      >
                        {item.mimeType === FOLDER_MIME ? (
                          <Folder className="h-4 w-4 text-[#1f447e]" />
                        ) : (
                          <FileText className="h-4 w-4 text-slate-400" />
                        )}
                        <span className="truncate">{item.name}</span>
                      </button>
                    </td>
                    <td className="hidden px-3 py-2.5 text-slate-500 sm:table-cell">
                      {item.modifiedTime ? new Date(item.modifiedTime).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {item.mimeType !== FOLDER_MIME && (
                          <button
                            type="button"
                            onClick={() => void downloadDriveFile(accessToken, item.id, item.name)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            title="Download"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(item);
                            setRenameValue(item.name);
                          }}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                          title="Rename"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMoveTarget(item)}
                          className="rounded px-1.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Move
                        </button>
                        {item.webViewLink && (
                          <a
                            href={item.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                            title="Open in Drive"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* Inline text/code editor for Drive file */}
        {editingItem && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="font-mono text-xs font-semibold text-slate-800">{editingItem.name}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-md px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveEditedFile()}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0a6c2f] px-3 py-1 text-xs font-semibold text-white hover:bg-[#085525]"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save to Drive
                </button>
              </div>
            </div>
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="h-48 w-full rounded-lg border border-slate-200 bg-[#0b1220] p-3 font-mono text-xs text-slate-100 focus:outline-none"
              spellCheck={false}
            />
          </div>
        )}
      </section>

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">{bn ? 'নাম পরিবর্তন করুন' : 'Rename item'}</h3>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1f447e] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="rounded-lg border px-3 py-1.5 text-xs">
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button type="button" onClick={() => void handleConfirmRename()} className="rounded-lg bg-[#1f447e] px-3 py-1.5 text-xs font-semibold text-white">
                {bn ? 'সংরক্ষণ' : 'Rename'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">
              {bn ? `"${moveTarget.name}" সরান` : `Move "${moveTarget.name}"`}
            </h3>
            <select
              value={moveDestKey}
              onChange={(e) => setMoveDestKey(e.target.value as DriveFolderKey)}
              className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              {DRIVE_FOLDER_TREE.map((def) => (
                <option key={def.key} value={def.key}>
                  {def.pathLabel}
                </option>
              ))}
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setMoveTarget(null)} className="rounded-lg border px-3 py-1.5 text-xs">
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button type="button" onClick={() => void handleConfirmMove()} className="rounded-lg bg-[#1f447e] px-3 py-1.5 text-xs font-semibold text-white">
                {bn ? 'সরান' : 'Move'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title={bn ? 'Google Drive থেকে মুছে ফেলবেন?' : 'Delete from Google Drive?'}
        description={
          deleteTarget
            ? bn
              ? `"${deleteTarget.name}" Google Drive থেকে স্থায়ীভাবে মুছে ফেলা হবে।`
              : `This will permanently delete "${deleteTarget.name}" from your Google Drive.`
            : ''
        }
        confirmLabel={bn ? 'মুছে ফেলুন' : 'Delete'}
        cancelLabel={bn ? 'বাতিল' : 'Cancel'}
        busy={busy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
