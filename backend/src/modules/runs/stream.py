"""Resumable server-sent-event stream over the recorded run steps.

The stream is a cursor read. It asks the run step store for rows where
`step_number` is greater than the caller cursor, writes them, then polls again
after a short pause. A client that reconnects sends `Last-Event-ID` and receives
every later step exactly once. The stream holds no state between reads, so a
dropped connection loses nothing and a reconnected phone catches up.
"""
from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping
from typing import Any, AsyncIterator
from uuid import UUID

from src.modules.runs.repository import RunStepDTO, RunsRepository


POLL_INTERVAL_SECONDS = 0.2
"""Pause between two cursor reads of the step store."""

KEEPALIVE_INTERVAL_SECONDS = 15.0
"""A comment is written when no step arrived for this long."""

KEEPALIVE_COMMENT = ": keepalive\n\n"
"""SSE comment that keeps an idle connection open. Clients ignore it."""

TERMINAL_RUN_STATUSES = frozenset(
    {"completed", "failed", "awaiting_approval", "awaiting_background_job"}
)
"""The stream closes after the run reaches one of these statuses.

``awaiting_approval`` and ``awaiting_background_job`` park the run until
another actor writes a row, so holding the connection open only burns a
worker. The client polls the run row and reconnects after it resumes.
``paused_by_user`` is handled separately below.
"""

SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}
"""Headers that stop a proxy from buffering or caching the stream."""


def parse_last_event_id(raw_value: str | None, fallback: int = 0) -> int:
    """
    Read the resume cursor from a `Last-Event-ID` header value.

    A missing header, a non-numeric value, and a negative value all fall back
    to the query parameter cursor.

    Args:
        raw_value: Raw header value, or None when the header is absent.
        fallback: Cursor to use when the header is unusable.

    Returns:
        A non-negative step number.
    """
    if raw_value is None:
        return max(0, fallback)
    text = raw_value.strip()
    if not text:
        return max(0, fallback)
    try:
        value = int(text)
    except ValueError:
        return max(0, fallback)
    if value < 0:
        return max(0, fallback)
    return value


#: Event types a client renders as content. Everything else is internal
#: play-by-play: individual tool calls and their results. Deltas stream
#: incrementally so the phone renders reply text while the model is still
#: generating; recording keeps every step for history. The loop batches
#: deltas (48 chars / 0.08s), so a turn sends a bounded burst, not one
#: commit per fragment. ``thought`` rows whose payload carries
#: ``stage="reasoning"`` are never streamed: the loop stopped writing them
#: and old rows stay readable through the steps endpoint instead.
STREAMED_EVENT_TYPES: frozenset[str] = frozenset(
    {
        "run_completed",      # final text, rendered output, attachments
        "run_result",         # explicit result frame, when the loop emits one
        "approval_required",  # a question the agent needs answered
        "run_failed",         # an error the user must see
        "run_paused",         # the run stopped and the stream may end
        "thought",            # single progress marker, replaces step detail
        "message_delta",      # incremental assistant text, batched by the loop
    }
)

REASONING_STAGE = "reasoning"
"""Payload stage the stream skips. Old rows keep it; new rows never set it."""


def should_stream(
    event_type: str, payload: Mapping[str, Any] | None = None
) -> bool:
    """Return True when a recorded step belongs on the live stream.

    A ``thought`` row that still carries the retired ``reasoning`` stage is
    history, not live content, so it never streams even though the ``thought``
    type itself stays in the allowlist.
    """
    if event_type not in STREAMED_EVENT_TYPES:
        return False
    if (
        event_type == "thought"
        and isinstance(payload, Mapping)
        and payload.get("stage") == REASONING_STAGE
    ):
        return False
    return True


def format_sse_event(step: RunStepDTO) -> str:
    """
    Encode one run step as an SSE frame.

    The SSE id is the step number, so the client cursor is the same value that
    the next read compares against.

    Args:
        step: The run step to write.

    Returns:
        One SSE frame, terminated by a blank line.
    """
    data = json.dumps(
        {
            "run_id": str(step.run_id),
            "step_number": step.step_number,
            "event_type": step.event_type,
            "payload": step.payload,
            "created_at": step.created_at.isoformat(),
        }
    )
    return f"id: {step.step_number}\nevent: {step.event_type}\ndata: {data}\n\n"


