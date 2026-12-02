"""The worker push must be cheap, bounded, and harmless when unavailable.

A chat turn cannot wait for the wake schedule. A fifteen-minute cadence with no
push would leave a reply unseen for up to fifteen minutes.
"""
from __future__ import annotations

import asyncio
import sys

import pytest

from src.integrations import worker_wake


@pytest.mark.asyncio
async def test_poke_is_skipped_outside_modal(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MODAL_TASK_ID", raising=False)
    monkeypatch.delenv("MODAL_ENVIRONMENT", raising=False)
    assert await worker_wake.wake_worker_now() is False


@pytest.mark.asyncio
async def test_poke_can_be_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MODAL_TASK_ID", "ta-test")
    monkeypatch.setenv("WORKER_PUSH_DISABLED", "true")
    assert await worker_wake.wake_worker_now() is False


@pytest.mark.asyncio
async def test_poke_spawns_once_and_respects_the_cooldown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[int] = []

    class FakeFunction:
        @staticmethod
        def from_name(app_name: str, name: str) -> "FakeFunction":
            assert name == "wake_worker"
            return FakeFunction()

        def spawn(self) -> None:
            calls.append(1)

    fake_modal = type(sys)("modal")
    fake_modal.Function = FakeFunction  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-test")
    monkeypatch.delenv("WORKER_PUSH_DISABLED", raising=False)

    # Reset module state so the test is independent of earlier pokes.
    monkeypatch.setattr(worker_wake, "_last_poke", 0.0)

    assert await worker_wake.wake_worker_now() is True
    assert await worker_wake.wake_worker_now() is False  # inside the cooldown
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_a_failed_poke_does_not_raise(monkeypatch: pytest.MonkeyPatch) -> None:
    class Exploding:
        @staticmethod
        def from_name(app_name: str, name: str) -> object:
            raise RuntimeError("no such app")

    fake_modal = type(sys)("modal")
    fake_modal.Function = Exploding  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-test")
    monkeypatch.setattr(worker_wake, "_last_poke", 0.0)

    # The request that enqueued the job must still succeed.
    assert await worker_wake.wake_worker_now() is False


@pytest.mark.asyncio
async def test_concurrent_pokes_send_one_spawn(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[int] = []

    class FakeFunction:
        @staticmethod
        def from_name(app_name: str, name: str) -> "FakeFunction":
            return FakeFunction()

        def spawn(self) -> None:
            calls.append(1)

    fake_modal = type(sys)("modal")
    fake_modal.Function = FakeFunction  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-test")
    monkeypatch.setattr(worker_wake, "_last_poke", 0.0)

    results = await asyncio.gather(*(worker_wake.wake_worker_now() for _ in range(5)))
    assert sum(1 for r in results if r) == 1
    assert len(calls) == 1
