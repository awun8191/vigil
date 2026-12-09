"""Resumable server-sent-event stream over recorded and in-memory run steps.

Active runs publish steps directly onto an in-process :class:`RunEventBus` so
connected SSE clients receive stage transitions, visual UI tool updates, and
``message_delta`` tokens immediately without polling Postgres every 200 ms.
Clients connecting or reconnecting with ``Last-Event-ID`` read any missed rows
once from the step store before switching to the live queue, and fall back to
cursor polling only when no local publisher is active for that ``run_id``.
"""
from __future__ import annotations

import asyncio
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
import json
from typing import Any, AsyncIterator
from uuid import UUID

from src.modules.runs.repository import RunStepDTO, RunsRepository


POLL_INTERVAL_SECONDS = 0.2
"""Fallback pause between cursor reads when a run executes in another process."""

KEEPALIVE_INTERVAL_SECONDS = 15.0
"""A comment is written when no step arrived for this long."""

KEEPALIVE_COMMENT = ": keepalive\n\n"
"""SSE comment that keeps an idle connection open. Clients ignore it."""

TERMINAL_RUN_STATUSES = frozenset(
    {"completed", "failed", "awaiting_approval", "awaiting_background_job"}
)
"""The stream closes after the run reaches one of these statuses.

``awaiting_approval`` and ``awaiting_background_job`` park the run until
another actor writes a row, so holding the connection open only burns compute.
The client reconnects after the run resumes. ``paused_by_user`` also closes.
"""

SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}
"""Headers that stop a proxy from buffering or caching the stream."""

#: Event types a client always renders as content.
STREAMED_EVENT_TYPES: frozenset[str] = frozenset(
    {
        "run_completed",      # final text, rendered output, attachments
        "run_result",         # explicit result frame, when the loop emits one
        "approval_required",  # a question or outbound action awaiting user consent
        "run_failed",         # an error the user must see
        "run_paused",         # the run stopped and the stream may end
        "thought",            # single progress marker, replaces step detail
        "message_delta",      # incremental assistant text, batched by the loop
    }
)

#: Visual / UI-facing tools whose ``tool_call`` and compact ``tool_result``
#: frames render live UI cards (LiveBrowserCard, inline deliverables, A2UI
#: panels, and live working checklists) without requiring a manual refresh.
#: Internal play-by-play tools (memory_search, read, bash, etc.) stay excluded.
STREAMED_UI_TOOL_NAMES: frozenset[str] = frozenset(
    {
        "browser_navigate",
        "browser_snapshot",
        "browser_click",
        "browser_type",
        "browser_scroll",
        "browser_press_key",
        "browser_cua_task",
        "deliver_file",
        "generate_document",
        "create_widget",
        "update_widget",
        "delete_widget",
        "update_plan",
    }
)

_BROWSER_TOOL_NAMES: frozenset[str] = frozenset(
    {
        "browser_navigate",
        "browser_snapshot",
        "browser_click",
        "browser_type",
        "browser_scroll",
        "browser_press_key",
        "browser_cua_task",
    }
)

_BULKY_BROWSER_CONTENT_KEYS: frozenset[str] = frozenset(
    {"elements", "text", "page_text", "markdown", "html", "raw_html", "dom"}
)

REASONING_STAGE = "reasoning"
"""Payload stage the stream skips. Old rows keep it; new rows never set it."""


class _StatusNotice:
    """Sentinel pushed onto subscriber queues when a local run changes status."""

    __slots__ = ("status",)

    def __init__(self, status: str) -> None:
        self.status = status


