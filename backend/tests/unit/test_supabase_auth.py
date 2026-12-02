"""Unit tests for Supabase Auth mode (AUTH_MODE=supabase).

Each test targets the new code paths, so every one fails on the unfixed
code (missing modules, settings, or behaviour) and passes once the
Supabase track lands.
"""
from __future__ import annotations

import uuid

import httpx
import pytest

from src.config.exceptions import RateLimitError, UnauthorizedError
from src.config.settings import Settings
from src.modules.auth.rate_limit import PairingRateLimiter
from src.modules.auth.supabase import SupabaseAuthVerifier, VerifiedIdentity


def _supabase_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "APP_ENV": "test",
        "AUTH_MODE": "supabase",
        "SUPABASE_URL": "https://example.supabase.co",
        "SUPABASE_ANON_KEY": "test-anon-key",
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


def _mock_client(handler) -> httpx.AsyncClient:  # noqa: ANN001
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def _open_session_factory():
    """Return (engine, session_factory), or skip when Postgres is offline."""
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    settings = Settings(APP_ENV="test")
    engine = create_async_engine(settings.DATABASE_URL)
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception:
        await engine.dispose()
        pytest.skip("Postgres is not available for the Supabase persistence tests")
    return engine, async_sessionmaker(engine, expire_on_commit=False)


# --- Verifier ---------------------------------------------------------------

@pytest.mark.asyncio
async def test_verify_returns_identity_on_valid_token() -> None:
    """A 200 from /auth/v1/user yields the sub, email, and verified flag."""
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["apikey"] = request.headers.get("apikey", "")
        seen["authorization"] = request.headers.get("authorization", "")
        return httpx.Response(
            200,
            json={
                "id": "sup-sub-1",
                "email": "ada@example.com",
                "email_confirmed_at": "2024-01-01T00:00:00Z",
            },
        )

    verifier = SupabaseAuthVerifier(_supabase_settings(), client=_mock_client(handler))
    identity = await verifier.verify("valid-token")

    assert identity.sub == "sup-sub-1"
    assert identity.email == "ada@example.com"
    assert identity.email_verified is True
    assert seen["url"] == "https://example.supabase.co/auth/v1/user"
    assert seen["apikey"] == "test-anon-key"
    assert seen["authorization"] == "Bearer valid-token"


