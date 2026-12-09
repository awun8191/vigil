"""Concurrency-safe ingress primitives: advisory lock, monotonic cursor, atomic claim."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.schemas.triage import TriagedEventModel


def _monotonic_cursor_max(current: str | None, candidate: str) -> str:
    """Return the higher cursor value, comparing numerically when both are integer IDs (e.g. Gmail historyId)."""
    if current is None or not current.strip():
        return candidate
    cur = current.strip()
    cand = candidate.strip()
    if cur.isdigit() and cand.isdigit():
        return cand if int(cand) >= int(cur) else cur
    return cand if cand >= cur else cur


async def acquire_user_source_lock(
    session: AsyncSession,
    *,
    user_id: UUID,
    source: str,
) -> bool:
    """Acquire a non-blocking transaction-scoped PostgreSQL advisory lock for ``user_id:source``.

    Returns ``False`` when another worker already holds the lock so concurrent
    webhook bursts exit cleanly and let Pub/Sub retry without blocking.
    """
    lock_key = f"{user_id}:{source.strip().lower()}"
    dialect = getattr(getattr(session, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "postgresql")
    if dialect_name != "postgresql":
        # In-memory SQLite tests have single-writer transactions; treat lock as acquired.
        return True
    result = await session.execute(
        text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": lock_key},
    )
    return bool(result.scalar())


async def advance_cursor_monotonic(
    session: AsyncSession,
    *,
    current_cursor: str | None,
    new_cursor: str,
) -> str:
    """Compute monotonic cursor value so out-of-order late pushes never regress the bookmark."""
    return _monotonic_cursor_max(current_cursor, new_cursor)


async def claim_triaged_event(
    session: AsyncSession,
    *,
    user_id: UUID,
    source: str,
    external_id: str,
) -> UUID | None:
    """Atomically claim ``(user_id, source, external_id)`` BEFORE any model invocation.

    Returns the newly inserted ``triaged_events.id`` if this caller won the race,
    or ``None`` if the event was already claimed.
    """
    event_id = uuid4()
    stmt = (
        pg_insert(TriagedEventModel)
        .values(
            id=event_id,
            user_id=user_id,
            source=source.strip().lower(),
            external_id=external_id.strip(),
            received_at=datetime.now(timezone.utc),
        )
        .on_conflict_do_nothing(
            constraint="uq_triaged_events_user_source_external"
        )
        .returning(TriagedEventModel.id)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def record_triaged_verdict(
    session: AsyncSession,
    *,
    event_id: UUID,
    verdict: str,
    relevance_score: float,
) -> None:
    """Persist the thin decision-model verdict onto a previously claimed row."""
    row: Any = await session.get(TriagedEventModel, event_id)
    if row is None:
        return
    row.verdict = verdict
    row.relevance_score = round(max(0.0, min(1.0, float(relevance_score))), 4)
    row.processed_at = datetime.now(timezone.utc)
    await session.flush()
