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


def _is_nonempty_timestamp(value: object) -> bool:
    """Return True only for a non-empty, non-whitespace string timestamp."""
    return isinstance(value, str) and bool(value.strip())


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
        email_verified = (
            _is_nonempty_timestamp(data.get("email_confirmed_at"))
            or _is_nonempty_timestamp(data.get("confirmed_at"))
            or data.get("email_verified") is True
        )
        return VerifiedIdentity(sub=sub, email=email, email_verified=email_verified)


@dataclass(frozen=True)
class SessionTokens:
    """A Supabase Auth session returned by sign-in, sign-up or refresh."""

    access_token: str
    refresh_token: str
    expires_in: int
    token_type: str
    user_id: str | None
    email: str | None


class SupabaseAuthClient:
    """Sign in, sign up and refresh against Supabase Auth.

    Unlike the verifier this does not depend on AUTH_MODE: a deployment that
    has a Supabase project can offer email and password sign-in whatever mode
    its bearer tokens use.
    """

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        if not settings.SUPABASE_URL.strip() or not settings.SUPABASE_ANON_KEY.strip():
            raise RuntimeError(
                "Email sign-in needs SUPABASE_URL and SUPABASE_ANON_KEY. Set both."
            )
        self._settings = settings
        self._client = client

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._settings.SUPABASE_ANON_KEY,
            "Content-Type": "application/json",
        }

    async def _request(
        self, path: str, payload: dict[str, str], *, timeout: float = 15.0
    ) -> httpx.Response | None:
        url = f"{self._settings.SUPABASE_URL.rstrip('/')}{path}"
        try:
            if self._client is not None:
                return await self._client.post(
                    url, headers=self._headers(), json=payload, timeout=timeout
                )
            async with httpx.AsyncClient(timeout=timeout) as client:
                return await client.post(
                    url, headers=self._headers(), json=payload, timeout=timeout
                )
        except Exception:
            return None

    @staticmethod
    def _tokens(data: object) -> SessionTokens | None:
        if not isinstance(data, dict):
            return None
        access = data.get("access_token")
        if not access:
            return None
        raw_user = data.get("user")
        user: dict = raw_user if isinstance(raw_user, dict) else {}
        raw_id = user.get("id")
        raw_email = user.get("email")
        return SessionTokens(
            access_token=str(access),
            refresh_token=str(data.get("refresh_token") or ""),
            expires_in=int(data.get("expires_in") or 3600),
            token_type=str(data.get("token_type") or "bearer"),
            user_id=str(raw_id) if raw_id else None,
            email=str(raw_email) if raw_email else None,
        )

    async def sign_in(self, email: str, password: str) -> SessionTokens:
        """Exchange an email and password for a session."""
        response = await self._request(
            "/auth/v1/token?grant_type=password",
            {"email": email, "password": password},
        )
        if response is None:
            raise UnauthorizedError(
                message="Could not reach the sign-in service", code="INVALID_CREDENTIALS"
            )
        if response.status_code != 200:
            raise UnauthorizedError(
                message="Invalid email or password", code="INVALID_CREDENTIALS"
            )
        tokens = self._tokens(response.json() if response.content else None)
        if tokens is None:
            raise UnauthorizedError(
                message="Invalid sign-in response", code="INVALID_CREDENTIALS"
            )
        return tokens

    async def refresh(self, refresh_token: str) -> SessionTokens:
        """Exchange a refresh token for a new session."""
        response = await self._request(
            "/auth/v1/token?grant_type=refresh_token",
            {"refresh_token": refresh_token},
        )
        if response is None or response.status_code != 200:
            raise UnauthorizedError(
                message="Session expired, sign in again", code="INVALID_TOKEN"
            )
        tokens = self._tokens(response.json() if response.content else None)
        if tokens is None:
            raise UnauthorizedError(
                message="Session expired, sign in again", code="INVALID_TOKEN"
            )
        return tokens

    async def sign_up(self, email: str, password: str) -> SessionTokens | None:
        """Create an account. Returns None when email confirmation is required."""
        response = await self._request(
            "/auth/v1/signup", {"email": email, "password": password}
        )
        if response is None:
            raise UnauthorizedError(
                message="Could not reach the sign-up service", code="SIGNUP_FAILED"
            )
        if response.status_code not in (200, 201):
            detail = "Could not create the account"
            try:
                body = response.json()
                detail = str(body.get("msg") or body.get("message") or detail)
            except Exception:
                pass
            raise UnauthorizedError(message=detail, code="SIGNUP_FAILED")
        return self._tokens(response.json() if response.content else None)


__all__ = [
    "SessionTokens",
    "SupabaseAuthClient",
    "SupabaseAuthVerifier",
    "VerifiedIdentity",
]