@pytest.mark.asyncio
async def test_invalid_token_raises_unauthorized_and_returns_no_user() -> None:
    """A non-200 response raises UnauthorizedError with code INVALID_TOKEN."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"msg": "invalid token"})

    verifier = SupabaseAuthVerifier(_supabase_settings(), client=_mock_client(handler))
    with pytest.raises(UnauthorizedError) as exc_info:
        await verifier.verify("bad-token")
    assert exc_info.value.code == "INVALID_TOKEN"


@pytest.mark.asyncio
async def test_network_failure_raises_unauthorized_not_unhandled() -> None:
    """A transport failure fails closed as UnauthorizedError, never raw."""

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("supabase unreachable")

    verifier = SupabaseAuthVerifier(_supabase_settings(), client=_mock_client(handler))
    with pytest.raises(UnauthorizedError) as exc_info:
        await verifier.verify("any-token")
    assert exc_info.value.code == "INVALID_TOKEN"


def test_construction_with_empty_url_raises_runtime_error() -> None:
    """Fail-closed rule: supabase mode without a URL refuses to construct."""
    settings = _supabase_settings(SUPABASE_URL="")
    with pytest.raises(RuntimeError):
        SupabaseAuthVerifier(settings)


def test_construction_with_empty_anon_key_raises_runtime_error() -> None:
    """Fail-closed rule: supabase mode without an anon key refuses to construct."""
    settings = _supabase_settings(SUPABASE_ANON_KEY="")
    with pytest.raises(RuntimeError):
        SupabaseAuthVerifier(settings)


# --- Database mapping ---------------------------------------------------------

@pytest.mark.asyncio
async def test_valid_token_maps_to_user_and_device_and_reuses_user() -> None:
    """The same email twice returns the SAME user id, not a second row."""
    from sqlalchemy import delete, func, select

    from src.modules.auth.service import AuthService
    from src.schemas.identity import DeviceModel, UserModel

    engine, factory = await _open_session_factory()
    try:
        tag = uuid.uuid4().hex[:8]
        email = f"supabase-probe-{tag}@example.com"
        sub = f"probe-sub-{tag}"

        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={"id": sub, "email": email, "email_confirmed_at": "2024-01-01T00:00:00Z"},
            )

        settings = _supabase_settings()
        verifier = SupabaseAuthVerifier(settings, client=_mock_client(handler))
        identity = await verifier.verify("valid-token")

        async with factory() as session:
            service = AuthService(session=session, settings=settings)
            device_first, user_first = await service.resolve_supabase_user(identity)
            await session.commit()

        async with factory() as session:
            service = AuthService(session=session, settings=settings)
            device_second, user_second = await service.resolve_supabase_user(identity)
            assert user_second.id == user_first.id
            row_count = await session.scalar(
                select(func.count()).select_from(UserModel).where(UserModel.email == email)
            )
            assert row_count == 1
            user_row = (
                await session.execute(select(UserModel).where(UserModel.email == email))
            ).scalars().first()
            assert user_row is not None
            assert user_row.display_name == email.split("@")[0]
            assert user_row.first_name is None
            assert user_row.last_name is None
            await session.commit()

        assert device_first.name == f"supabase:{sub}"
        assert device_second.name == f"supabase:{sub}"

        async with factory() as session:
            await session.execute(
                delete(DeviceModel).where(DeviceModel.user_id == user_first.id)
            )
            await session.execute(delete(UserModel).where(UserModel.id == user_first.id))
            await session.commit()
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_get_current_device_supabase_branch_resolves_device(monkeypatch) -> None:
    """In supabase mode get_current_device verifies, resolves, and returns."""
    from sqlalchemy import delete

    from src.modules.auth.dependencies import get_current_device
    from src.modules.auth.service import AuthService
    from src.schemas.identity import DeviceModel, UserModel

    engine, factory = await _open_session_factory()
    try:
        tag = uuid.uuid4().hex[:8]
        email = f"supabase-dep-{tag}@example.com"
        sub = f"dep-sub-{tag}"

        class _FakeVerifier:
            def __init__(self, settings: Settings) -> None:  # noqa: ANN001
                pass

            async def verify(self, token: str) -> VerifiedIdentity:
                assert token == "sup-token"
                return VerifiedIdentity(sub=sub, email=email, email_verified=True)

        monkeypatch.setattr(
            "src.modules.auth.dependencies.SupabaseAuthVerifier", _FakeVerifier
        )
        settings = _supabase_settings()

        async with factory() as session:
            device = await get_current_device(
                authorization="Bearer sup-token", settings=settings, session=session
            )
            user_id = device.user_id
            assert device.name == f"supabase:{sub}"
            await session.commit()

        async with factory() as session:
            service = AuthService(session=session, settings=settings)
            user = await service.get_user_by_id(user_id)
            assert user is not None
            await session.execute(delete(DeviceModel).where(DeviceModel.user_id == user_id))
            await session.execute(delete(UserModel).where(UserModel.id == user_id))
            await session.commit()
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_identity_without_email_is_refused() -> None:
    """A Supabase identity with no email is refused, never merged into a shared user.

    Two users without an email would both resolve to the single local default
    user, so their curated documents would overwrite each other.
    """
    from src.config.exceptions import UnauthorizedError
    from src.modules.auth.service import AuthService

    settings = _supabase_settings()
    service = AuthService(session=None, settings=settings)
    with pytest.raises(UnauthorizedError):
        await service.resolve_supabase_user(
            VerifiedIdentity(sub="phone-xyz", email=None, email_verified=False)
        )


@pytest.mark.asyncio
async def test_two_email_identities_never_share_a_user() -> None:
    """Two different Supabase emails must land on two different local users.

    Without a database session there is no way to key a user by email, so the
    resolver refuses rather than handing every identity the one default user.
    """
    from src.config.exceptions import UnauthorizedError
    from src.modules.auth.service import AuthService

    settings = _supabase_settings()
    service = AuthService(session=None, settings=settings)

    with pytest.raises(UnauthorizedError):
        await service.resolve_supabase_user(
            VerifiedIdentity(sub="sub-a", email="a@example.test", email_verified=True)
        )


@pytest.mark.asyncio
async def test_two_email_identities_get_separate_rows_on_a_real_session() -> None:
    """With a session, distinct emails resolve to distinct users and rows."""
    from sqlalchemy import delete, select

    from src.modules.auth.service import AuthService
    from src.schemas.identity import UserModel

    engine, factory = await _open_session_factory()
    emails = ["ctx-two-a@example.test", "ctx-two-b@example.test"]
    try:
        async with factory() as session:
            await session.execute(delete(UserModel).where(UserModel.email.in_(emails)))
            await session.commit()
            service = AuthService(session=session, settings=_supabase_settings())
            _, first = await service.resolve_supabase_user(
                VerifiedIdentity(sub="sub-a", email=emails[0], email_verified=True)
            )
            _, second = await service.resolve_supabase_user(
                VerifiedIdentity(sub="sub-b", email=emails[1], email_verified=True)
            )
            await session.commit()
            assert first.id != second.id

        async with factory() as session:
            rows = (
                await session.execute(
                    select(UserModel.email).where(UserModel.email.in_(emails))
                )
            ).scalars().all()
            assert sorted(rows) == sorted(emails)

        async with factory() as session:
            await session.execute(delete(UserModel).where(UserModel.email.in_(emails)))
            await session.commit()
    finally:
        await engine.dispose()


def test_request_dependency_injects_a_real_session() -> None:
    """The route dependency must ask for a session, not default one to None.

    Without this, every authenticated request reaches AuthService with
    session=None and the Supabase path silently uses the in-memory store.
    """
    import inspect

    from src.modules.auth.dependencies import get_current_device, get_current_user

    for func in (get_current_device, get_current_user):
        param = inspect.signature(func).parameters["session"]
        assert param.default is not None, f"{func.__name__} defaults session to None"
        assert hasattr(param.default, "dependency"), (
            f"{func.__name__} does not declare Depends(get_db_session)"
        )


# --- Device mode unchanged -----------------------------------------------------

@pytest.mark.asyncio
async def test_device_mode_default_and_bearer_dev_still_works() -> None:
    """AUTH_MODE left at device keeps today's behaviour, including Bearer dev."""
    from src.modules.auth.dependencies import get_current_device

    settings = Settings(APP_ENV="test")
    assert settings.AUTH_MODE == "device"
    device = await get_current_device(
        authorization="Bearer dev", settings=settings, session=None
    )
    assert device is not None
    assert device.revoked_at is None