class RunEventBus:
    """In-memory per-run fan-out bus eliminating 0.2 s Postgres polling on active turns."""

    def __init__(self) -> None:
        self._subscribers: dict[UUID, set[asyncio.Queue[RunStepDTO | _StatusNotice]]] = {}
        self._active_runs: set[UUID] = set()

    def mark_active(self, run_id: UUID) -> None:
        """Record that this process is actively executing ``run_id``."""
        self._active_runs.add(run_id)

    def mark_inactive(self, run_id: UUID, terminal_status: str | None = None) -> None:
        """Clear local active marker and wake subscribers so terminal streams close immediately."""
        self._active_runs.discard(run_id)
        if terminal_status is not None:
            self.publish_status(run_id, terminal_status)

    def is_locally_active(self, run_id: UUID) -> bool:
        """Return True while ``run_id`` is executing inside this process."""
        return run_id in self._active_runs

    def publish_step(self, step: RunStepDTO) -> None:
        """Push a committed step to all live SSE subscribers of ``step.run_id``."""
        queues = self._subscribers.get(step.run_id)
        if not queues:
            return
        for queue in tuple(queues):
            queue.put_nowait(step)

    def publish_status(self, run_id: UUID, status: str) -> None:
        """Notify live subscribers of a run status transition (e.g. pause or completion)."""
        queues = self._subscribers.get(run_id)
        if not queues:
            return
        notice = _StatusNotice(status)
        for queue in tuple(queues):
            queue.put_nowait(notice)

    @contextmanager
    def subscribe(
        self, run_id: UUID
    ) -> Iterator[asyncio.Queue[RunStepDTO | _StatusNotice]]:
        """Register an in-memory queue for ``run_id`` and clean it up on exit."""
        queue: asyncio.Queue[RunStepDTO | _StatusNotice] = asyncio.Queue()
        bucket = self._subscribers.setdefault(run_id, set())
        bucket.add(queue)
        try:
            yield queue
        finally:
            remaining = self._subscribers.get(run_id)
            if remaining is not None:
                remaining.discard(queue)
                if not remaining:
                    self._subscribers.pop(run_id, None)


RUN_EVENT_BUS = RunEventBus()


