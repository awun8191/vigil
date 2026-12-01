"""Jobs router factory providing queue inspection, monitoring, cancellation, and dispatch."""
from uuid import UUID
from fastapi import APIRouter, Depends, Query, status

from src.config.exceptions import NotFoundError
from src.config.settings import Settings
from src.dependencies import get_current_device, get_jobs_service
from src.modules.auth.repository import DeviceDTO
from src.modules.jobs.data import EnqueueJobRequest, JobResponse, QueueStatsResponse
from src.modules.jobs.repository import JobCreateDTO, JobsRepository


def build_jobs_router(settings: Settings) -> APIRouter:
    """
    Build and configure jobs APIRouter instance.
    Endpoints:
      - GET /api/v1/jobs
      - GET /api/v1/jobs/items
      - GET /api/v1/jobs/{id}
      - POST /api/v1/jobs/enqueue
      - POST /api/v1/jobs/{id}/cancel
    """
    router = APIRouter(prefix="/jobs", tags=["Jobs"])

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
        stats = await service.get_queue_stats()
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
        return [JobResponse.model_validate(job) for job in items]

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
            raise NotFoundError(f"Job {job_id} not found")
        return JobResponse.model_validate(job)

    return router
