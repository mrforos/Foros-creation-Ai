import type { DriveFileItem, DriveFolderKey, DrivePhotoHistoryItem, DriveWorkspaceMap } from '../types/foros';
import { DRIVE_FOLDER_TREE } from '../utils/terminalLogic';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please reconnect your Google account.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401) {
    throw new DriveAuthError();
  }
  return resp;
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findFolderByName(token: string, name: string, parentId: string | null): Promise<string | null> {
  const parentClause = parentId ? ` and '${escapeQueryValue(parentId)}' in parents` : ` and 'root' in parents`;
  const q = `name='${escapeQueryValue(name)}' and mimeType='${FOLDER_MIME}' and trashed=false${parentClause}`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&spaces=drive`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Google Drive folder lookup failed (${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = (await resp.json()) as { files?: Array<{ id: string; name: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function createDriveFolder(
  token: string,
  name: string,
  parentId?: string | null,
): Promise<DriveFileItem> {
  const body: Record<string, unknown> = {
    name: name.trim(),
    mimeType: FOLDER_MIME,
    ...(parentId ? { parents: [parentId] } : {}),
  };
  const resp = await driveFetch(`${DRIVE_API}/files?fields=id,name,mimeType,modifiedTime,parents,webViewLink`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Could not create folder "${name}" (${resp.status}): ${errText.slice(0, 160)}`);
  }
  return (await resp.json()) as DriveFileItem;
}

/**
 * Idempotently creates/discovers the exact Foros-Creation-AI/ folder hierarchy in Google Drive.
 */
export async function ensureForosWorkspace(token: string): Promise<DriveWorkspaceMap> {
  const folders = {} as Record<DriveFolderKey, string>;

  for (const def of DRIVE_FOLDER_TREE) {
    const parentId = def.parent ? folders[def.parent] : null;
    const existingId = await findFolderByName(token, def.name, parentId);
    if (existingId) {
      folders[def.key] = existingId;
    } else {
      const created = await createDriveFolder(token, def.name, parentId);
      folders[def.key] = created.id;
    }
  }

  return {
    rootId: folders.root,
    folders,
    initializedAt: new Date().toISOString(),
  };
}