def parse_last_event_id(raw_value: str | None, fallback: int = 0) -> int:
    """
    Read the resume cursor from a `Last-Event-ID` header value.

    A missing header, a non-numeric value, and a negative value all fall back
    to the query parameter cursor.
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


def should_stream(
    event_type: str, payload: Mapping[str, Any] | None = None
) -> bool:
    """Return True when a recorded step belongs on the live SSE stream.

    Core content events always stream (except retired ``stage="reasoning"``
    thought rows). ``tool_call`` and ``tool_result`` stream strictly when
    ``payload["tool_name"]`` is in :data:`STREAMED_UI_TOOL_NAMES` so visual UI
    cards (LiveBrowserCard, deliverables, panels, live plans) update live
    without flooding mobile clients with internal tool chatter.
    """
    if event_type in ("tool_call", "tool_result"):
        if not isinstance(payload, Mapping):
            return False
        tool_name = payload.get("tool_name")
        return isinstance(tool_name, str) and tool_name in STREAMED_UI_TOOL_NAMES

    if event_type not in STREAMED_EVENT_TYPES:
        return False
    if (
        event_type == "thought"
        and isinstance(payload, Mapping)
        and payload.get("stage") == REASONING_STAGE
    ):
        return False
    return True


def compact_sse_payload(
    event_type: str, payload: Mapping[str, Any] | None
) -> dict[str, Any]:
    """Return a wire-safe copy of ``payload`` with bulky browser DOM dumps stripped.

    The full ``tool_result`` stays persisted in Postgres for audit/replay, while
    the live SSE frame keeps the compact metadata ``LiveBrowserCard`` renders
    (``url``, ``title``, ``driver``, ``element_count``, ``live_view_url``,
    ``interactive_live_view_url``, ``path``, ``artifact_id``, ``error``).
    """
    if not isinstance(payload, Mapping):
        return {}
    out = dict(payload)
    if event_type != "tool_result":
        return out
    tool_name = out.get("tool_name")
    if not isinstance(tool_name, str) or tool_name not in _BROWSER_TOOL_NAMES:
        return out

    raw_result = out.get("result")
    if not isinstance(raw_result, Mapping):
        return out
    result_copy = dict(raw_result)
    raw_content = result_copy.get("content")
    if isinstance(raw_content, Mapping):
        content_copy = {
            k: v for k, v in raw_content.items() if k not in _BULKY_BROWSER_CONTENT_KEYS
        }
        elements = raw_content.get("elements")
        if isinstance(elements, list) and "element_count" not in content_copy:
            content_copy["element_count"] = len(elements)
        result_copy["content"] = content_copy
    out["result"] = result_copy
    return out


def _is_terminal_or_parked(status: str | None) -> bool:
    return bool(
        status is not None
        and (status in TERMINAL_RUN_STATUSES or status == "paused_by_user")
    )


def format_sse_event(step: RunStepDTO) -> str:
    """Encode one run step as an SSE frame with compact visual payload."""
    data = json.dumps(
        {
            "run_id": str(step.run_id),
            "step_number": step.step_number,
            "event_type": step.event_type,
            "payload": compact_sse_payload(step.event_type, step.payload),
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
    bus: RunEventBus | None = None,
) -> AsyncIterator[str]:
    """
    Yield every run step after ``last_event_id``, then close immediately on pause or completion.

    Subscribes to the in-memory :class:`RunEventBus` *before* taking the initial
    cursor snapshot from ``store`` so no step written during subscription setup
    can slip through. While ``bus.is_locally_active(run_id)`` is True, frames
    arrive directly from memory with zero recurring Postgres queries.
    """
    event_bus = bus if bus is not None else RUN_EVENT_BUS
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

    with event_bus.subscribe(run_id) as queue:
        try:
            need_store_poll = True
            while True:
                written = 0
                if need_store_poll:
                    steps = await store.get_steps_since(run_id, cursor)
                    for step in steps:
                        if step.step_number <= cursor:
                            continue
                        cursor = step.step_number
                        if not should_stream(step.event_type, step.payload):
                            continue
                        written += 1
                        yield format_sse_event(step)
                        last_write_at = loop.time()

                    run = await store.get_run_by_id(run_id)
                    await _release_read_tx()
                    if written == 0 and run is not None and _is_terminal_or_parked(run.status):
                        return

                # Drain any queued in-memory items immediately without touching Postgres.
                saw_terminal_notice = False
                while not queue.empty():
                    item = queue.get_nowait()
                    if isinstance(item, _StatusNotice):
                        if _is_terminal_or_parked(item.status):
                            saw_terminal_notice = True
                        continue
                    if item.step_number <= cursor:
                        continue
                    cursor = item.step_number
                    if not should_stream(item.event_type, item.payload):
                        continue
                    written += 1
                    yield format_sse_event(item)
                    last_write_at = loop.time()

                if saw_terminal_notice:
                    # One final store check ensures no out-of-band step was missed before closing.
                    tail_steps = await store.get_steps_since(run_id, cursor)
                    await _release_read_tx()
                    for step in tail_steps:
                        if step.step_number <= cursor:
                            continue
                        cursor = step.step_number
                        if should_stream(step.event_type, step.payload):
                            yield format_sse_event(step)
                    return

                now = loop.time()
                if max_duration_seconds is not None and (now - started_at) >= max_duration_seconds:
                    return
                if (now - last_write_at) >= keepalive_interval:
                    yield KEEPALIVE_COMMENT
                    last_write_at = now

                locally_active = event_bus.is_locally_active(run_id)
                wait_timeout = keepalive_interval if locally_active else poll_interval
                if max_duration_seconds is not None:
                    remaining = max(0.001, max_duration_seconds - (loop.time() - started_at))
                    wait_timeout = min(wait_timeout, remaining)

                try:
                    item = await asyncio.wait_for(queue.get(), timeout=wait_timeout)
                    queue_items: list[RunStepDTO | _StatusNotice] = [item]
                    while not queue.empty():
                        queue_items.append(queue.get_nowait())
                    saw_terminal = False
                    for queued in queue_items:
                        if isinstance(queued, _StatusNotice):
                            if _is_terminal_or_parked(queued.status):
                                saw_terminal = True
                            continue
                        if queued.step_number <= cursor:
                            continue
                        cursor = queued.step_number
                        if should_stream(queued.event_type, queued.payload):
                            yield format_sse_event(queued)
                            last_write_at = loop.time()
                    if saw_terminal:
                        tail_steps = await store.get_steps_since(run_id, cursor)
                        await _release_read_tx()
                        for step in tail_steps:
                            if step.step_number <= cursor:
                                continue
                            cursor = step.step_number
                            if should_stream(step.event_type, step.payload):
                                yield format_sse_event(step)
                        return
                    need_store_poll = False
                except asyncio.TimeoutError:
                    # Only poll Postgres when no local publisher owns this run.
                    need_store_poll = not event_bus.is_locally_active(run_id)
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
    """Stream ``subagent.completed`` frames for a chat session (bounded by ``max_duration_seconds``)."""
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
