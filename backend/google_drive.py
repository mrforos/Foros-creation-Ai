"""Google Drive API v3 workspace helper for the unified FastAPI backend."""
from __future__ import annotations

import httpx

DRIVE_API = "https://www.googleapis.com/drive/v3"
FOLDER_MIME = "application/vnd.google-apps.folder"

WORKSPACE_TREE = [
    ("root", "Foros-Creation-AI", None),
    ("workspace", "Workspace", "root"),
    ("projects", "Projects", "root"),
    ("source_code", "Source-Code", "root"),
    ("packages", "Packages", "root"),
    ("terminal", "Terminal", "root"),
    ("execution_logs", "Execution-Logs", "root"),
    ("outputs", "Outputs", "root"),
    ("backups", "Backups", "root"),
]


async def ensure_workspace_folders(access_token: str) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {access_token}"}
    ids: dict[str, str] = {}

    async with httpx.AsyncClient(timeout=15.0) as client:
        for key, name, parent_key in WORKSPACE_TREE:
            parent_clause = f" and '{ids[parent_key]}' in parents" if parent_key else " and 'root' in parents"
            q = f"name='{name}' and mimeType='{FOLDER_MIME}' and trashed=false{parent_clause}"
            lookup = await client.get(f"{DRIVE_API}/files", params={"q": q, "fields": "files(id,name)", "pageSize": 1}, headers=headers)
            lookup.raise_for_status()
            files = lookup.json().get("files", [])
            if files:
                ids[key] = files[0]["id"]
            else:
                body = {"name": name, "mimeType": FOLDER_MIME}
                if parent_key:
                    body["parents"] = [ids[parent_key]]
                created = await client.post(f"{DRIVE_API}/files", params={"fields": "id"}, json=body, headers=headers)
                created.raise_for_status()
                ids[key] = created.json()["id"]
    return ids
