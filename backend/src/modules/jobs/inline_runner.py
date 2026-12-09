"""Inline control-plane job runner for ``RUN_DISPATCH_MODE=inline`` deployments.

When Vigil runs on Cloud Run without a separate always-on polling worker
container, background jobs such as ``execute_vigil_task`` (Tasks "Run now"),
``index_memory``, and ``background_task`` would otherwise sit ``pending`` in
Postgres until an external cron wakes up. This module atomically claims the
newly enqueued job row by ID and drives it with the exact same ``worker.py``
``process_job`` pipeline and heartbeat logic.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from src.config.logging import get_logger
from src.config.settings import Settings

_INLINE_JOB_TASKS: set[asyncio.Task[Any]] = set()
_INLINE_WORKER_ID = "inline-control-plane"


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def should_dispatch_inline(
    settings: Settings | None,
    *,
    run_at: datetime | None = None,
) -> bool:
    """Return True when a newly enqueued job should run immediately inline."""
    if settings is None:
        return False
    if getattr(settings, "RUN_DISPATCH_MODE", "worker") != "inline":
        return False
    if run_at is not None:
        now = datetime.now(timezone.utc)
        if _as_utc(run_at) > now + timedelta(seconds=5):
            return False
    return True


def spawn_inline_job(
    job_id: UUID,
    settings: Settings,
    *,
    worker_id: str = _INLINE_WORKER_ID,
) -> asyncio.Task[Any] | None:
    """Claim and drive one queued job asynchronously inside the control plane.

    Uses ``JobsService.claim_job_by_id`` so even if a scheduled worker wakes at
    the exact same instant, only one executor can claim the job row.
    """
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return None

    logger = get_logger("vigil.jobs.inline")

    async def _drive() -> None:
        from src.dependencies import (
            _get_sessionmaker,
            get_llm_client,
            get_sandbox_runner,
        )
        from src.modules.jobs.service import JobsService
        from src.worker import JobContext, process_job

        factory = _get_sessionmaker(settings)
        async with factory() as bg_session:
            jobs_service = JobsService(session=bg_session, settings=settings)
            claimed = await jobs_service.claim_job_by_id(job_id, worker_id=worker_id)
            if claimed is None:
                return

            try:
                context = JobContext(
                    settings=settings,
                    session=bg_session,
                    llm=get_llm_client(settings),
                    sandbox=get_sandbox_runner(settings),
                    mcp_host=None,
                )

                async def heartbeat() -> None:
                    async with factory() as hb_session:
                        await JobsService(
                            session=hb_session, settings=settings
                        ).heartbeat(claimed.id, worker_id=worker_id)

                await process_job(
                    claimed,
                    jobs_service,
                    context,
                    heartbeat=heartbeat,
                    logger=logger,
                )
            except Exception as exc:  # noqa: BLE001
                logger.exception(
                    "Inline job execution failed",
                    job_id=str(job_id),
                    job_type=claimed.type,
                )
                try:
                    await bg_session.rollback()
                    await jobs_service.mark_failed(
                        claimed.id, error=f"Inline runner error: {exc}"
                    )
                    await bg_session.commit()
                except Exception:  # noqa: BLE001
                    pass

    task = asyncio.create_task(_drive())
    _INLINE_JOB_TASKS.add(task)
    task.add_done_callback(_INLINE_JOB_TASKS.discard)
    return task


__all__ = [
    "should_dispatch_inline",
    "spawn_inline_job",
]
