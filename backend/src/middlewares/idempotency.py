"""Pure ASGI middleware implementing authentication-scoped idempotency locking and response caching."""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
import hashlib
import hmac
import json
import posixpath
import re
import time
from typing import Any, Protocol, runtime_checkable

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from src.config.exceptions import UnauthorizedError
from src.config.security import hash_token
from src.config.settings import Settings, get_settings

IDEMPOTENCY_HEADER = b"idempotency-key"
AUTHORIZATION_HEADER = b"authorization"
MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

# Maximum request body bytes buffered for SHA-256 payload digest calculation.
# Requests exceeding this limit bypass idempotency caching to prevent memory exhaustion.
DEFAULT_MAX_BODY_BYTES = 1 * 1024 * 1024  # 1 MiB

# Server-side domain separators for cryptographic key derivation.
PRINCIPAL_DOMAIN_SEPARATOR = "vigil:idempotency:principal:v1"
SLOT_KEY_DOMAIN_SEPARATOR = "vigil:idempotency:slot:v1"
COMPOSITE_KEY_DOMAIN_SEPARATOR = "vigil:idempotency:composite:v1"

# Authentication and credential-issuing endpoint suffixes excluded from idempotency caching.
EXCLUDED_AUTH_SUFFIXES: tuple[str, ...] = (
    "/auth/pair",
    "/auth/login",
    "/auth/refresh",
    "/auth/signup",
)

# Response headers that indicate credential/session material and must never be cached.
SENSITIVE_RESPONSE_HEADERS: frozenset[bytes] = frozenset({
    b"set-cookie",
    b"authorization",
    b"x-auth-token",
})

# JSON response body keys that indicate bearer or session token material.
SENSITIVE_BODY_KEYS: frozenset[str] = frozenset({
    "access_token",
    "refresh_token",
    "device_token",
    "id_token",
    "bearer_token",
    "session_token",
})

PrincipalResolver = Callable[[Scope], Awaitable[str | None]]


class CachedResponse:
    """Immutable representation of a cached HTTP response."""

    def __init__(
        self,
        status_code: int,
        headers: list[tuple[bytes, bytes]],
        body: bytes,
        request_body_hash: str | None = None,
        composite_key: str | None = None,
    ) -> None:
        self.status_code = status_code
        self.headers = headers
        self.body = body
        self.request_body_hash = request_body_hash
        self.composite_key = composite_key


@runtime_checkable
class IdempotencyStore(Protocol):
    """Protocol defining the idempotency storage engine contract."""

    async def get(self, key: str) -> CachedResponse | str | None:
        """Returns CachedResponse if completed, 'IN_FLIGHT' if processing, or None."""
        ...

    async def set_in_flight(self, key: str, ttl_seconds: int = 300) -> bool:
        """Acquire lock for key. Returns False if key already exists."""
        ...

    async def set_completed(self, key: str, response: CachedResponse, ttl_seconds: int = 86400) -> None:
        """Cache completed response."""
        ...

    async def release(self, key: str) -> None:
        """Release in-flight lock if execution failed or was cancelled."""
        ...


class InMemoryIdempotencyStore:
    """Thread-safe and asyncio-locked in-memory store for development and testing."""

    def __init__(self) -> None:
        self._entries: dict[str, dict[str, Any]] = {}
        self._lock = asyncio.Lock()

    async def get(self, key: str) -> CachedResponse | str | None:
        async with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry["expires_at"] <= time.time():
                del self._entries[key]
                return None
            return entry["payload"]

    async def set_in_flight(self, key: str, ttl_seconds: int = 300) -> bool:
        async with self._lock:
            now = time.time()
            entry = self._entries.get(key)
            if entry is not None and entry["expires_at"] > now:
                return False
            self._entries[key] = {
                "payload": "IN_FLIGHT",
                "expires_at": now + ttl_seconds,
            }
            return True

    async def set_completed(self, key: str, response: CachedResponse, ttl_seconds: int = 86400) -> None:
        async with self._lock:
            self._entries[key] = {
                "payload": response,
                "expires_at": time.time() + ttl_seconds,
            }

    async def release(self, key: str) -> None:
        async with self._lock:
            entry = self._entries.get(key)
            if entry is not None and entry["payload"] == "IN_FLIGHT":
                del self._entries[key]


def _normalize_path(path: str) -> str:
    """Normalize an HTTP request path to canonical form without trailing slash."""
    if not path:
        return "/"
    collapsed = re.sub(r"/+", "/", path)
    normalized = posixpath.normpath(collapsed)
    if not normalized.startswith("/"):
        normalized = "/" + normalized
    if normalized != "/" and normalized.endswith("/"):
        normalized = normalized.rstrip("/")
    return normalized


