"""OIDC bearer token verification for GCP Pub/Sub HTTPS push subscriptions."""
from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

import httpx

from src.config.exceptions import UnauthorizedError
from src.config.settings import Settings

_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
_VALID_ISSUERS = frozenset({"https://accounts.google.com", "accounts.google.com"})


async def _default_fetch_tokeninfo(token: str) -> Mapping[str, Any]:
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(_TOKENINFO_URL, params={"id_token": token})
        if resp.status_code != 200:
            raise UnauthorizedError(
                message="Invalid Pub/Sub OIDC token",
                code="INVALID_WEBHOOK_TOKEN",
            )
        data = resp.json()
        if not isinstance(data, Mapping):
            raise UnauthorizedError(
                message="Malformed OIDC token claims",
                code="INVALID_WEBHOOK_TOKEN",
            )
        return data


async def verify_pubsub_oidc_token(
    authorization_header: str | None,
    settings: Settings,
    *,
    fetch_claims: Callable[[str], Any] | None = None,
) -> Mapping[str, Any]:
    """Validate a GCP Pub/Sub OIDC Bearer token against configured audience and service account."""
    if not authorization_header or not authorization_header.startswith("Bearer "):
        raise UnauthorizedError(
            message="Missing Pub/Sub OIDC Bearer token",
            code="MISSING_WEBHOOK_TOKEN",
        )
    token = authorization_header[len("Bearer ") :].strip()
    if not token:
        raise UnauthorizedError(
            message="Empty Pub/Sub OIDC Bearer token",
            code="MISSING_WEBHOOK_TOKEN",
        )

    expected_aud = (settings.PUBSUB_WEBHOOK_AUDIENCE or "").strip()
    expected_email = (settings.PUBSUB_SERVICE_ACCOUNT_EMAIL or "").strip().lower()
    if not expected_aud or not expected_email:
        raise UnauthorizedError(
            message="Pub/Sub webhook OIDC verification is not configured",
            code="WEBHOOK_OIDC_UNCONFIGURED",
        )

    fetcher = fetch_claims or _default_fetch_tokeninfo
    claims = await fetcher(token)
    if not isinstance(claims, Mapping):
        raise UnauthorizedError(
            message="Malformed OIDC token claims",
            code="INVALID_WEBHOOK_TOKEN",
        )

    issuer = str(claims.get("iss") or "").strip()
    if issuer not in _VALID_ISSUERS:
        raise UnauthorizedError(
            message="Unexpected OIDC token issuer",
            code="INVALID_WEBHOOK_TOKEN",
        )

    if str(claims.get("aud") or "").strip() != expected_aud:
        raise UnauthorizedError(
            message="Pub/Sub OIDC audience mismatch",
            code="INVALID_WEBHOOK_TOKEN",
        )

    actual_email = str(claims.get("email") or "").strip().lower()
    raw_email_verified = claims.get("email_verified")
    if isinstance(raw_email_verified, bool):
        email_verified = raw_email_verified
    else:
        email_verified = str(raw_email_verified or "").strip().lower() in ("true", "1")
    if actual_email != expected_email or not email_verified:
        raise UnauthorizedError(
            message="Pub/Sub OIDC service account mismatch",
            code="INVALID_WEBHOOK_TOKEN",
        )

    return claims
