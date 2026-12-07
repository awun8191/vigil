"""Unit tests for the SSE stream close on parked and terminal runs.

The generator ends when the run reaches ``awaiting_approval``,
``awaiting_background_job``, ``completed`` or ``failed``. A running run
keeps the stream open. Each parked or terminal state gets one test.
"""
from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest

from src.modules.runs.stream import stream_run_events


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
