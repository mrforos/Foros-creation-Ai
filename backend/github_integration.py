"""Authorized GitHub REST API v3 client (tokens remain strictly server-side)."""
from __future__ import annotations

import base64
import os
from typing import Optional

import httpx

GITHUB_API = "https://api.github.com"


def _headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def resolve_github_token(override: Optional[str] = None) -> Optional[str]:
    token = (override or os.getenv("GITHUB_TOKEN") or "").strip()
    return token or None


async def get_github_status(token: Optional[str] = None) -> dict:
    resolved = resolve_github_token(token)
    if not resolved:
        return {"connected": False, "reason": "GITHUB_TOKEN is not configured."}
    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get(f"{GITHUB_API}/user", headers=_headers(resolved))
    if resp.status_code != 200:
        return {"connected": False, "reason": f"GitHub API returned HTTP {resp.status_code}."}
    data = resp.json()
    return {"connected": True, "login": data.get("login"), "name": data.get("name")}


async def list_repositories(token: Optional[str] = None) -> list[dict]:
    resolved = resolve_github_token(token)
    if not resolved:
        return []
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"{GITHUB_API}/user/repos",
            params={"sort": "updated", "per_page": 25},
            headers=_headers(resolved),
        )
    resp.raise_for_status()
    return [
        {
            "name": r.get("name"),
            "full_name": r.get("full_name"),
            "private": r.get("private"),
            "html_url": r.get("html_url"),
            "default_branch": r.get("default_branch"),
        }
        for r in resp.json()
    ]


async def create_repository(name: str, private: bool, description: str, token: Optional[str] = None) -> dict:
    resolved = resolve_github_token(token)
    if not resolved:
        raise RuntimeError("GITHUB_TOKEN is not configured.")
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            f"{GITHUB_API}/user/repos",
            json={"name": name, "private": private, "description": description, "auto_init": True},
            headers=_headers(resolved),
        )
    resp.raise_for_status()
    data = resp.json()
    return {"name": data.get("name"), "full_name": data.get("full_name"), "html_url": data.get("html_url")}


async def upsert_file(owner: str, repo: str, path: str, content: str, message: str, branch: str = "main", token: Optional[str] = None) -> dict:
    resolved = resolve_github_token(token)
    if not resolved:
        raise RuntimeError("GITHUB_TOKEN is not configured.")
    url = f"{GITHUB_API}/repos/{owner}/{repo}/contents/{path.lstrip('/')}"
    async with httpx.AsyncClient(timeout=12.0) as client:
        existing = await client.get(url, params={"ref": branch}, headers=_headers(resolved))
        sha = existing.json().get("sha") if existing.status_code == 200 else None
        payload = {
            "message": message,
            "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
            "branch": branch,
        }
        if sha:
            payload["sha"] = sha
        resp = await client.put(url, json=payload, headers=_headers(resolved))
    resp.raise_for_status()
    return resp.json().get("commit", {})
