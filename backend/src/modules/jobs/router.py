"""Jobs router factory providing queue inspection, monitoring, cancellation, and dispatch."""
from datetime import datetime, timezone
from uuid import UUID
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select

from src.config.exceptions import NotFoundError
from src.config.router import resolve_router
from src.config.settings import Settings
from src.dependencies import get_current_device, get_jobs_service
from src.modules.auth.repository import DeviceDTO
from src.modules.jobs.data import EnqueueJobRequest, JobResponse, QueueStatsResponse
from src.modules.jobs.repository import JobCreateDTO, JobsRepository
from src.modules.jobs.service import JobsService
from src.schemas.runtime import RunModel
from src.schemas.system import JobModel


async def _list_active_inline_runs(
    service: JobsRepository,
    settings: Settings,
) -> list[JobResponse]:
    """Return synthetic JobResponse rows for active inline runs not backed by a jobs row."""
    if getattr(settings, "RUN_DISPATCH_MODE", "worker") != "inline":
        return []
    if not isinstance(service, JobsService) or not service._is_db_session_active():
        return []

    try:
        active_job_rows = (
            await service.session.execute(
                select(JobModel.payload).where(JobModel.status.in_(("pending", "locked")))
            )
        ).scalars().all()
        tracked_run_ids: set[str] = set()
        for payload in active_job_rows:
            if isinstance(payload, dict) and payload.get("run_id"):
                tracked_run_ids.add(str(payload["run_id"]))

        run_rows = (
            await service.session.execute(
                select(RunModel)
                .where(RunModel.status.in_(("running", "queued")))
                .order_by(RunModel.started_at.desc())
                .limit(50)
            )
        ).scalars().all()
    except Exception:  # noqa: BLE001
        return []

    now = datetime.now(timezone.utc)
    synthetic: list[JobResponse] = []
    for run in run_rows:
        if str(run.id) in tracked_run_ids:
            continue
        is_running = run.status == "running"
        started = run.started_at or now
        is_subagent = run.parent_run_id is not None
        label = (
            (run.current_stage or "").strip()
            or ("Subagent run" if is_subagent else "Active chat run")
        )
        synthetic.append(
            JobResponse(
                id=run.id,
                type="subagent_run" if is_subagent else "execute_run",
                payload={
                    "run_id": str(run.id),
                    "parent_run_id": str(run.parent_run_id) if run.parent_run_id else None,
                    "origin": run.origin,
                    "label": label,
                    "inline": True,
                },
                run_at=started,
                attempts=1 if is_running else 0,
                max_attempts=1,
                status="locked" if is_running else "pending",
                locked_by="inline-control-plane" if is_running else None,
                locked_at=started if is_running else None,
                last_error=None,
                created_at=started,
                updated_at=started,
                priority=90,
                heartbeat_at=now if is_running else None,
                ttl_seconds=None,
                expires_at=None,
            )
        )
    return synthetic


