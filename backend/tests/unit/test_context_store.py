"""Unit tests for the ContextStore seam (file and SQL backends)."""
from __future__ import annotations

from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest

from src.config.settings import Settings
from src.modules.memory.curated import CuratedContextService
from src.modules.memory.dependencies import build_context_store
from src.modules.memory.file_context import FileContextStore
from src.modules.memory.sql_context import SqlContextStore, backfill_from_files
from src.modules.memory.store import MemoryStore


def _file_settings(tmp_path: Path) -> Settings:
    """Settings pointed at an isolated VIGIL_HOME."""
    return Settings(APP_ENV="test", VIGIL_HOME=str(tmp_path))


async def _assert_doc_lifecycle(store: Any) -> None:
    """Same assertion set for every ContextStore backend."""
    assert await store.load("user") is None
    await store.save("soul", "hello soul")
    assert await store.load("soul") == "hello soul"
    await store.save("soul", "updated soul")
    assert await store.load("soul") == "updated soul"
    await store.save("user", "- item one")
    assert await store.load("user") == "- item one"
    assert await store.default_char_limit("soul") == 8000
    assert await store.default_char_limit("user") == 1500
    assert await store.default_char_limit("memory") == 2200
    await store.delete("soul")
    assert await store.load("soul") is None
    await store.delete("soul")


async def test_file_context_store_doc_lifecycle(tmp_path: Path) -> None:
    """FileContextStore saves, loads, overwrites, deletes, and reports limits."""
    store = FileContextStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    await _assert_doc_lifecycle(store)


async def test_file_context_store_personality_path(tmp_path: Path) -> None:
    """Personality and general docs map to per-name files under memories."""
    store = FileContextStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    await store.save("personality", "sharp peer", name="candid")
    assert await store.load("personality", name="candid") == "sharp peer"
    assert await store.load("personality", name="other") is None
    assert (tmp_path / "memories" / "candid.md").exists()


async def test_file_context_store_missing_file_returns_none(tmp_path: Path) -> None:
    """A missing file reads as None, it never raises."""
    store = FileContextStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    assert await store.load("memory") is None


def _make_fake_session() -> Any:
    """Session double that records commits without a database."""

    class _FakeScalars:
        def first(self) -> None:
            return None

    class _FakeResult:
        def scalars(self) -> _FakeScalars:
            return _FakeScalars()

        def first(self) -> None:
            return None

    class _FakeSession:
        def __init__(self) -> None:
            self.committed = False
            self.added: list[Any] = []

        async def execute(self, *args: Any, **kwargs: Any) -> _FakeResult:
            return _FakeResult()

        def add(self, row: Any) -> None:
            self.added.append(row)

        async def flush(self) -> None:
            return None

        async def rollback(self) -> None:
            return None

        async def commit(self) -> None:
            self.committed = True

    return _FakeSession()


async def test_sql_store_does_not_commit() -> None:
    """SqlContextStore.save flushes but never commits the caller transaction."""
    session = _make_fake_session()
    store = SqlContextStore(session, uuid4(), settings=Settings(APP_ENV="test"))
    await store.save("soul", "hello")
    await store.save("user", "Name: Nas")
    await store.delete("memory")
    assert session.committed is False
    assert len(session.added) == 2


async def test_backfill_does_not_commit(tmp_path: Path) -> None:
    """backfill_from_files writes rows without committing."""
    source = MemoryStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    source.save_soul("# Vigil Backfill\nBackfill soul.")
    source.set_entries("user", ["Name: Nas"])
    source.set_entries("memory", ["Note one."])
    session = _make_fake_session()
    store = SqlContextStore(session, uuid4(), settings=Settings(APP_ENV="test"))
    counts = await backfill_from_files(store, source)
    assert counts == {"soul": 1, "user": 1, "memory": 1}
    assert session.committed is False


def test_build_context_store_requires_session_and_user() -> None:
    """SQL backend without a session or user_id raises instead of falling back."""
    settings = Settings(APP_ENV="test", CONTEXT_STORE="sql")
    with pytest.raises(ValueError):
        build_context_store(settings)
    with pytest.raises(ValueError):
        build_context_store(settings, session=object())  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        build_context_store(settings, user_id=uuid4())


def test_build_context_store_file_default(tmp_path: Path) -> None:
    """Default settings build a FileContextStore."""
    settings = _file_settings(tmp_path)
    assert settings.CONTEXT_STORE == "file"
    assert isinstance(build_context_store(settings), FileContextStore)