async def stream_run_events(
    store: RunsRepository,
    run_id: UUID,
    last_event_id: int = 0,
    poll_interval: float = POLL_INTERVAL_SECONDS,
    keepalive_interval: float = KEEPALIVE_INTERVAL_SECONDS,
    max_duration_seconds: float | None = None,
) -> AsyncIterator[str]:
    """
    Yield every run step after the cursor, then close when the run ends.

    The cursor moves only after a frame is written, so a step is never skipped
    and never sent twice. A read that returns no row writes a keepalive comment
    when the keepalive interval has elapsed.

    Args:
        store: Run step reader, normally the runs repository.
        run_id: UUID of the run to follow.
        last_event_id: Highest step number the client already has.
        poll_interval: Pause between cursor reads, in seconds.
        keepalive_interval: Idle time before a keepalive comment, in seconds.
        max_duration_seconds: Optional limit on the stream lifetime.

    Yields:
        SSE frames as text.
    """
    cursor = max(0, last_event_id)
    loop = asyncio.get_running_loop()
    started_at = loop.time()
    last_write_at = started_at

    async def _release_read_tx() -> None:
        session = getattr(store, "session", None) or getattr(
            getattr(store, "journal", None), "session", None
        )
        in_tx = getattr(session, "in_transaction", None)
        rollback = getattr(session, "rollback", None)
        if callable(rollback) and (not callable(in_tx) or in_tx()):
            try:
                await asyncio.shield(rollback())
            except BaseException:
                pass

    try:
        while True:
            steps = await store.get_steps_since(run_id, cursor)
            written = 0
            for step in steps:
                if step.step_number <= cursor:
                    continue
                # Advance the cursor for every step, streamed or not, so a
                # dropped frame never replays on reconnect.
                cursor = step.step_number
                if not should_stream(step.event_type, step.payload):
                    continue
                written += 1
                yield format_sse_event(step)
                last_write_at = loop.time()

            # A finished run closes the stream only after a read that returned no
            # new row, so a last step written just before the status change is
            # still delivered.
            run = await store.get_run_by_id(run_id)
            await _release_read_tx()
            if (
                written == 0
                and run is not None
                and (run.status in TERMINAL_RUN_STATUSES or run.status == "paused_by_user")
            ):
                return

            now = loop.time()
            if max_duration_seconds is not None:
                if (now - started_at) >= max_duration_seconds:
                    return
            if (now - last_write_at) >= keepalive_interval:
                yield KEEPALIVE_COMMENT
                last_write_at = now

            await asyncio.sleep(poll_interval)
    except asyncio.CancelledError:
        await _release_read_tx()
        return


def format_subagent_sse_event(
    subagent: Any,
    *,
    event_name: str,
    documents: list[dict[str, Any]] | None = None,
) -> str:
    """Encode a subagent lifecycle update (e.g. ``subagent.completed``) as an SSE frame without full_output."""
    payload = {
        "event": event_name,
        "id": str(subagent.id),
        "run_id": str(subagent.run_id),
        "parent_run_id": str(subagent.parent_run_id),
        "session_id": str(subagent.session_id) if subagent.session_id else None,
        "role": subagent.role,
        "reasoning_effort": subagent.reasoning_effort,
        "status": subagent.status,
        "compressed_summary": subagent.compressed_summary,
        "error": subagent.error,
        "step_count": int(getattr(subagent, "step_count", 0) or 0),
        "token_usage": dict(getattr(subagent, "token_usage", {}) or {}),
        "cost_usd": round(int(getattr(subagent, "cost_micros", 0) or 0) / 1_000_000, 6),
        "documents": list(documents or ()),
        "viewed_at": subagent.viewed_at.isoformat() if subagent.viewed_at else None,
        "injected_at": subagent.injected_at.isoformat() if subagent.injected_at else None,
        "created_at": subagent.created_at.isoformat() if subagent.created_at else None,
        "completed_at": subagent.completed_at.isoformat() if subagent.completed_at else None,
    }
    frame_id = f"{subagent.run_id}:{subagent.status}"
    return f"id: {frame_id}\nevent: {event_name}\ndata: {json.dumps(payload)}\n\n"


async def stream_session_subagent_events(
    store: Any,
    session_id: UUID,
    *,
    last_event_id: str | None = None,
    poll_interval: float = 0.5,
    keepalive_interval: float = KEEPALIVE_INTERVAL_SECONDS,
    max_duration_seconds: float | None = None,
) -> AsyncIterator[str]:
    """Stream ``subagent.updated`` and ``subagent.completed`` frames for a chat session."""
    loop = asyncio.get_running_loop()
    started_at = loop.time()
    last_write_at = started_at
    seen_statuses: dict[UUID, str] = {}

    if last_event_id and ":" in last_event_id:
        raw_id, raw_status = last_event_id.split(":", 1)
        try:
            seen_statuses[UUID(raw_id)] = raw_status
        except ValueError:
            pass

    async def _release_read_tx() -> None:
        session = getattr(store, "session", None) or getattr(
            getattr(store, "journal", None), "session", None
        )
        in_tx = getattr(session, "in_transaction", None)
        rollback = getattr(session, "rollback", None)
        if callable(rollback) and (not callable(in_tx) or in_tx()):
            try:
                await asyncio.shield(rollback())
            except BaseException:
                pass

    terminal_statuses = {"completed", "failed", "cancelled"}
    get_docs_fn = getattr(store, "get_subagent_documents", None)
    try:
        while True:
            try:
                rows = await store.list_session_subagent_records(session_id, limit=25)
            except TypeError:
                rows = await store.list_session_subagent_records(session_id)
            emitted_pairs: list[tuple[Any, str, list[dict[str, Any]]]] = []
            for row in rows:
                prev = seen_statuses.get(row.run_id)
                if prev == row.status:
                    continue
                seen_statuses[row.run_id] = row.status
                event_name = (
                    "subagent.completed"
                    if row.status in terminal_statuses
                    else "subagent.updated"
                )
                docs = (
                    await get_docs_fn(row.run_id)
                    if callable(get_docs_fn) and row.status in terminal_statuses
                    else []
                )
                emitted_pairs.append((row, event_name, docs))
            await _release_read_tx()
            for row, event_name, docs in emitted_pairs:
                # Only a finished subagent is a result the user renders.
                # "subagent.updated" is progress detail and is not streamed.
                if event_name != "subagent.completed":
                    continue
                yield format_subagent_sse_event(row, event_name=event_name, documents=docs)
                last_write_at = loop.time()

            now = loop.time()
            if max_duration_seconds is not None and (now - started_at) >= max_duration_seconds:
                return
            if (now - last_write_at) >= keepalive_interval:
                yield KEEPALIVE_COMMENT
                last_write_at = now

            await asyncio.sleep(poll_interval)
    except asyncio.CancelledError:
        await _release_read_tx()
        return
