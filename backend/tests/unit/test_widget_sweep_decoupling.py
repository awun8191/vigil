"""Scheduled tasks must not depend on the widget sweep.

Scheduled detection shared a flag with widget refresh. Turning widgets off would
then have stopped scheduled tasks from ever firing, so the two are now separate
and this test holds that line.
"""
from __future__ import annotations

import sys

import pytest

from src.config.settings import Settings


def test_widget_refresh_is_off_by_default() -> None:
    assert Settings(APP_ENV="test").WIDGET_REFRESH_ENABLED is False


def test_connector_poll_defaults_to_fifteen_minutes() -> None:
    # Fifteen minutes keeps a Gmail connection current without polling every
    # two minutes from a worker that mostly finds nothing.
    assert Settings(APP_ENV="test").CONNECTOR_POLL_INTERVAL_SECONDS == 900


def test_widget_refresh_can_be_turned_on() -> None:
    assert Settings(APP_ENV="test", WIDGET_REFRESH_ENABLED=True).WIDGET_REFRESH_ENABLED


def test_task_sweep_does_not_sit_behind_the_widget_flag() -> None:
    """The due-task sweep must run whether or not widgets are enabled."""
    import src.worker as worker_module

    source = open(worker_module.__file__).read()
    # The first occurrence only resets a timer. The work block is the one that
    # calls the sweeps, so anchor on that.
    start = source.find("# 2b. Enqueue one refresh job")
    assert start != -1, "the sweep block marker is gone"
    block = source[start:start + 2600]

    task_call = block.find("sweep_due_vigil_tasks")
    widget_guard = block.find("if settings.WIDGET_REFRESH_ENABLED:")
    assert task_call != -1, "the due-task sweep is missing from the worker loop"
    assert widget_guard != -1, "the widget sweep is not behind its own flag"
    # The task sweep must be reached before the widget-only branch.
    assert task_call < widget_guard


@pytest.mark.asyncio
async def test_worker_imports_with_widgets_disabled() -> None:
    import src.worker  # noqa: F401  (import is the assertion)

    assert src.worker.WIDGET_SWEEP_INTERVAL_SECONDS > 0