def _is_excluded_path(normalized_path: str, api_v1_prefix: str = "/api/v1") -> bool:
    """Return True if the normalized path is an auth/credential-issuing endpoint."""
    prefixes = {"/api/v1"}
    clean_prefix = _normalize_path(api_v1_prefix)
    if clean_prefix != "/":
        prefixes.add(clean_prefix)
    for prefix in prefixes:
        for suffix in EXCLUDED_AUTH_SUFFIXES:
            if normalized_path == f"{prefix}{suffix}":
                return True
    return False


def _hmac_sha256(secret: str, domain: str, value: str) -> str:
    """Compute a domain-separated HMAC-SHA256 hex digest."""
    key_bytes = secret.encode("utf-8")
    msg_bytes = f"{domain}\0{value}".encode("utf-8")
    return hmac.new(key_bytes, msg_bytes, hashlib.sha256).hexdigest()


def _contains_sensitive_json(obj: Any, _depth: int = 0) -> bool:
    """Recursively detect bearer or session token fields in a parsed JSON object."""
    if _depth > 12:
        return False
    if isinstance(obj, dict):
        for k, v in obj.items():
            key_lower = str(k).lower()
            if key_lower in SENSITIVE_BODY_KEYS and v:
                return True
            if key_lower == "token_type" and isinstance(v, str) and v.strip().lower() == "bearer":
                return True
            if _contains_sensitive_json(v, _depth + 1):
                return True
    elif isinstance(obj, list):
        for item in obj:
            if _contains_sensitive_json(item, _depth + 1):
                return True
    return False


def _is_sensitive_response(headers: list[tuple[bytes, bytes]], body: bytes) -> bool:
    """Return True if response headers or body contain Set-Cookie or bearer token material."""
    for name, _value in headers:
        if name.lower() in SENSITIVE_RESPONSE_HEADERS:
            return True

    if not body:
        return False

    # Fast check for Vigil device token prefix in response body
    if b"vgt_" in body:
        return True

    # Check structured JSON payloads for credential fields
    try:
        parsed = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError):
        return False

    return _contains_sensitive_json(parsed)


async def _read_bounded_body(
    receive: Receive,
    max_bytes: int,
) -> tuple[bytes | None, Receive]:
    """Buffer request body up to max_bytes and return (body_bytes, replay_receive).

    If the request body exceeds max_bytes, stops buffering immediately and returns
    (None, streaming_receive) so the downstream app still receives the full upload
    without exhausting memory.
    """
    buffered_messages: list[Message] = []
    chunks: list[bytes] = []
    total_bytes = 0
    exceeded = False

    while True:
        message = await receive()
        msg_type = message.get("type")
        if msg_type == "http.disconnect":
            buffered_messages.append(message)
            break
        if msg_type != "http.request":
            buffered_messages.append(message)
            continue

        chunk = message.get("body", b"")
        more_body = bool(message.get("more_body", False))
        total_bytes += len(chunk)

        if total_bytes > max_bytes:
            exceeded = True
            buffered_messages.append(message)
            break

        if chunk:
            chunks.append(chunk)
        buffered_messages.append(message)

        if not more_body:
            break

    if exceeded:
        # Stream already-read messages first, then delegate remaining chunks directly
        # to the original receive callable without buffering them in memory.
        queue = list(buffered_messages)

        async def streaming_receive() -> Message:
            if queue:
                return queue.pop(0)
            return await receive()

        return None, streaming_receive

    body_bytes = b"".join(chunks)
    replayed = False
    disconnect_seen = any(m.get("type") == "http.disconnect" for m in buffered_messages)

    async def replay_receive() -> Message:
        nonlocal replayed
        if not replayed:
            replayed = True
            return {
                "type": "http.request",
                "body": body_bytes,
                "more_body": False,
            }
        if disconnect_seen:
            return {"type": "http.disconnect"}
        return await receive()

    return body_bytes, replay_receive