def _db_url() -> str:
    return Settings(DEBUG=True).DATABASE_URL


@pytest.fixture
async def sql_pair():
    """Yield (SqlContextStore, user_id, session) on a real Postgres, else skip."""
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    engine = create_async_engine(_db_url())
    try:
        async with engine.connect():
            pass
    except Exception:
        await engine.dispose()
        pytest.skip("Postgres unavailable for SQL context store tests")
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    user_id = uuid4()
    async with factory() as session:
        await session.execute(
            text("insert into users (id, display_name) values (:id, 'Context Test')"),
            {"id": str(user_id)},
        )
        await session.flush()
        store = SqlContextStore(session, user_id, settings=Settings(APP_ENV="test"))
        yield store, user_id, session
        await session.execute(
            text("delete from context_documents where user_id = :id"),
            {"id": str(user_id)},
        )
        await session.execute(
            text("delete from users where id = :id"), {"id": str(user_id)}
        )
        await session.commit()
    await engine.dispose()


async def test_sql_context_store_doc_lifecycle(sql_pair: Any) -> None:
    """SqlContextStore passes the same lifecycle assertions as the file backend."""
    store, _, _ = sql_pair
    await _assert_doc_lifecycle(store)


async def test_sql_store_isolates_users(sql_pair: Any) -> None:
    """Two doc_types coexist for one user, and users cannot see each other."""
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    store, user_id, session = sql_pair
    await store.save("soul", "soul content")
    await store.save("user", "user content")
    assert await store.load("soul") == "soul content"
    assert await store.load("user") == "user content"

    other_id = uuid4()
    engine = create_async_engine(_db_url())
    try:
        factory = async_sessionmaker(bind=engine, expire_on_commit=False)
        async with factory() as other_session:
            from sqlalchemy import text

            await other_session.execute(
                text("insert into users (id, display_name) values (:id, 'Other')"),
                {"id": str(other_id)},
            )
            await other_session.flush()
            other = SqlContextStore(other_session, other_id, settings=Settings(APP_ENV="test"))
            assert await other.load("soul") is None
            await other.save("soul", "other soul")
            assert await other.load("soul") == "other soul"
            assert await store.load("soul") == "soul content"
            await other_session.execute(
                text("delete from context_documents where user_id = :id"),
                {"id": str(other_id)},
            )
            await other_session.execute(
                text("delete from users where id = :id"), {"id": str(other_id)}
            )
            await other_session.commit()
    finally:
        await engine.dispose()


async def test_apply_batch_parity_across_backends(tmp_path: Path, sql_pair: Any) -> None:
    """apply_batch gives the same result through the file and SQL backends."""
    sql_store, _, _ = sql_pair
    file_store = FileContextStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    file_svc = CuratedContextService(file_store, settings=_file_settings(tmp_path))
    sql_svc = CuratedContextService(sql_store, settings=Settings(APP_ENV="test"))
    for svc in (file_svc, sql_svc):
        await svc.set_entries("user", ["Name: Nas", "Likes terse replies."])

    ops = [
        {"action": "add", "content": "Works in Lagos."},
        {"action": "patch", "old_text": "terse", "content": "concise"},
        {"action": "remove", "old_text": "Lagos"},
        {"action": "read"},
    ]
    file_res = await file_svc.apply_batch("user", ops)
    sql_res = await sql_svc.apply_batch("user", ops)
    assert file_res == sql_res
    assert file_res["success"] is True
    assert file_res["entries"] == ["Name: Nas", "Likes concise replies."]
    assert await file_svc.get_entries("user") == await sql_svc.get_entries("user")


async def test_backfill_from_files_round_trip(tmp_path: Path, sql_pair: Any) -> None:
    """Backfill copies SOUL/USER/MEMORY bytes into SQL and skips missing files."""
    sql_store, _, _ = sql_pair
    source = MemoryStore(home_dir=tmp_path, settings=_file_settings(tmp_path))
    source.save_soul("# Vigil Backfill\nA sharp systems co-pilot.")
    source.set_entries("user", ["Name: Nas", "Prefers concise answers."])

    counts = await backfill_from_files(sql_store, source)
    assert counts == {"soul": 1, "user": 1, "memory": 0}
    assert await sql_store.load("soul") == source.load_soul_raw()
    assert await sql_store.load("user") == source.get_raw("user")
    assert await sql_store.load("memory") is None

    counts_again = await backfill_from_files(sql_store, source)
    assert counts_again == {"soul": 0, "user": 0, "memory": 0}
    assert await sql_store.load("soul") == source.load_soul_raw()
