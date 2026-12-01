"""Supabase Auth verification for the commercial sign-in track.

When AUTH_MODE is "supabase", each request carries a Supabase Auth JWT instead
of a local device token. This verifier checks the token against the Supabase
Auth API and returns the verified identity. It fails closed: any non-200
response or network problem raises UnauthorizedError, never None.
"""
from __future__ import annotations

from dataclasses import dataclass

import httpx

from src.config.exceptions import UnauthorizedError
from src.config.settings import Settings


@dataclass(frozen=True)
class VerifiedIdentity:
    """Identity confirmed by Supabase Auth for one access token."""

    sub: str
    email: str | None
    email_verified: bool


class SupabaseAuthVerifier:
    """Verify Supabase Auth access tokens via GET /auth/v1/user."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        if settings.AUTH_MODE == "supabase" and (
            not settings.SUPABASE_URL.strip() or not settings.SUPABASE_ANON_KEY.strip()
        ):
            raise RuntimeError(
                "AUTH_MODE is 'supabase' but SUPABASE_URL or SUPABASE_ANON_KEY is empty. "
                "Set both before booting in Supabase mode."
            )
        self._settings = settings
        self._client = client

    async def verify(self, access_token: str) -> VerifiedIdentity:
        """Return the identity behind access_token, or raise UnauthorizedError."""
        base_url = self._settings.SUPABASE_URL.rstrip("/")
        url = f"{base_url}/auth/v1/user"
        headers = {
            "apikey": self._settings.SUPABASE_ANON_KEY,
            "Authorization": f"Bearer {access_token}",
        }
        try:
            if self._client is not None:
                response = await self._client.get(url, headers=headers, timeout=10.0)
            else:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    response = await client.get(url, headers=headers, timeout=10.0)
        except Exception as exc:
            raise UnauthorizedError(
                message="Supabase token verification failed",
                code="INVALID_TOKEN",
            ) from exc
        if response.status_code != 200:
            raise UnauthorizedError(
                message="Invalid or expired Supabase token",
                code="INVALID_TOKEN",
            )
        try:
            data = response.json()
        except Exception as exc:
            raise UnauthorizedError(
                message="Invalid Supabase verification response",
                code="INVALID_TOKEN",
            ) from exc
        if not isinstance(data, dict):
            raise UnauthorizedError(
                message="Invalid Supabase verification response",
                code="INVALID_TOKEN",
            )
        raw_sub = data.get("sub", data.get("id"))
        sub = str(raw_sub).strip() if raw_sub is not None else ""
        if not sub:
            raise UnauthorizedError(
                message="Invalid Supabase verification response",
                code="INVALID_TOKEN",
            )
        raw_email = data.get("email")
        email = str(raw_email).strip() or None if raw_email is not None else None
        email_verified = bool(
            data.get("email_confirmed_at")
            or data.get("confirmed_at")
            or data.get("email_verified")
        )
        return VerifiedIdentity(sub=sub, email=email, email_verified=email_verified)