# --- Rate limiter ---------------------------------------------------------------

def test_pairing_rate_limiter_allows_five_then_blocks_sixth() -> None:
    """The limiter allows the first five attempts and raises on the 6th."""
    limiter = PairingRateLimiter()
    for _ in range(5):
        limiter.check("1.2.3.4")
    with pytest.raises(RateLimitError):
        limiter.check("1.2.3.4")
    limiter.check("5.6.7.8")


# --- Pairing code entropy ---------------------------------------------------------

@pytest.mark.asyncio
async def test_startup_pairing_code_carries_8_bytes_of_entropy() -> None:
    """The code body is 16 hex chars (8 bytes), not the old 6-char body."""
    from src.modules.auth.service import AuthService

    service = AuthService(session=None, settings=Settings(APP_ENV="test"))
    code = await service.generate_startup_pairing_code()
    assert code.startswith("VIG-")
    assert len(code) == 20
    int(code.removeprefix("VIG-"), 16)


# --- A device token must work in either auth mode ------------------------------

@pytest.mark.asyncio
async def test_device_token_is_not_sent_to_supabase(monkeypatch: pytest.MonkeyPatch) -> None:
    """A vgt_ token takes the device path, even when AUTH_MODE is supabase.

    The mobile client pairs for a device token. Sending that token to Supabase
    would answer 401 and lock the app out of every route.
    """
    from src.modules.auth import dependencies as deps
    from src.modules.auth.supabase import SupabaseAuthVerifier

    calls = {"n": 0}

    async def must_not_be_called(self, token: str):  # noqa: ANN001, ARG001
        calls["n"] += 1
        raise AssertionError("a device token must not reach the Supabase verifier")

    monkeypatch.setattr(SupabaseAuthVerifier, "verify", must_not_be_called)

    with pytest.raises(UnauthorizedError):
        await deps.get_current_device(
            authorization="Bearer vgt_unknown",
            settings=_supabase_settings(),
            session=None,
        )
    assert calls["n"] == 0


@pytest.mark.asyncio
async def test_supabase_jwt_still_reaches_the_verifier(monkeypatch: pytest.MonkeyPatch) -> None:
    """A token without the device prefix is verified against Supabase."""
    from src.modules.auth import dependencies as deps
    from src.modules.auth.supabase import SupabaseAuthVerifier

    calls = {"n": 0}

    async def counted(self, token: str):  # noqa: ANN001, ARG001
        calls["n"] += 1
        raise UnauthorizedError("Invalid or expired Supabase token", code="INVALID_TOKEN")

    monkeypatch.setattr(SupabaseAuthVerifier, "verify", counted)

    with pytest.raises(UnauthorizedError):
        await deps.get_current_device(
            authorization="Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
            settings=_supabase_settings(),
            session=None,
        )
    assert calls["n"] == 1


# --- A pairing code must survive a container boundary ---------------------------

