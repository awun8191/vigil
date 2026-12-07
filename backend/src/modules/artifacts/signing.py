"""Short-lived signed links for artifact delivery.

The token binds one artifact, one user, one disposition and one expiry. A
client can fetch the file through the content route without a bearer token,
so the signature is the only proof of access. Keep the token small and keep
the comparison constant-time.

The payload is signed, not encrypted. It holds no secret: an artifact id, a
user id, an expiry and a disposition.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from uuid import UUID

TOKEN_VERSION = 1
DEFAULT_TTL_SECONDS = 300
_DISPOSITIONS = frozenset({"inline", "attachment"})


class InvalidArtifactToken(Exception):
    """The token is malformed, expired, or does not match the request."""


@dataclass(frozen=True)
class ArtifactToken:
    """The verified claims of an artifact link."""

    artifact_id: UUID
    user_id: UUID
    expires_at: int
    disposition: str


def _b64encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _signature(secret: str, payload: str) -> str:
    message = f"artifact-url:v{TOKEN_VERSION}:{payload}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def issue_artifact_token(
    secret: str,
    artifact_id: UUID,
    user_id: UUID,
    disposition: str = "inline",
    ttl_seconds: int = DEFAULT_TTL_SECONDS,
    now: float | None = None,
) -> tuple[str, int]:
    """Return a signed token and its expiry as a Unix timestamp."""
    if disposition not in _DISPOSITIONS:
        raise ValueError(f"Unsupported disposition: {disposition}")
    issued_at = int(now if now is not None else time.time())
    expires_at = issued_at + max(1, ttl_seconds)
    payload = _b64encode(
        json.dumps(
            {
                "v": TOKEN_VERSION,
                "a": str(artifact_id),
                "u": str(user_id),
                "e": expires_at,
                "d": disposition,
            },
            separators=(",", ":"),
            sort_keys=True,
        ).encode()
    )
    return f"{payload}.{_signature(secret, payload)}", expires_at


def verify_artifact_token(
    secret: str,
    token: str,
    artifact_id: UUID,
    disposition: str = "inline",
    now: float | None = None,
) -> ArtifactToken:
    """Return the claims, or raise InvalidArtifactToken."""
    try:
        payload, signature = token.split(".", 1)
    except ValueError as exc:
        raise InvalidArtifactToken("Malformed token") from exc
    if not hmac.compare_digest(signature, _signature(secret, payload)):
        raise InvalidArtifactToken("Bad signature")
    try:
        data = json.loads(_b64decode(payload))
    except (ValueError, TypeError) as exc:
        raise InvalidArtifactToken("Malformed payload") from exc
    if not isinstance(data, dict):
        raise InvalidArtifactToken("Malformed payload")
    if data.get("v") != TOKEN_VERSION:
        raise InvalidArtifactToken("Unsupported token version")
    if data.get("a") != str(artifact_id):
        raise InvalidArtifactToken("Token is for another artifact")
    if data.get("d") != disposition:
        raise InvalidArtifactToken("Token is for another disposition")
    expires_at = data.get("e")
    if not isinstance(expires_at, int):
        raise InvalidArtifactToken("Malformed expiry")
    if expires_at < int(now if now is not None else time.time()):
        raise InvalidArtifactToken("Expired token")
    try:
        user_id = UUID(str(data.get("u")))
    except (ValueError, AttributeError) as exc:
        raise InvalidArtifactToken("Malformed user claim") from exc
    return ArtifactToken(
        artifact_id=artifact_id,
        user_id=user_id,
        expires_at=expires_at,
        disposition=disposition,
    )