def build_jobs_router(settings: Settings, target: Any | None = None) -> APIRouter:
    """
    Build and configure jobs APIRouter instance.
    Endpoints:
      - GET /api/v1/jobs
      - GET /api/v1/jobs/items
      - GET /api/v1/jobs/{id}
      - POST /api/v1/jobs/enqueue
      - POST /api/v1/jobs/{id}/cancel
    """
    router = resolve_router(target, prefix="/jobs", tags=["Jobs"])

    @router.get(
        "",
        response_model=QueueStatsResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Queue Statistics",
    )
    async def get_stats(
        service: JobsRepository = Depends(get_jobs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> QueueStatsResponse:
        stats = dict(await service.get_queue_stats())
        inline_runs = await _list_active_inline_runs(service, settings)
        if inline_runs:
            inline_locked = sum(1 for item in inline_runs if item.status == "locked")
            inline_pending = sum(1 for item in inline_runs if item.status == "pending")
            stats["locked"] = int(stats.get("locked", 0)) + inline_locked
            stats["pending"] = int(stats.get("pending", 0)) + inline_pending
            stats["total"] = int(stats.get("total", 0)) + len(inline_runs)
        return QueueStatsResponse.model_validate(stats)

    @router.get(
        "/items",
        response_model=list[JobResponse],
        status_code=status.HTTP_200_OK,
        summary="List Background Queue Jobs",
    )
    async def list_jobs(
        status_filter: str | None = Query(default=None, alias="status"),
        job_type: str | None = Query(default=None, alias="type"),
        run_id: UUID | None = Query(default=None),
        limit: int = Query(default=50, ge=1, le=200),
        service: JobsRepository = Depends(get_jobs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> list[JobResponse]:
        items = await service.list_jobs(  # type: ignore[attr-defined]
            status=status_filter,
            job_type=job_type,
            run_id=run_id,
            limit=limit,
        )
        responses = [JobResponse.model_validate(job) for job in items]
        inline_runs = await _list_active_inline_runs(service, settings)
        if inline_runs:
            filtered_inline = [
                entry
                for entry in inline_runs
                if (status_filter is None or entry.status == status_filter)
                and (job_type is None or entry.type == job_type)
                and (
                    run_id is None
                    or entry.payload.get("run_id") == str(run_id)
                    or entry.payload.get("parent_run_id") == str(run_id)
                )
            ]
            if filtered_inline:
                responses = (filtered_inline + responses)[:limit]
        return responses

    @router.get(
        "/{job_id}",
        response_model=JobResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Job Details",
    )
    async def get_job(
        job_id: UUID,
        service: JobsRepository = Depends(get_jobs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> JobResponse:
        job = await service.get_by_id(job_id)
        if not job:
            raise NotFoundError(f"Job {job_id} not found")
        return JobResponse.model_validate(job)

    @router.post(
        "/enqueue",
        response_model=JobResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Enqueue Background Job",
    )
    async def enqueue_job(
        payload: EnqueueJobRequest,
        service: JobsRepository = Depends(get_jobs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> JobResponse:
        dto = JobCreateDTO(
            type=payload.type,
            payload=payload.payload,
            run_at=payload.run_at,
            max_attempts=payload.max_attempts,
            ttl_seconds=payload.ttl_seconds,
        )
        job = await service.enqueue(dto)
        if isinstance(service, JobsService) and service._is_db_session_active():
            from src.modules.jobs.inline_runner import (
                should_dispatch_inline,
                spawn_inline_job,
            )

            if should_dispatch_inline(settings, run_at=payload.run_at):
                spawn_inline_job(job.id, settings)
        return JobResponse.model_validate(job)

    @router.post(
        "/{job_id}/cancel",
        response_model=JobResponse,
        status_code=status.HTTP_200_OK,
        summary="Cancel Background Job",
    )
    async def cancel_job(
        job_id: UUID,
        service: JobsRepository = Depends(get_jobs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> JobResponse:
        job = await service.cancel_job(job_id)  # type: ignore[attr-defined]
        if not job:
            if (
                getattr(settings, "RUN_DISPATCH_MODE", "worker") == "inline"
                and isinstance(service, JobsService)
                and service._is_db_session_active()
            ):
                run_row = await service.session.get(RunModel, job_id)
                if run_row is not None and run_row.status in ("running", "queued"):
                    from src.modules.runs.service import RunsService

                    runs_svc = RunsService(session=service.session, settings=settings)
                    await runs_svc.cancel_run(job_id)
                    await service.session.commit()
                    now = datetime.now(timezone.utc)
                    return JobResponse(
                        id=run_row.id,
                        type="subagent_run" if run_row.parent_run_id else "execute_run",
                        payload={"run_id": str(run_row.id), "inline": True},
                        run_at=run_row.started_at or now,
                        attempts=1,
                        max_attempts=1,
                        status="failed",
                        locked_by=None,
                        locked_at=None,
                        last_error="Cancelled by user",
                        created_at=run_row.started_at or now,
                        updated_at=now,
                        priority=90,
                    )
            raise NotFoundError(f"Job {job_id} not found")
        return JobResponse.model_validate(job)

    return router