export async function listDriveItems(token: string, folderId: string): Promise<DriveFileItem[]> {
  const q = `'${escapeQueryValue(folderId)}' in parents and trashed=false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,size,modifiedTime,parents,webViewLink)&orderBy=folder,name&pageSize=100`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Could not list Drive items (${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = (await resp.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function createOrUpdateDriveFile(
  token: string,
  params: {
    name: string;
    content: string;
    mimeType?: string;
    parentId?: string;
    existingFileId?: string;
  },
): Promise<DriveFileItem> {
  const mimeType = params.mimeType || 'text/plain';

  // If updating an existing file by ID, patch its media content directly.
  if (params.existingFileId) {
    const resp = await driveFetch(
      `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(params.existingFileId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': mimeType },
        body: params.content,
      },
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Failed to update "${params.name}" (${resp.status}): ${errText.slice(0, 160)}`);
    }
    return (await resp.json()) as DriveFileItem;
  }

  // Check if a file with same name already exists in this folder to avoid duplicate clutter.
  if (params.parentId) {
    const q = `name='${escapeQueryValue(params.name)}' and '${escapeQueryValue(params.parentId)}' in parents and mimeType!='${FOLDER_MIME}' and trashed=false`;
    const checkResp = await driveFetch(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`,
      token,
    );
    if (checkResp.ok) {
      const checkData = (await checkResp.json()) as { files?: Array<{ id: string }> };
      const existingId = checkData.files?.[0]?.id;
      if (existingId) {
        return createOrUpdateDriveFile(token, { ...params, existingFileId: existingId });
      }
    }
  }

  const boundary = `foros_${Date.now().toString(36)}`;
  const metadata = {
    name: params.name,
    mimeType,
    ...(params.parentId ? { parents: [params.parentId] } : {}),
  };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${mimeType}; charset=UTF-8`,
    '',
    params.content,
    `--${boundary}--`,
  ].join('\r\n');

  const resp = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: multipartBody,
    },
  );
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Failed to upload "${params.name}" (${resp.status}): ${errText.slice(0, 160)}`);
  }
  return (await resp.json()) as DriveFileItem;
}

export async function uploadLocalFileToDrive(
  token: string,
  file: File,
  parentId: string,
): Promise<DriveFileItem> {
  const boundary = `foros_bin_${Date.now().toString(36)}`;
  const metadata = { name: file.name, parents: [parentId] };
  const head = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`,
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const combined = new Uint8Array(head.length + fileBytes.length + tail.length);
  combined.set(head, 0);
  combined.set(fileBytes, head.length);
  combined.set(tail, head.length + fileBytes.length);

  const resp = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: combined,
    },
  );
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Upload failed (${resp.status}): ${errText.slice(0, 160)}`);
  }
  return (await resp.json()) as DriveFileItem;
}

export async function readDriveFileContent(token: string, fileId: string): Promise<string> {
  const resp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, token);
  if (!resp.ok) {
    throw new Error(`Failed to read file (${resp.status}).`);
  }
  return resp.text();
}

export async function renameDriveItem(token: string, fileId: string, newName: string): Promise<DriveFileItem> {
  const resp = await driveFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName.trim() }),
    },
  );
  if (!resp.ok) {
    throw new Error(`Failed to rename item (${resp.status}).`);
  }
  return (await resp.json()) as DriveFileItem;
}

export async function moveDriveItem(
  token: string,
  fileId: string,
  fromParentId: string,
  toParentId: string,
): Promise<DriveFileItem> {
  const url = `${DRIVE_API}/files/${encodeURIComponent(fileId)}?addParents=${encodeURIComponent(toParentId)}&removeParents=${encodeURIComponent(fromParentId)}&fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`;
  const resp = await driveFetch(url, token, { method: 'PATCH' });
  if (!resp.ok) {
    throw new Error(`Failed to move item (${resp.status}).`);
  }
  return (await resp.json()) as DriveFileItem;
}

export async function deleteDriveItem(token: string, fileId: string): Promise<void> {
  const resp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'DELETE',
  });
  if (!resp.ok && resp.status !== 204) {
    throw new Error(`Failed to delete item (${resp.status}).`);
  }
}

export async function downloadDriveFile(token: string, fileId: string, fileName: string): Promise<void> {
  const resp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, token);
  if (!resp.ok) {
    throw new Error(`Failed to download "${fileName}" (${resp.status}).`);
  }
  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(objectUrl);
}

export async function fetchDriveFileAsBase64(
  token: string,
  fileId: string,
): Promise<{ base64Data: string; mimeType: string; sizeBytes: number }> {
  const resp = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, token);
  if (!resp.ok) {
    throw new Error(`Failed to load file from Google Drive (${resp.status}).`);
  }
  const blob = await resp.blob();
  const mimeType = blob.type || 'image/png';
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return {
    base64Data: btoa(binary),
    mimeType,
    sizeBytes: buf.length,
  };
}

const PHOTO_HISTORY_FILENAME = 'foros-photo-history.json';

export async function loadPhotoHistoryFromDrive(
  token: string,
  photoEditsFolderId: string,
): Promise<DrivePhotoHistoryItem[]> {
  const q = `name='${PHOTO_HISTORY_FILENAME}' and '${escapeQueryValue(photoEditsFolderId)}' in parents and trashed=false`;
  const resp = await driveFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`,
    token,
  );
  if (!resp.ok) return [];
  const data = (await resp.json()) as { files?: Array<{ id: string }> };
  const fileId = data.files?.[0]?.id;
  if (!fileId) return [];
  const raw = await readDriveFileContent(token, fileId);
  const parsed = JSON.parse(raw) as DrivePhotoHistoryItem[];
  return Array.isArray(parsed) ? parsed : [];
}

export async function savePhotoHistoryEntryToDrive(
  token: string,
  photoEditsFolderId: string,
  entry: DrivePhotoHistoryItem,
): Promise<DrivePhotoHistoryItem[]> {
  const existing = await loadPhotoHistoryFromDrive(token, photoEditsFolderId).catch(() => []);
  const deduped = [entry, ...existing.filter((item) => item.id !== entry.id)].slice(0, 60);
  await createOrUpdateDriveFile(token, {
    name: PHOTO_HISTORY_FILENAME,
    content: JSON.stringify(deduped, null, 2),
    mimeType: 'application/json',
    parentId: photoEditsFolderId,
  });
  return deduped;
}

