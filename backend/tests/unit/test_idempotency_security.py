"""Security and isolation tests for authentication-scoped IdempotencyMiddleware."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
import httpx
import pytest
from starlette.middleware import Middleware
from starlette.types import Scope

from src.config.security import hash_token
from src.config.settings import Settings
from src.dependencies import get_auth_service, get_current_device
from src.main import create_app
from src.middlewares.idempotency import IdempotencyMiddleware, InMemoryIdempotencyStore
from src.modules.auth.repository import DeviceDTO, UserDTO
from src.modules.auth.service import AuthService
from src.modules.auth.state import DEFAULT_USER_ID, InMemoryAuthStore
from src.modules.auth.supabase import VerifiedIdentity


def _seed_in_memory_user_token(user_id: UUID, raw_token: str) -> DeviceDTO:
    """Seed a user and device token into InMemoryAuthStore for offline tests."""
    now = datetime.now(timezone.utc)
    InMemoryAuthStore.users[user_id] = UserDTO(
        id=user_id,
        display_name=f"User {user_id}",
        settings={},
        created_at=now,
        updated_at=now,
    )
    token_hash_val = hash_token(raw_token)
    device = DeviceDTO(
        id=uuid4(),
        user_id=user_id,
        name=f"Device {user_id}",
        token_hash=token_hash_val,
        push_token=None,
        last_seen_at=now,
        revoked_at=None,
        created_at=now,
    )
    InMemoryAuthStore.devices[token_hash_val] = device
    InMemoryAuthStore.devices_by_id[device.id] = device
    return device


@pytest.mark.asyncio
async def test_unauthenticated_post_runs_cannot_replay_authenticated_revoke() -> None:
    """Regression proof: unauthenticated POST /api/v1/runs with a cached Idempotency-Key
    from authenticated POST /api/v1/auth/revoke must return HTTP 401 without cached body
    or Idempotent-Replayed: true.
    """
    settings = Settings(APP_ENV="test")
    app = create_app(settings)

    # Use sessionless AuthService so the test runs offline without PostgreSQL.
    in_memory_auth_service = AuthService(session=None, settings=settings)

    async def _override_auth_service() -> AuthService:
        return in_memory_auth_service

    async def _override_current_device(request: Request) -> DeviceDTO:
        auth = request.headers.get("authorization")
        if not auth:
            from src.config.exceptions import UnauthorizedError
            raise UnauthorizedError("Missing bearer token", code="MISSING_TOKEN")
        if auth.strip() in ("Bearer dev", "dev"):
            device, _user = await in_memory_auth_service.get_or_create_default_device()
            return device
        device, _user = await in_memory_auth_service.authenticate_token(auth)
        return device

    app.dependency_overrides[get_auth_service] = _override_auth_service
    app.dependency_overrides[get_current_device] = _override_current_device

    canary_device_id = "00000000-0000-0000-0000-000000000001"
    shared_key = "canary-shared-key-001"

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Authenticated POST populates the idempotency store
        r1 = await client.post(
            "/api/v1/auth/revoke",
            headers={
                "Authorization": "Bearer dev",
                "Idempotency-Key": shared_key,
            },
            json={"device_id": canary_device_id},
        )
        assert r1.status_code == 200
        assert canary_device_id in r1.text

        # 2. Unauthenticated POST to a different route with the same Idempotency-Key
        r2 = await client.post(
            "/api/v1/runs",
            headers={"Idempotency-Key": shared_key},
            json={},
        )
        assert r2.status_code == 401
        assert canary_device_id not in r2.text
        assert r2.headers.get("idempotent-replayed") is None

        # 3. Unauthenticated POST to the exact same route and body also gets 401
        r3 = await client.post(
            "/api/v1/auth/revoke",
            headers={"Idempotency-Key": shared_key},
            json={"device_id": canary_device_id},
        )
        assert r3.status_code == 401
        assert canary_device_id not in r3.text
        assert r3.headers.get("idempotent-replayed") is None

        # 4. Authenticated retry by same user on same route and body replays 200
        r4 = await client.post(
            "/api/v1/auth/revoke",
            headers={
                "Authorization": "Bearer dev",
                "Idempotency-Key": shared_key,
            },
            json={"device_id": canary_device_id},
        )
        assert r4.status_code == 200
        assert r4.headers.get("idempotent-replayed") == "true"
        assert canary_device_id in r4.text


@pytest.mark.asyncio
async def test_cross_user_isolation_prevents_replay_across_principals() -> None:
    """User B sending the same Idempotency-Key as User A executes independently."""
    user_a_id = uuid4()
    user_b_id = uuid4()
    token_a = f"vgt_user_a_{uuid4().hex}"
    token_b = f"vgt_user_b_{uuid4().hex}"
    _seed_in_memory_user_token(user_a_id, token_a)
    _seed_in_memory_user_token(user_b_id, token_b)

    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    calls: list[str] = []

    @app.post("/api/v1/orders")
    async def create_order(request: Request) -> dict[str, Any]:
        auth = request.headers.get("authorization", "")
        owner = "user-a" if token_a in auth else "user-b"
        calls.append(owner)
        return {"owner": owner, "call_index": len(calls)}

    shared_key = "shared-order-key-001"
    payload = {"item": "widget", "qty": 1}

    with patch("src.dependencies._get_sessionmaker", side_effect=OSError("offline test db")):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            ra1 = await client.post(
                "/api/v1/orders",
                headers={"Authorization": f"Bearer {token_a}", "Idempotency-Key": shared_key},
                json=payload,
            )
            assert ra1.status_code == 200
            assert ra1.json() == {"owner": "user-a", "call_index": 1}
            assert ra1.headers.get("idempotent-replayed") is None

            # User B with identical key, path, method, and body must NOT receive User A's response
            rb1 = await client.post(
                "/api/v1/orders",
                headers={"Authorization": f"Bearer {token_b}", "Idempotency-Key": shared_key},
                json=payload,
            )
            assert rb1.status_code == 200
            assert rb1.json() == {"owner": "user-b", "call_index": 2}
            assert rb1.headers.get("idempotent-replayed") is None

            # User A retries and gets User A's replay; User B retries and gets User B's replay
            ra2 = await client.post(
                "/api/v1/orders",
                headers={"Authorization": f"Bearer {token_a}", "Idempotency-Key": shared_key},
                json=payload,
            )
            assert ra2.status_code == 200
            assert ra2.headers.get("idempotent-replayed") == "true"
            assert ra2.json() == {"owner": "user-a", "call_index": 1}

            rb2 = await client.post(
                "/api/v1/orders",
                headers={"Authorization": f"Bearer {token_b}", "Idempotency-Key": shared_key},
                json=payload,
            )
            assert rb2.status_code == 200
            assert rb2.headers.get("idempotent-replayed") == "true"
            assert rb2.json() == {"owner": "user-b", "call_index": 2}

    assert calls == ["user-a", "user-b"]

    # Verify cache keys never contain raw bearer tokens or plaintext principal IDs
    for cache_key in store._entries:
        assert token_a not in cache_key
        assert token_b not in cache_key
        assert str(user_a_id) not in cache_key
        assert str(user_b_id) not in cache_key
        assert shared_key not in cache_key


@pytest.mark.asyncio
async def test_untrusted_x_user_id_header_cannot_forge_principal_scope() -> None:
    """Clients cannot forge principal scope via untrusted headers such as X-User-ID."""
    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    calls = 0

    @app.post("/api/v1/items")
    async def create_item() -> dict[str, int]:
        nonlocal calls
        calls += 1
        return {"calls": calls}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # Authenticated caller populates cache
        r1 = await client.post(
            "/api/v1/items",
            headers={"Authorization": "Bearer dev", "Idempotency-Key": "forge-key"},
            json={"name": "a"},
        )
        assert r1.status_code == 200
        assert r1.json() == {"calls": 1}

        # Unauthenticated caller spoofing X-User-ID with DEFAULT_USER_ID must NOT hit cache
        r2 = await client.post(
            "/api/v1/items",
            headers={"X-User-ID": str(DEFAULT_USER_ID), "Idempotency-Key": "forge-key"},
            json={"name": "a"},
        )
        assert r2.status_code == 200
        assert r2.headers.get("idempotent-replayed") is None
        assert r2.json() == {"calls": 2}


@pytest.mark.asyncio
async def test_method_path_scoping_and_payload_mismatch_returns_422() -> None:
    """Same user reusing an Idempotency-Key on a different method or path gets an isolated
    entry; reusing it on the same method and normalized path with a different body returns 422.
    """
    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    executions: list[str] = []

    @app.post("/api/v1/widgets")
    async def post_widget(request: Request) -> dict[str, Any]:
        body = await request.json()
        executions.append(f"POST:/api/v1/widgets:{body}")
        return {"op": "post_widget", "body": body}

    @app.patch("/api/v1/widgets")
    async def patch_widget(request: Request) -> dict[str, Any]:
        body = await request.json()
        executions.append(f"PATCH:/api/v1/widgets:{body}")
        return {"op": "patch_widget", "body": body}

    @app.post("/api/v1/other")
    async def post_other(request: Request) -> dict[str, Any]:
        body = await request.json()
        executions.append(f"POST:/api/v1/other:{body}")
        return {"op": "post_other", "body": body}

    headers = {"Authorization": "Bearer dev", "Idempotency-Key": "reuse-key-1"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # 1. Initial POST /api/v1/widgets
        r1 = await client.post("/api/v1/widgets", headers=headers, json={"x": 1})
        assert r1.status_code == 200
        assert r1.json() == {"op": "post_widget", "body": {"x": 1}}

        # 2. Same user, same key, same method & normalized path (trailing slash), same body -> replay
        r_norm = await client.post("/api/v1/widgets/", headers=headers, json={"x": 1})
        assert r_norm.status_code == 200
        assert r_norm.headers.get("idempotent-replayed") == "true"
        assert r_norm.json() == {"op": "post_widget", "body": {"x": 1}}

        # 3. Same user, same key, same method & path, DIFFERENT body -> HTTP 422
        r_mismatch = await client.post("/api/v1/widgets", headers=headers, json={"x": 2})
        assert r_mismatch.status_code == 422
        assert r_mismatch.json()["code"] == "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH"
        assert r_mismatch.headers.get("idempotent-replayed") is None

        # 4. Same user, same key, DIFFERENT method (PATCH) -> distinct cache entry
        r_patch = await client.patch("/api/v1/widgets", headers=headers, json={"x": 1})
        assert r_patch.status_code == 200
        assert r_patch.headers.get("idempotent-replayed") is None
        assert r_patch.json() == {"op": "patch_widget", "body": {"x": 1}}

        # 5. Same user, same key, DIFFERENT path -> distinct cache entry
        r_other = await client.post("/api/v1/other", headers=headers, json={"x": 1})
        assert r_other.status_code == 200
        assert r_other.headers.get("idempotent-replayed") is None
        assert r_other.json() == {"op": "post_other", "body": {"x": 1}}

    assert len(executions) == 3


@pytest.mark.asyncio
async def test_excluded_auth_endpoints_never_populate_idempotency_store() -> None:
    """Credential-issuing endpoints must never populate the idempotency store even with Idempotency-Key."""
    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    @app.post("/api/v1/auth/pair")
    async def pair() -> dict[str, str]:
        return {"device_token": "vgt_secret_123"}

    @app.post("/api/v1/auth/login")
    async def login() -> dict[str, str]:
        return {"access_token": "jwt_secret_123", "token_type": "bearer"}

    @app.post("/api/v1/auth/refresh")
    async def refresh() -> dict[str, str]:
        return {"access_token": "jwt_refreshed", "token_type": "bearer"}

    @app.post("/api/v1/auth/signup")
    async def signup() -> dict[str, bool]:
        return {"confirmation_required": True}

    headers = {"Authorization": "Bearer dev", "Idempotency-Key": "auth-key-001"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        for path in (
            "/api/v1/auth/pair",
            "/api/v1/auth/pair/",
            "/api/v1/auth/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/signup",
        ):
            res = await client.post(path, headers=headers, json={})
            assert res.status_code in (200, 307)
            assert res.headers.get("idempotent-replayed") is None

    assert len(store._entries) == 0


@pytest.mark.asyncio
async def test_revoked_device_token_cannot_replay_cached_response() -> None:
    """Once a device token is revoked, it cannot replay responses previously cached under it."""
    user_id = uuid4()
    raw_token = f"vgt_revokable_{uuid4().hex}"
    device = _seed_in_memory_user_token(user_id, raw_token)

    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    @app.post("/api/v1/secret-action")
    async def secret_action(request: Request) -> JSONResponse:
        auth = request.headers.get("authorization", "")
        token = auth.removeprefix("Bearer ").strip()
        active = await InMemoryAuthStore().get_device_by_token_hash(hash_token(token))
        if active is None:
            return JSONResponse({"code": "INVALID_TOKEN"}, status_code=401)
        return JSONResponse({"secret": "top-secret-data"}, status_code=200)

    headers = {"Authorization": f"Bearer {raw_token}", "Idempotency-Key": "revoke-replay-key"}

    with patch("src.dependencies._get_sessionmaker", side_effect=OSError("offline test db")):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            r1 = await client.post("/api/v1/secret-action", headers=headers, json={"a": 1})
            assert r1.status_code == 200
            assert r1.json() == {"secret": "top-secret-data"}

            # Revoke the device
            assert await InMemoryAuthStore().revoke_device(device.id) is True

            # Revoked token must NOT hit the cache; it must fail with 401
            r2 = await client.post("/api/v1/secret-action", headers=headers, json={"a": 1})
            assert r2.status_code == 401
            assert r2.headers.get("idempotent-replayed") is None
            assert "top-secret-data" not in r2.text


@pytest.mark.asyncio
async def test_sensitive_responses_are_never_cached_and_release_lock() -> None:
    """Responses with Set-Cookie or bearer token material must not be cached and must release locks."""
    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    @app.post("/api/v1/session-cookie")
    async def set_cookie_endpoint() -> JSONResponse:
        resp = JSONResponse({"ok": True})
        resp.set_cookie("session", "secret-cookie-value", httponly=True)
        return resp

    @app.post("/api/v1/mint-token")
    async def mint_token_endpoint() -> dict[str, str]:
        return {"access_token": "eyJhbGciOiJIUzI1NiJ9.secret", "token_type": "bearer"}

    @app.post("/api/v1/mint-device")
    async def mint_device_endpoint() -> dict[str, str]:
        return {"token": "vgt_minted_device_token"}

    headers = {"Authorization": "Bearer dev", "Idempotency-Key": "sensitive-key"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/api/v1/session-cookie", "/api/v1/mint-token", "/api/v1/mint-device"):
            r1 = await client.post(path, headers=headers, json={})
            assert r1.status_code == 200
            assert r1.headers.get("idempotent-replayed") is None
            # Second call also executes (not replayed, lock was released)
            r2 = await client.post(path, headers=headers, json={})
            assert r2.status_code == 200
            assert r2.headers.get("idempotent-replayed") is None

    assert len(store._entries) == 0


@pytest.mark.asyncio
async def test_bounded_request_body_buffering_bypasses_cache_for_oversized_uploads() -> None:
    """Payloads larger than max_body_bytes bypass idempotency caching without losing request data."""
    store = InMemoryIdempotencyStore()
    settings = Settings(APP_ENV="test")
    app = FastAPI(
        middleware=[
            Middleware(
                IdempotencyMiddleware,
                store=store,
                settings=settings,
                max_body_bytes=64,
            )
        ]
    )

    received_lengths: list[int] = []

    @app.post("/api/v1/upload")
    async def upload(request: Request) -> dict[str, int]:
        body = await request.body()
        received_lengths.append(len(body))
        return {"received": len(body)}

    large_payload = b"x" * 256
    headers = {"Authorization": "Bearer dev", "Idempotency-Key": "upload-key-1"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        r1 = await client.post("/api/v1/upload", headers=headers, content=large_payload)
        assert r1.status_code == 200
        assert r1.json() == {"received": 256}
        assert r1.headers.get("idempotent-replayed") is None

        # Not cached because payload exceeded max_body_bytes
        assert len(store._entries) == 0

        r2 = await client.post("/api/v1/upload", headers=headers, content=large_payload)
        assert r2.status_code == 200
        assert r2.json() == {"received": 256}
        assert r2.headers.get("idempotent-replayed") is None

    assert received_lengths == [256, 256]


@pytest.mark.asyncio
async def test_supabase_mode_scopes_by_verified_token_subject() -> None:
    """In AUTH_MODE=supabase, idempotency keys are scoped by verified Supabase subject."""
    store = InMemoryIdempotencyStore()
    settings = Settings(
        APP_ENV="test",
        AUTH_MODE="supabase",
        SUPABASE_URL="https://example.supabase.co",
        SUPABASE_ANON_KEY="test-anon-key",
    )
    app = FastAPI(middleware=[Middleware(IdempotencyMiddleware, store=store, settings=settings)])

    calls: list[str] = []

    @app.post("/api/v1/tasks")
    async def create_task(request: Request) -> dict[str, str]:
        token = request.headers.get("authorization", "")
        calls.append(token)
        return {"call": str(len(calls))}

    async def _fake_verify(self: Any, token: str) -> VerifiedIdentity:
        if token == "jwt-sub-1":
            return VerifiedIdentity(sub="sub-1", email="one@example.com", email_verified=True)
        if token == "jwt-sub-2":
            return VerifiedIdentity(sub="sub-2", email="two@example.com", email_verified=True)
        from src.config.exceptions import UnauthorizedError
        raise UnauthorizedError("Invalid token", code="INVALID_TOKEN")

    with patch("src.modules.auth.supabase.SupabaseAuthVerifier.verify", new=_fake_verify):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            r1 = await client.post(
                "/api/v1/tasks",
                headers={"Authorization": "Bearer jwt-sub-1", "Idempotency-Key": "sup-key"},
                json={"title": "a"},
            )
            assert r1.status_code == 200
            assert r1.json() == {"call": "1"}

            # Different Supabase user does not get sub-1's cached response
            r2 = await client.post(
                "/api/v1/tasks",
                headers={"Authorization": "Bearer jwt-sub-2", "Idempotency-Key": "sup-key"},
                json={"title": "a"},
            )
            assert r2.status_code == 200
            assert r2.headers.get("idempotent-replayed") is None
            assert r2.json() == {"call": "2"}

            # Same Supabase user gets replay
            r3 = await client.post(
                "/api/v1/tasks",
                headers={"Authorization": "Bearer jwt-sub-1", "Idempotency-Key": "sup-key"},
                json={"title": "a"},
            )
            assert r3.status_code == 200
            assert r3.headers.get("idempotent-replayed") == "true"
            assert r3.json() == {"call": "1"}