@pytest.mark.asyncio
async def test_pairing_code_crosses_a_session_boundary() -> None:
    """A code stored on one session is consumed on another.

    Two sessions stand in for two API containers. A module-level map passes
    every single-process test and fails this one, which is exactly how the
    defect reached the deployment.
    """
    import secrets
    from datetime import datetime, timedelta, timezone

    from src.modules.auth.repository import PairingCodeDTO
    from src.modules.auth.service import AuthService
    from src.modules.auth.state import DEFAULT_USER_ID

    engine, factory = await _open_session_factory()
    code = f"VIG-{secrets.token_hex(8).upper()}"
    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    try:
        async with factory() as first:
            await AuthService(session=first, settings=Settings(APP_ENV="test")).store_pairing_code(
                PairingCodeDTO(code=code, expires_at=expires, user_id=DEFAULT_USER_ID)
            )
            await first.commit()

        async with factory() as second:
            service = AuthService(session=second, settings=Settings(APP_ENV="test"))
            got = await service.validate_and_consume_pairing_code(code)
            assert got is not None, "a code minted in another session was not visible"
            assert got.code == code
            await second.commit()

        async with factory() as third:
            service = AuthService(session=third, settings=Settings(APP_ENV="test"))
            assert await service.validate_and_consume_pairing_code(code) is None
    finally:
        await engine.dispose()


# --- Email and password sign-in ---------------------------------------------------

def _token_body() -> dict:
    return {
        "access_token": "access-abc",
        "refresh_token": "refresh-xyz",
        "expires_in": 3600,
        "token_type": "bearer",
        "user": {"id": "user-1", "email": "ada@example.test"},
    }


@pytest.mark.asyncio
async def test_sign_in_returns_a_session() -> None:
    """A 200 from the token endpoint becomes SessionTokens."""
    from src.modules.auth.supabase import SupabaseAuthClient

    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["apikey"] = request.headers.get("apikey", "")
        return httpx.Response(200, json=_token_body())

    client = SupabaseAuthClient(_supabase_settings(), client=_mock_client(handler))
    tokens = await client.sign_in("ada@example.test", "secret")
    assert tokens.access_token == "access-abc"
    assert tokens.refresh_token == "refresh-xyz"
    assert tokens.expires_in == 3600
    assert tokens.email == "ada@example.test"
    assert "grant_type=password" in seen["url"]
    assert seen["apikey"] == "test-anon-key"


@pytest.mark.asyncio
async def test_sign_in_rejects_bad_credentials() -> None:
    """A 400 from the token endpoint raises UnauthorizedError, never a token."""
    from src.modules.auth.supabase import SupabaseAuthClient

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": "invalid_grant"})

    client = SupabaseAuthClient(_supabase_settings(), client=_mock_client(handler))
    with pytest.raises(UnauthorizedError) as caught:
        await client.sign_in("ada@example.test", "wrong")
    assert caught.value.code == "INVALID_CREDENTIALS"


@pytest.mark.asyncio
async def test_refresh_rejects_an_expired_token() -> None:
    """A non-200 on refresh raises, so the client knows to sign in again."""
    from src.modules.auth.supabase import SupabaseAuthClient

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "invalid_token"})

    client = SupabaseAuthClient(_supabase_settings(), client=_mock_client(handler))
    with pytest.raises(UnauthorizedError):
        await client.refresh("stale-refresh-token")


@pytest.mark.asyncio
async def test_refresh_returns_a_new_session() -> None:
    """A 200 on refresh returns fresh tokens."""
    from src.modules.auth.supabase import SupabaseAuthClient

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_token_body())

    client = SupabaseAuthClient(_supabase_settings(), client=_mock_client(handler))
    tokens = await client.refresh("good-refresh-token")
    assert tokens.access_token == "access-abc"


@pytest.mark.asyncio
async def test_sign_up_without_a_session_means_confirm_by_email() -> None:
    """Supabase answers 200 with no session when confirmation is required."""
    from src.modules.auth.supabase import SupabaseAuthClient

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"id": "user-1", "email": "ada@example.test"})

    client = SupabaseAuthClient(_supabase_settings(), client=_mock_client(handler))
    assert await client.sign_up("ada@example.test", "secret") is None


def test_sign_in_client_refuses_to_build_without_config() -> None:
    """No Supabase URL or key means no sign-in, loudly."""
    from src.modules.auth.supabase import SupabaseAuthClient

    with pytest.raises(RuntimeError):
        SupabaseAuthClient(_supabase_settings(SUPABASE_URL=""))
    with pytest.raises(RuntimeError):
        SupabaseAuthClient(_supabase_settings(SUPABASE_ANON_KEY=""))