async def _lookup_device_principal(token_hash_val: str, settings: Settings) -> str | None:
    """Resolve an active (non-revoked) device token hash to a principal identifier."""
    from src.dependencies import _get_sessionmaker
    from src.modules.auth.state import InMemoryAuthStore, SqlAuthStore

    try:
        session_factory = _get_sessionmaker(settings)
        async with session_factory() as session:
            device = await SqlAuthStore(session).get_device_by_token_hash(token_hash_val)
            if device is None or device.revoked_at is not None:
                return None
            return f"user:{device.user_id}"
    except Exception:
        # Only fall back to the in-memory store when the database is unreachable
        # in development/test environments. Never fall back in staging/production
        # or when SQL succeeded and returned None (e.g. revoked token).
        if settings.APP_ENV not in ("test", "development"):
            return None
        device = await InMemoryAuthStore().get_device_by_token_hash(token_hash_val)
        if device is None or device.revoked_at is not None:
            return None
        return f"user:{device.user_id}"


async def _resolve_authenticated_principal(scope: Scope, settings: Settings) -> str | None:
    """Verify Authorization header and return a canonical principal identifier, or None.

    Derives identity strictly from verified authentication credentials; never
    trusts client-supplied identity headers such as X-User-ID.
    """
    from src.modules.auth.service import DEVICE_TOKEN_PREFIX
    from src.modules.auth.state import DEFAULT_USER_ID
    from src.modules.auth.supabase import SupabaseAuthVerifier

    auth_values: list[str] = []
    for key, value in scope.get("headers", []):
        if key.lower() == AUTHORIZATION_HEADER:
            auth_values.append(value.decode("latin1").strip())

    # Fail closed if Authorization header is missing, empty, or duplicated
    if len(auth_values) != 1 or not auth_values[0]:
        return None

    authorization = auth_values[0]

    if settings.AUTH_MODE == "supabase":
        token = authorization.removeprefix("Bearer ").strip()
        if not token:
            return None
        if token.startswith(DEVICE_TOKEN_PREFIX):
            return await _lookup_device_principal(hash_token(token), settings)
        try:
            identity = await SupabaseAuthVerifier(settings).verify(token)
        except (UnauthorizedError, RuntimeError, Exception):
            return None
        if not identity.email or not identity.sub:
            return None
        return f"supabase:{identity.sub}"

    if authorization in ("Bearer dev", "dev") and settings.APP_ENV in ("development", "test"):
        return f"user:{DEFAULT_USER_ID}"

    clean_token = authorization.removeprefix("Bearer ").strip()
    if not clean_token:
        return None

    return await _lookup_device_principal(hash_token(clean_token), settings)


