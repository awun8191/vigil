"""Jobs repository protocol and data transfer objects."""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol, runtime_checkable
from uuid import UUID

DEFAULT_JOB_TTL_SECONDS = 1800


def _coerce_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def parse_job_ttl(payload: Mapping[str, Any] | None) -> tuple[int | None, datetime | None]:
    """Extract (ttl_seconds, expires_at) from a job payload dictionary."""
    if not isinstance(payload, Mapping):
        return None, None
    raw_ttl = payload.get("ttl_seconds")
    ttl: int | None = None
    if isinstance(raw_ttl, (int, float)) and not isinstance(raw_ttl, bool):
        ttl = int(raw_ttl)
    elif isinstance(raw_ttl, str):
        try:
            ttl = int(raw_ttl.strip())
        except ValueError:
            ttl = None

    raw_exp = payload.get("expires_at")
    exp: datetime | None = None
    if isinstance(raw_exp, datetime):
        exp = _coerce_utc(raw_exp)
    elif isinstance(raw_exp, str) and raw_exp.strip():
        try:
            exp = _coerce_utc(datetime.fromisoformat(raw_exp.strip().replace("Z", "+00:00")))
        except ValueError:
            exp = None
    return ttl, exp


def apply_job_ttl(
    payload: Mapping[str, Any] | None,
    *,
    ttl_seconds: int | None = None,
    default_ttl_seconds: int = DEFAULT_JOB_TTL_SECONDS,
    now: datetime | None = None,
) -> tuple[dict[str, Any], int, datetime]:
    """Stamp ``ttl_seconds`` and ``expires_at`` onto a copy of ``payload``."""
    stamped = dict(payload or {})
    ref_now = _coerce_utc(now or datetime.now(timezone.utc))
    existing_ttl, existing_exp = parse_job_ttl(stamped)
    resolved_ttl = ttl_seconds if ttl_seconds is not None else existing_ttl
    if resolved_ttl is None or resolved_ttl <= 0:
        resolved_ttl = max(1, int(default_ttl_seconds))
    resolved_exp = (
        ref_now + timedelta(seconds=resolved_ttl)
        if ttl_seconds is not None or existing_exp is None
        else existing_exp
    )
    stamped["ttl_seconds"] = int(resolved_ttl)
    stamped["expires_at"] = resolved_exp.isoformat()
    return stamped, int(resolved_ttl), resolved_exp


def is_job_expired(job: "JobDTO", now: datetime | None = None) -> bool:
    """Return True when a job carries an ``expires_at`` timestamp at or before ``now``."""
    exp = job.expires_at
    if exp is None:
        _, exp = parse_job_ttl(job.payload)
    if exp is None:
        return False
    ref_now = _coerce_utc(now or datetime.now(timezone.utc))
    return _coerce_utc(exp) <= ref_now


@dataclass(frozen=True)
class JobDTO:
    """Represents an asynchronous background job record."""
    id: UUID
    type: str  # poll_connector, triage_item, execute_run, resume_run, index_memory, cleanup_sandbox, background_task
    payload: dict[str, Any]
    run_at: datetime
    attempts: int
    max_attempts: int
    status: str  # pending, locked, completed, failed
    locked_by: str | None
    locked_at: datetime | None
    last_error: str | None
    created_at: datetime
    updated_at: datetime
    priority: int = 0
    heartbeat_at: datetime | None = None
    ttl_seconds: int | None = None
    expires_at: datetime | None = None


@dataclass(frozen=True)
class JobCreateDTO:
    """Payload for enqueuing a new background job."""
    type: str
    payload: dict[str, Any]
    run_at: datetime | None = None
    max_attempts: int = 5
    ttl_seconds: int | None = None


@runtime_checkable
class JobsRepository(Protocol):
    """Protocol contract for atomic queue claiming, failure retries, and stale job reaping."""

    async def enqueue(self, data: JobCreateDTO) -> JobDTO:
        """
        Enqueue a new job for background processing.

        Args:
            data: Job creation DTO.

        Returns:
            The enqueued JobDTO.
        """
        ...

    async def claim_next_job(self, worker_id: str) -> JobDTO | None:
        """
        Atomically claim the next runnable job using SELECT FOR UPDATE SKIP LOCKED.

        Args:
            worker_id: String identifying the claiming worker process.

        Returns:
            Claimed JobDTO locked by worker, or None if no eligible jobs exist.
        """
        ...

    async def mark_completed(self, job_id: UUID) -> None:
        """
        Mark a claimed job as successfully completed.

        Args:
            job_id: UUID of the job.
        """
        ...

    async def mark_failed(
        self,
        job_id: UUID,
        error: str,
        retry_delay_seconds: int | None = None,
    ) -> None:
        """
        Record job execution failure; reschedule with backoff or mark failed if attempts exceeded.

        Args:
            job_id: UUID of the job.
            error: Error message string or traceback snippet.
            retry_delay_seconds: Optional delay before next attempt; if None, uses exponential backoff.
        """
        ...

    async def reap_stale(self, stale_threshold_seconds: int = 300) -> int:
        """
        Recover jobs abandoned in locked status by crashed workers.

        Args:
            stale_threshold_seconds: Age in seconds after which locked jobs are considered abandoned.

        Returns:
            Count of recovered jobs reset to 'pending' status.
        """
        ...

    async def get_by_id(self, job_id: UUID) -> JobDTO | None:
        """
        Retrieve a job by its primary key.

        Args:
            job_id: UUID of the job.

        Returns:
            JobDTO if found, None otherwise.
        """
        ...

    async def get_queue_stats(self) -> dict[str, int]:
        """
        Retrieve aggregate counts of jobs by status for telemetry and monitoring.

        Returns:
            Dictionary mapping status ('pending', 'locked', 'completed', 'failed') to counts.
        """
        ...
