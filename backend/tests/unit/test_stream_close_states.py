"""Unit tests for the SSE stream close on parked and terminal runs.

The generator ends when the run reaches ``awaiting_approval``,
``awaiting_background_job``, ``completed`` or ``failed``. A running run
keeps the stream open. Each parked or terminal state gets one test.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest

from src.modules.runs.repository import RunStepDTO
from src.modules.runs.stream import RunEventBus, stream_run_events


class _QuietStore:
    """A step store with no new rows and a fixed run status."""

    def __init__(self, status: str) -> None:
        self.status = status

    async def get_steps_since(self, run_id, step_number: int):  # type: ignore[no-untyped-def]
        return []

    async def get_run_by_id(self, run_id):  # type: ignore[no-untyped-def]
        return SimpleNamespace(status=self.status)


async def _drain(status: str) -> list[str]:
    """Read the whole stream of a run that writes no new steps."""
    return [
        frame
        async for frame in stream_run_events(
            _QuietStore(status),  # type: ignore[arg-type]
            uuid4(),
            poll_interval=0.01,
        )
    ]


@pytest.mark.asyncio
async def test_stream_ends_on_awaiting_approval() -> None:
    """A run parked for approval closes the stream with no new row."""
    assert await _drain("awaiting_approval") == []


@pytest.mark.asyncio
async def test_stream_ends_on_awaiting_background_job() -> None:
    """A run parked for a background job closes the stream with no new row."""
    assert await _drain("awaiting_background_job") == []


@pytest.mark.asyncio
async def test_stream_ends_on_completed() -> None:
    """A completed run closes the stream with no new row."""
    assert await _drain("completed") == []


@pytest.mark.asyncio
async def test_stream_ends_on_failed() -> None:
    """A failed run closes the stream with no new row."""
    assert await _drain("failed") == []


@pytest.mark.asyncio
async def test_stream_stays_open_while_running() -> None:
    """A running run with no new steps writes a keepalive, not a close."""
    frames = [
        frame
        async for frame in stream_run_events(
            _QuietStore("running"),  # type: ignore[arg-type]
            uuid4(),
            poll_interval=0.01,
            keepalive_interval=0.01,
            max_duration_seconds=0.05,
        )
    ]
    assert frames and all(frame == ": keepalive\n\n" for frame in frames)


@pytest.mark.asyncio
async def test_in_memory_event_bus_delivers_live_steps_with_zero_polling_queries() -> None:
    """While locally active on RunEventBus, steps stream from memory without 0.2s DB polls."""
    run_id = uuid4()
    bus = RunEventBus()
    bus.mark_active(run_id)

    class _CountingStore:
        def __init__(self) -> None:
            self.step_queries = 0
            self.status = "running"

        async def get_steps_since(self, _rid, _cursor: int):  # type: ignore[no-untyped-def]
            self.step_queries += 1
            return []

        async def get_run_by_id(self, _rid):  # type: ignore[no-untyped-def]
            return SimpleNamespace(status=self.status)

    store = _CountingStore()

    async def _publisher() -> None:
        await asyncio.sleep(0.01)
        bus.publish_step(
            RunStepDTO(
                id=uuid4(),
                run_id=run_id,
                step_number=1,
                event_type="tool_call",
                payload={"tool_name": "browser_navigate", "arguments": {"url": "https://x.ai"}},
                created_at=datetime.now(timezone.utc),
            )
        )
        bus.publish_step(
            RunStepDTO(
                id=uuid4(),
                run_id=run_id,
                step_number=2,
                event_type="message_delta",
                payload={"delta": "Opened x.ai."},
                created_at=datetime.now(timezone.utc),
            )
        )
        store.status = "completed"
        bus.mark_inactive(run_id, terminal_status="completed")

    pub_task = asyncio.create_task(_publisher())
    frames = [
        frame
        async for frame in stream_run_events(
            store,  # type: ignore[arg-type]
            run_id,
            poll_interval=5.0,
            keepalive_interval=10.0,
            bus=bus,
        )
    ]
    await pub_task

    assert len(frames) == 2
    assert "browser_navigate" in frames[0]
    assert "Opened x.ai." in frames[1]
    # Only the initial connect catch-up + final tail check touched the store (zero recurring polls).
    assert store.step_queries == 2
