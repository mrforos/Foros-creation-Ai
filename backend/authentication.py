"""Server-side Google OAuth bearer verification and internal token authentication."""
from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass
from typing import Optional

import httpx
from fastapi import Header, HTTPException

from backend.config import load_config
from backend.security import verify_constant_time


@dataclass(frozen=True)
class AuthenticatedUser:
    user_key: str
    email: str


_token_cache: dict[str, tuple[AuthenticatedUser, float]] = {}


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def verify_google_token(access_token: str) -> AuthenticatedUser:
    token = (access_token or "").strip()
    if len(token) < 20 or len(token) > 4096:
        raise HTTPException(status_code=401, detail="Invalid Google OAuth token format.")

    now = time.time()
    digest = _hash_token(token)
    cached = _token_cache.get(digest)
    if cached and cached[1] > now:
        return cached[0]

    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get("https://oauth2.googleapis.com/tokeninfo", params={"access_token": token})
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Google OAuth token expired or invalid.")
    data = resp.json()
    subject = data.get("sub") or data.get("email")
    if not subject:
        raise HTTPException(status_code=401, detail="Token missing subject identity.")

    user_key = f"u_{hashlib.sha256(str(subject).encode('utf-8')).hexdigest()[:16]}"
    user = AuthenticatedUser(user_key=user_key, email=str(data.get("email") or "authenticated-user"))
    ttl = min(120, max(15, int(data.get("expires_in", 120))))
    _token_cache[digest] = (user, now + ttl)
    return user


async def require_authenticated_user(
    authorization: Optional[str] = Header(default=None),
) -> AuthenticatedUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Authorization Bearer token.")
    return await verify_google_token(authorization.removeprefix("Bearer ").strip())


def require_internal_backend_token(
    x_foros_backend_token: Optional[str] = Header(default=None),
) -> None:
    cfg = load_config()
    if cfg.execution_backend_token:
        if not verify_constant_time(cfg.execution_backend_token, x_foros_backend_token or ""):
            raise HTTPException(status_code=403, detail="Invalid internal backend token.")