class IdempotencyMiddleware:
    """Pure ASGI middleware managing authentication-scoped idempotency locking and replay."""

    def __init__(
        self,
        app: ASGIApp,
        store: IdempotencyStore | None = None,
        settings: Settings | None = None,
        principal_resolver: PrincipalResolver | None = None,
        max_body_bytes: int = DEFAULT_MAX_BODY_BYTES,
    ) -> None:
        self.app = app
        self.store = store if store is not None else InMemoryIdempotencyStore()
        self._settings = settings
        self._principal_resolver = principal_resolver
        self.max_body_bytes = max_body_bytes

    def _get_settings(self, scope: Scope) -> Settings:
        if self._settings is not None:
            return self._settings
        app = scope.get("app")
        app_settings = getattr(getattr(app, "state", None), "settings", None)
        if isinstance(app_settings, Settings):
            return app_settings
        return get_settings()

    async def _resolve_principal(self, scope: Scope, settings: Settings) -> str | None:
        if self._principal_resolver is not None:
            return await self._principal_resolver(scope)
        return await _resolve_authenticated_principal(scope, settings)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "GET").upper()
        if method not in MUTATING_METHODS:
            await self.app(scope, receive, send)
            return

        # Find Idempotency-Key header in scope
        inbound_key: str | None = None
        has_idempotency_header = False
        for key, value in scope.get("headers", []):
            if key.lower() == IDEMPOTENCY_HEADER:
                has_idempotency_header = True
                inbound_key = value.decode("latin1").strip()
                break

        # If header was not supplied, request proceeds unmanaged
        if not has_idempotency_header:
            await self.app(scope, receive, send)
            return

        settings = self._get_settings(scope)
        normalized_path = _normalize_path(scope.get("path", "/"))

        # Exclude authentication and credential-issuing endpoints from idempotency caching
        if _is_excluded_path(normalized_path, settings.API_V1_PREFIX):
            await self.app(scope, receive, send)
            return

        # Resolve caller authentication before touching the idempotency store.
        # Unauthenticated or invalidly authenticated requests bypass the store so
        # downstream route dependencies return HTTP 401 and cached responses are
        # never exposed across principals.
        principal = await self._resolve_principal(scope, settings)
        if not principal:
            await self.app(scope, receive, send)
            return

        req_id = scope.get("state", {}).get("request_id", "")

        # Validate idempotency key length & content
        if not inbound_key or len(inbound_key) > 256:
            err_resp = JSONResponse(
                status_code=422,
                content={
                    "code": "INVALID_IDEMPOTENCY_KEY",
                    "message": "Idempotency-Key header must be between 1 and 256 characters",
                    "request_id": req_id,
                    "details": None,
                },
            )
            await err_resp(scope, receive, send)
            return

        # Buffer request body up to max_body_bytes to compute payload digest
        body_bytes, downstream_receive = await _read_bounded_body(receive, self.max_body_bytes)
        if body_bytes is None:
            # Payload exceeded max_body_bytes; bypass idempotency caching to protect memory
            await self.app(scope, downstream_receive, send)
            return

        body_hash = hashlib.sha256(body_bytes).hexdigest()
        secret = settings.SECRET_KEY

        principal_hash = _hmac_sha256(secret, PRINCIPAL_DOMAIN_SEPARATOR, principal)
        slot_key = _hmac_sha256(
            secret,
            SLOT_KEY_DOMAIN_SEPARATOR,
            f"{principal_hash}\0{method}\0{normalized_path}\0{inbound_key}",
        )
        composite_key = _hmac_sha256(
            secret,
            COMPOSITE_KEY_DOMAIN_SEPARATOR,
            f"{principal_hash}\0{method}\0{normalized_path}\0{body_hash}\0{inbound_key}",
        )

        # Check existing state in store
        cached = await self.store.get(slot_key)
        if cached == "IN_FLIGHT":
            conflict_resp = JSONResponse(
                status_code=409,
                content={
                    "code": "IDEMPOTENCY_CONFLICT",
                    "message": "A request with this Idempotency-Key is currently in flight",
                    "request_id": req_id,
                    "details": None,
                },
            )
            await conflict_resp(scope, downstream_receive, send)
            return

        if isinstance(cached, CachedResponse):
            body_mismatch = (
                cached.request_body_hash is not None
                and not hmac.compare_digest(cached.request_body_hash, body_hash)
            )
            composite_mismatch = (
                cached.composite_key is not None
                and not hmac.compare_digest(cached.composite_key, composite_key)
            )
            if body_mismatch or composite_mismatch:
                mismatch_resp = JSONResponse(
                    status_code=422,
                    content={
                        "code": "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH",
                        "message": "Idempotency-Key was already used with a different request payload",
                        "request_id": req_id,
                        "details": None,
                    },
                )
                await mismatch_resp(scope, downstream_receive, send)
                return

            # Replay cached response
            replay_headers = [
                (k, v)
                for k, v in cached.headers
                if k.lower() not in {b"content-length", b"idempotent-replayed"}
            ]
            replay_headers.append((b"idempotent-replayed", b"true"))
            replay_headers.append((b"content-length", str(len(cached.body)).encode("ascii")))

            await send({
                "type": "http.response.start",
                "status": cached.status_code,
                "headers": replay_headers,
            })
            await send({
                "type": "http.response.body",
                "body": cached.body,
                "more_body": False,
            })
            return

        # Acquire lock
        acquired = await self.store.set_in_flight(slot_key)
        if not acquired:
            conflict_resp = JSONResponse(
                status_code=409,
                content={
                    "code": "IDEMPOTENCY_CONFLICT",
                    "message": "A request with this Idempotency-Key is currently in flight",
                    "request_id": req_id,
                    "details": None,
                },
            )
            await conflict_resp(scope, downstream_receive, send)
            return

        # Track execution and response
        response_status = 200
        response_headers: list[tuple[bytes, bytes]] = []
        response_body_chunks: list[bytes] = []
        completed_successfully = False

        async def send_recorder(message: Message) -> None:
            nonlocal response_status, response_headers
            if message["type"] == "http.response.start":
                response_status = message["status"]
                response_headers = list(message.get("headers", []))
            elif message["type"] == "http.response.body":
                chunk = message.get("body", b"")
                if chunk:
                    response_body_chunks.append(chunk)
            await send(message)

        try:
            await self.app(scope, downstream_receive, send_recorder)
            if 200 <= response_status < 400:
                full_body = b"".join(response_body_chunks)
                if not _is_sensitive_response(response_headers, full_body):
                    await self.store.set_completed(
                        slot_key,
                        CachedResponse(
                            response_status,
                            response_headers,
                            full_body,
                            request_body_hash=body_hash,
                            composite_key=composite_key,
                        ),
                    )
                    completed_successfully = True
        finally:
            if not completed_successfully:
                await self.store.release(slot_key)
