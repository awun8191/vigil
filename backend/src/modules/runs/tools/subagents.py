"""Subagent delegation, background task dispatch, and monitoring tools."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from src.config.settings import get_settings
from src.modules.jobs.repository import DEFAULT_JOB_TTL_SECONDS, JobCreateDTO, JobDTO
from src.modules.jobs.service import JobsService
from src.modules.runs.tools import Tool, ToolContext, ToolResult


def _remaining_seconds(expires_at: datetime | None, now: datetime) -> int | None:
    if expires_at is None:
        return None
    exp = expires_at if expires_at.tzinfo is not None else expires_at.replace(tzinfo=timezone.utc)
    return max(0, int((exp - now).total_seconds()))


async def _resolve_user_limits(context: ToolContext) -> tuple[int, int, int]:
    """Return (subagent_max_iterations, subagent_ttl_seconds, background_task_ttl_seconds)."""
    settings = get_settings()
    sub_max = int(getattr(settings, "SUBAGENT_MAX_ITERATIONS", 15) or 15)
    sub_ttl = int(getattr(settings, "SUBAGENT_TTL_SECONDS", 900) or 900)
    bg_ttl = int(
        getattr(settings, "BACKGROUND_TASK_TTL_SECONDS", DEFAULT_JOB_TTL_SECONDS)
        or DEFAULT_JOB_TTL_SECONDS
    )
    if context.session is not None and context.user_id is not None:
        try:
            from src.modules.settings.service import SettingsService

            prefs = await SettingsService(
                session=context.session, settings=settings
            ).get_user_settings(context.user_id)
            if prefs is not None:
                return (
                    int(getattr(prefs, "subagent_max_iterations", sub_max)),
                    int(getattr(prefs, "subagent_ttl_seconds", sub_ttl)),
                    int(getattr(prefs, "background_task_ttl_seconds", bg_ttl)),
                )
        except Exception:  # noqa: BLE001
            pass
    return sub_max, sub_ttl, bg_ttl


def _expire_session(session: Any) -> None:
    expire_all = getattr(session, "expire_all", None)
    if callable(expire_all):
        expire_all()


class SpawnSubagentArgs(BaseModel):
    """Arguments for ``spawn_subagent``."""

    model_config = ConfigDict(extra="forbid")

    task: str = Field(
        ...,
        min_length=1,
        max_length=16000,
        description="Clear, self-contained task prompt and completion goal for the subagent.",
    )
    role: str = Field(
        default="subagent",
        min_length=1,
        max_length=64,
        description="Short role label for tracking (e.g. 'researcher', 'coder', 'reviewer').",
    )
    instructions: str | None = Field(
        default=None,
        max_length=8000,
        description="Optional specialized system instructions appended for this subagent.",
    )
    ttl_seconds: int | None = Field(
        default=None,
        ge=30,
        le=86400,
        description="Optional time-to-live in seconds before the subagent expires (defaults to user setting).",
    )
    max_iterations: int | None = Field(
        default=None,
        ge=1,
        le=100,
        description="Optional max loop iterations override for this subagent (defaults to user setting).",
    )
    reasoning_effort: Literal["low", "medium", "high"] | None = Field(
        default=None,
        description="Optional reasoning effort override ('low', 'medium', 'high') for this subagent; defaults to user's subagent reasoning level.",
    )
    wait: bool = Field(
        default=False,
        description="Leave False (recommended) so the subagent runs asynchronously in the background while you stay responsive to the user.",
    )
    wait_timeout_seconds: int = Field(
        default=90,
        ge=1,
        le=300,
        description="Maximum seconds to wait when wait=True.",
    )
    share_project_workspace: bool = Field(
        default=False,
        description="When True and this run belongs to a project, share that project workspace instead of an isolated ref.",
    )


class MonitorSubagentsArgs(BaseModel):
    """Arguments for ``monitor_subagents``."""

    model_config = ConfigDict(extra="forbid")

    run_id: str | None = Field(
        default=None,
        description="Optional child subagent run UUID to inspect, wait for, or cancel. Omit to list filtered subagents.",
    )
    status: Literal["active", "queued", "running", "completed", "failed", "cancelled", "all"] | None = Field(
        default=None,
        description=(
            "Optional status filter: 'active' (queued/running), 'queued', 'running', 'completed', 'failed', "
            "'cancelled', or 'all'. When omitted without run_id, returns active subagents plus recent finished ones up to limit."
        ),
    )
    role: str | None = Field(
        default=None,
        max_length=64,
        description="Optional case-insensitive role substring filter (e.g. 'researcher').",
    )
    since_hours: int | None = Field(
        default=None,
        ge=1,
        le=720,
        description="Optional lookback window in hours (defaults to 24h for historical terminal subagents when status is omitted).",
    )
    limit: int = Field(
        default=10,
        ge=1,
        le=50,
        description="Maximum subagent entries returned when listing without run_id (active first, then newest).",
    )
    include_output: bool | None = Field(
        default=None,
        description="Include full output per entry (defaults True for single run_id, False for list calls to keep context slim).",
    )
    wait_seconds: int = Field(
        default=0,
        ge=0,
        le=120,
        description="Optional seconds to poll/wait for non-terminal matching subagents to finish.",
    )
    cancel: bool = Field(
        default=False,
        description="When True with run_id, cancels the target subagent run.",
    )


class SteerSubagentArgs(BaseModel):
    """Arguments for ``steer_subagent``."""

    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(
        ...,
        min_length=1,
        description="Target active subagent run UUID (from spawn_subagent or monitor_subagents).",
    )
    instruction: str = Field(
        ...,
        min_length=1,
        max_length=4000,
        description="New direction, constraint, or correction to queue for the active subagent.",
    )
    priority: Literal["next_step", "urgent"] = Field(
        default="next_step",
        description=(
            "Use 'next_step' to inject before the next reasoning step, or 'urgent' to also "
            "skip remaining queued local tool calls in the current turn."
        ),
    )


class BackgroundTaskArgs(BaseModel):
    """Arguments for ``background_task``."""

    model_config = ConfigDict(extra="forbid")

    command: str = Field(
        ...,
        min_length=1,
        max_length=8000,
        description="Shell/CLI command to run asynchronously in a background sandbox worker.",
    )
    label: str | None = Field(
        default=None,
        max_length=120,
        description="Optional short human-readable label for monitoring.",
    )
    ttl_seconds: int | None = Field(
        default=None,
        ge=30,
        le=86400,
        description="Optional expiration TTL in seconds (defaults to user Background Task TTL setting).",
    )
    timeout_seconds: int | None = Field(
        default=None,
        ge=1,
        le=3600,
        description="Optional execution timeout in seconds capped by TTL.",
    )


class MonitorBackgroundTasksArgs(BaseModel):
    """Arguments for ``monitor_background_tasks``."""

    model_config = ConfigDict(extra="forbid")

    job_id: str | None = Field(
        default=None,
        description="Optional specific background job UUID to inspect, wait on, or cancel.",
    )
    status: Literal["pending", "locked", "completed", "failed"] | None = Field(
        default=None,
        description="Optional status filter when listing tasks.",
    )
    wait_seconds: int = Field(
        default=0,
        ge=0,
        le=120,
        description="Optional seconds to poll/wait for a target job_id to finish.",
    )
    cancel: bool = Field(
        default=False,
        description="When True with job_id, cancels the pending or running job.",
    )
    limit: int = Field(
        default=20,
        ge=1,
        le=100,
        description="Maximum tasks to return when listing.",
    )


async def _format_subagent_entry(
    service: Any,
    child: Any,
    now: datetime,
    *,
    include_output: bool = True,
) -> dict[str, Any]:
    record = (
        await service.journal.get_subagent_run(child.id)
        if hasattr(service.journal, "get_subagent_run")
        else None
    )
    jobs = await service.journal.list_jobs(child.id)
    cfg = await service.journal.get_config(child.config_id)
    reasoning_effort = (
        (record.reasoning_effort if record is not None else None)
        or (
            cfg.limits.get("reasoning_effort")
            if cfg is not None and isinstance(cfg.limits, dict)
            else None
        )
    )
    ttl_seconds: int | None = None
    expires_at: datetime | None = None
    role = record.role if record is not None else "subagent"
    if jobs:
        latest_job = jobs[-1]
        ttl_seconds = latest_job.ttl_seconds
        expires_at = latest_job.expires_at
        role = str(latest_job.payload.get("role") or role)

    if record is not None and record.status in ("completed", "failed", "cancelled"):
        effective_status = record.status
        step_count = record.step_count
        last_assistant = record.full_output
        error_msg = record.error
    else:
        messages = await service.get_messages_for_run(child.id)
        steps = await service.journal.list_steps(child.id)
        failed_step = next(
            (s for s in reversed(steps) if s.event_type == "run_failed"),
            None,
        )
        is_cancelled = bool(
            failed_step is not None and failed_step.payload.get("reason") == "cancelled"
        )
        effective_status = "cancelled" if is_cancelled else child.status
        step_count = len(steps)
        last_assistant = next(
            (m.content for m in reversed(messages) if m.role == "assistant" and m.content),
            None,
        )
        error_msg = failed_step.payload.get("message") if failed_step else None

    docs_fn = getattr(service, "get_subagent_documents", None)
    documents = await docs_fn(child.id) if callable(docs_fn) else []

    entry: dict[str, Any] = {
        "run_id": str(child.id),
        "role": role,
        "status": effective_status,
        "depth": child.depth,
        "reasoning_effort": reasoning_effort,
        "step_count": step_count,
        "started_at": child.started_at.isoformat(),
        "ended_at": child.ended_at.isoformat() if child.ended_at else None,
        "ttl_seconds": ttl_seconds,
        "expires_at": expires_at.isoformat() if expires_at else None,
        "remaining_ttl_seconds": _remaining_seconds(expires_at, now),
        "token_usage": child.token_usage,
        "cost_usd": child.cost_usd,
        "documents": documents,
        "error": error_msg,
    }
    if include_output:
        entry["output"] = last_assistant
        if record is not None and record.compressed_summary:
            entry["compressed_summary"] = record.compressed_summary
    else:
        raw_preview = (
            (record.compressed_summary if record is not None else None)
            or last_assistant
            or ""
        ).strip()
        if raw_preview.startswith("[SUBAGENT PROVENANCE |"):
            body_lines = [
                ln
                for ln in raw_preview.splitlines()
                if not ln.startswith("[SUBAGENT PROVENANCE |")
            ]
            raw_preview = "\n".join(body_lines).strip()
        if len(raw_preview) > 360:
            entry["summary"] = raw_preview[:357].rstrip() + "..."
            entry["output_truncated"] = True
        elif raw_preview:
            entry["summary"] = raw_preview
    return entry


def _format_job_entry(job: JobDTO, now: datetime) -> dict[str, Any]:
    payload = dict(job.payload or {})
    return {
        "job_id": str(job.id),
        "type": job.type,
        "label": payload.get("label") or payload.get("command") or job.type,
        "status": job.status,
        "attempts": job.attempts,
        "max_attempts": job.max_attempts,
        "ttl_seconds": job.ttl_seconds,
        "expires_at": job.expires_at.isoformat() if job.expires_at else None,
        "remaining_ttl_seconds": _remaining_seconds(job.expires_at, now),
        "created_at": job.created_at.isoformat(),
        "updated_at": job.updated_at.isoformat(),
        "last_error": job.last_error,
        "result": payload.get("result"),
    }


async def spawn_subagent(args: SpawnSubagentArgs, context: ToolContext) -> ToolResult:
    """Create and enqueue an isolated child subagent run with configurable limits and TTL."""
    if context.run_id is None or context.session is None:
        return ToolResult.failure("spawn_subagent requires an active run session")

    from src.modules.runs.service import RunsService
    from src.modules.runs.state import AWAITING_RUN_STATUSES, TERMINAL_RUN_STATUSES

    settings = get_settings()
    service = RunsService(session=context.session, settings=settings)
    sub_max, sub_ttl, _ = await _resolve_user_limits(context)
    resolved_max = args.max_iterations if args.max_iterations is not None else sub_max
    resolved_ttl = args.ttl_seconds if args.ttl_seconds is not None else sub_ttl

    try:
        child = await service.create_child_run(
            context.run_id,
            initial_prompt=args.task,
            instructions=args.instructions,
            role=args.role,
            ttl_seconds=resolved_ttl,
            max_iterations=resolved_max,
            reasoning_effort=args.reasoning_effort,
            share_project_workspace=args.share_project_workspace,
        )
        await service.journal.checkpoint()
    except Exception as exc:  # noqa: BLE001
        return ToolResult.failure(f"failed to spawn subagent: {exc}")

    if args.wait:
        deadline = asyncio.get_running_loop().time() + min(args.wait_timeout_seconds, resolved_ttl)
        while asyncio.get_running_loop().time() < deadline:
            _expire_session(context.session)
            current = await service.get_run_by_id(child.id)
            if current is not None and (
                current.status in TERMINAL_RUN_STATUSES or current.status in AWAITING_RUN_STATUSES
            ):
                break
            await asyncio.sleep(0.5)

    _expire_session(context.session)
    latest = await service.get_run_by_id(child.id) or child
    summary = await _format_subagent_entry(service, latest, datetime.now(timezone.utc))
    summary["max_iterations"] = resolved_max
    return ToolResult.success(summary)


async def monitor_subagents(args: MonitorSubagentsArgs, context: ToolContext) -> ToolResult:
    """Inspect, wait on, or cancel child subagents belonging to the active run."""
    if context.run_id is None or context.session is None:
        return ToolResult.failure("monitor_subagents requires an active run session")

    from src.modules.runs.service import RunsService
    from src.modules.runs.state import TERMINAL_RUN_STATUSES

    settings = get_settings()
    service = RunsService(session=context.session, settings=settings)
    target_id: UUID | None = None
    if args.run_id:
        try:
            target_id = UUID(args.run_id)
        except ValueError:
            return ToolResult.failure(f"invalid subagent run_id {args.run_id!r}")

    children = await service.list_accessible_subagents(context.run_id)
    child_ids = {c.id for c in children}
    if target_id is not None and target_id not in child_ids:
        return ToolResult.failure(
            f"subagent run {target_id} is not accessible from run {context.run_id}"
        )

    if args.cancel and target_id is not None:
        await service.cancel_run(target_id)
        jobs_svc = JobsService(session=context.session, settings=settings)
        for job in await service.journal.list_jobs(target_id):
            if job.status in ("pending", "locked"):
                await jobs_svc.cancel_job(job.id, reason="Subagent cancelled by parent")
        await service.journal.checkpoint()

    if args.wait_seconds > 0:
        deadline = asyncio.get_running_loop().time() + args.wait_seconds
        while asyncio.get_running_loop().time() < deadline:
            _expire_session(context.session)
            current_children = (
                [await service.get_run_by_id(target_id)]
                if target_id is not None
                else await service.list_accessible_subagents(context.run_id)
            )
            if all(
                c is not None and c.status in TERMINAL_RUN_STATUSES
                for c in current_children
            ):
                break
            await asyncio.sleep(0.5)

    now = datetime.now(timezone.utc)
    if target_id is not None:
        include_full = True if args.include_output is None else args.include_output
        target_run = await service.get_run_by_id(target_id)
        entries = (
            [await _format_subagent_entry(service, target_run, now, include_output=include_full)]
            if target_run is not None
            else []
        )
        return ToolResult.success({"count": len(entries), "subagents": entries})

    all_children = await service.list_accessible_subagents(context.run_id)
    records_by_run: dict[UUID, Any] = {}
    if hasattr(service.journal, "get_subagent_run"):
        for child in all_children:
            rec = await service.journal.get_subagent_run(child.id)
            if rec is not None:
                records_by_run[child.id] = rec

    def _effective_status(child: Any) -> str:
        rec = records_by_run.get(child.id)
        if rec is not None and rec.status in ("completed", "failed", "cancelled"):
            return rec.status
        return str(child.status)

    def _effective_role(child: Any) -> str:
        rec = records_by_run.get(child.id)
        return rec.role if rec is not None else "subagent"

    counts_by_status: dict[str, int] = {}
    for child in all_children:
        st = _effective_status(child)
        counts_by_status[st] = counts_by_status.get(st, 0) + 1

    cutoff: datetime | None = None
    effective_hours = args.since_hours
    if effective_hours is None and args.status is None:
        effective_hours = 24
    if effective_hours is not None:
        cutoff = now - timedelta(hours=effective_hours)

    role_filter = args.role.strip().lower() if args.role and args.role.strip() else None
    matched: list[Any] = []
    for child in all_children:
        st = _effective_status(child)
        is_active = st in ("queued", "running")
        if args.status == "active" and not is_active:
            continue
        if args.status in ("queued", "running", "completed", "failed", "cancelled") and st != args.status:
            continue
        if cutoff is not None and not is_active and child.started_at < cutoff:
            continue
        if role_filter:
            r_name = _effective_role(child).lower()
            if role_filter not in r_name:
                continue
        matched.append(child)

    # Sort active subagents first, then newest started_at descending
    matched.sort(
        key=lambda c: (
            1 if _effective_status(c) in ("queued", "running") else 0,
            c.started_at,
            str(c.id),
        ),
        reverse=True,
    )
    sliced = matched[: args.limit]
    include_full = False if args.include_output is None else args.include_output
    entries = [
        await _format_subagent_entry(service, child, now, include_output=include_full)
        for child in sliced
    ]
    return ToolResult.success(
        {
            "count": len(entries),
            "filtered_total": len(matched),
            "total_in_session": len(all_children),
            "counts_by_status": counts_by_status,
            "truncated": len(matched) > len(entries),
            "subagents": entries,
        }
    )


async def steer_subagent(args: SteerSubagentArgs, context: ToolContext) -> ToolResult:
    """Queue a mid-run steering directive into an active subagent run."""
    if context.run_id is None or context.session is None:
        return ToolResult.failure("steer_subagent requires an active run session")

    from src.modules.runs.service import RunsService

    settings = get_settings()
    service = RunsService(session=context.session, settings=settings)
    try:
        target_id = UUID(args.run_id)
    except ValueError:
        return ToolResult.failure(f"invalid subagent run_id {args.run_id!r}")

    accessible = await service.list_accessible_subagents(context.run_id)
    if target_id not in {c.id for c in accessible}:
        return ToolResult.failure(
            f"subagent run {target_id} is not accessible from run {context.run_id}"
        )

    try:
        event = await service.steer_run(
            target_id,
            args.instruction,
            priority=args.priority,
            source="parent_agent",
            user_id=context.user_id,
        )
        await service.journal.checkpoint()
    except Exception as exc:  # noqa: BLE001
        return ToolResult.failure(f"failed to steer subagent: {exc}")

    return ToolResult.success(
        {
            "steering_id": str(event.id),
            "run_id": str(event.run_id),
            "source": event.source,
            "priority": event.priority,
            "status": "queued",
        }
    )


async def background_task(args: BackgroundTaskArgs, context: ToolContext) -> ToolResult:
    """Enqueue an asynchronous sandbox command with a configurable TTL."""
    if context.session is None:
        return ToolResult.failure("background_task requires an active database session")

    settings = get_settings()
    _, _, default_bg_ttl = await _resolve_user_limits(context)
    resolved_ttl = args.ttl_seconds if args.ttl_seconds is not None else default_bg_ttl
    effective_timeout = min(
        args.timeout_seconds or min(resolved_ttl, 1800),
        resolved_ttl,
    )
    jobs_service = JobsService(session=context.session, settings=settings)
    payload: dict[str, Any] = {
        "command": args.command,
        "label": args.label or args.command[:80],
        "timeout_seconds": effective_timeout,
        "run_id": str(context.run_id) if context.run_id is not None else None,
        "user_id": str(context.user_id) if context.user_id is not None else None,
    }
    job = await jobs_service.enqueue(
        JobCreateDTO(
            type="background_task",
            payload=payload,
            max_attempts=1,
            ttl_seconds=resolved_ttl,
        )
    )
    from sqlalchemy.ext.asyncio import AsyncSession as _AsyncSession

    if isinstance(context.session, _AsyncSession):
        from src.modules.jobs.inline_runner import (
            should_dispatch_inline,
            spawn_inline_job,
        )

        if should_dispatch_inline(settings):
            spawn_inline_job(job.id, settings)
    return ToolResult.success(_format_job_entry(job, datetime.now(timezone.utc)))


async def monitor_background_tasks(
    args: MonitorBackgroundTasksArgs, context: ToolContext
) -> ToolResult:
    """List, inspect, wait on, or cancel queued background tasks."""
    if context.session is None:
        return ToolResult.failure("monitor_background_tasks requires an active database session")

    settings = get_settings()
    jobs_service = JobsService(session=context.session, settings=settings)
    target_job_id: UUID | None = None
    if args.job_id:
        try:
            target_job_id = UUID(args.job_id)
        except ValueError:
            return ToolResult.failure(f"invalid job_id {args.job_id!r}")

    if args.cancel and target_job_id is not None:
        await jobs_service.cancel_job(target_job_id, reason="Cancelled via monitor tool")

    if args.wait_seconds > 0 and target_job_id is not None:
        deadline = asyncio.get_running_loop().time() + args.wait_seconds
        while asyncio.get_running_loop().time() < deadline:
            _expire_session(context.session)
            current_job = await jobs_service.get_by_id(target_job_id)
            if current_job is None or current_job.status in ("completed", "failed"):
                break
            await asyncio.sleep(0.5)

    _expire_session(context.session)
    now = datetime.now(timezone.utc)
    stats = await jobs_service.get_queue_stats()
    if target_job_id is not None:
        job = await jobs_service.get_by_id(target_job_id)
        if job is None:
            return ToolResult.failure(f"background job {target_job_id} not found")
        return ToolResult.success(
            {"queue_stats": stats, "task": _format_job_entry(job, now)}
        )

    jobs = await jobs_service.list_jobs(
        status=args.status,
        run_id=context.run_id if args.status is None else None,
        limit=args.limit,
    )
    if not jobs and context.run_id is not None and args.status is None:
        jobs = await jobs_service.list_jobs(limit=args.limit)
    return ToolResult.success(
        {
            "queue_stats": stats,
            "tasks": [_format_job_entry(job, now) for job in jobs],
        }
    )


SUBAGENT_TOOLS: tuple[Tool, ...] = (
    Tool.define(
        name="spawn_subagent",
        description=(
            "Delegate a focused subtask to an autonomous child subagent run with its own isolated "
            "iteration cap and configurable TTL. Set wait=False to launch multiple subagents in parallel "
            "and monitor them via monitor_subagents, or wait=True to collect its answer inline."
        ),
        level="local",
        args_model=SpawnSubagentArgs,
        handler=spawn_subagent,
    ),
    Tool.define(
        name="monitor_subagents",
        description=(
            "Monitor child subagent runs across the conversation session with optional filters "
            "(status='active'|'queued'|'running'|'completed'|'failed'|'cancelled'|'all', role, since_hours, limit=10). "
            "List calls return compact summaries and status counts to avoid context bloat; pass run_id to inspect full output, "
            "wait for completion, or cancel a subagent."
        ),
        level="local",
        args_model=MonitorSubagentsArgs,
        handler=monitor_subagents,
    ),
    Tool.define(
        name="steer_subagent",
        description=(
            "Redirect or guide an active background subagent mid-run without restarting it. "
            "Use priority='next_step' for normal course-corrections or 'urgent' to also skip remaining "
            "queued local tool calls in the subagent's current turn."
        ),
        level="local",
        args_model=SteerSubagentArgs,
        handler=steer_subagent,
    ),
    Tool.define(
        name="background_task",
        description=(
            "Enqueue a non-blocking sandbox shell command as a background worker job with a configurable TTL "
            "(defaults to user Background Task TTL setting). Monitor or retrieve output with monitor_background_tasks."
        ),
        level="local",
        args_model=BackgroundTaskArgs,
        handler=background_task,
    ),
    Tool.define(
        name="monitor_background_tasks",
        description=(
            "Monitor background worker jobs and queue stats: list active/recent tasks, inspect remaining TTL "
            "and output/errors, wait on a job_id, or cancel a pending/running background task."
        ),
        level="local",
        args_model=MonitorBackgroundTasksArgs,
        handler=monitor_background_tasks,
    ),
)

__all__ = [
    "BackgroundTaskArgs",
    "MonitorBackgroundTasksArgs",
    "MonitorSubagentsArgs",
    "SUBAGENT_TOOLS",
    "SpawnSubagentArgs",
    "SteerSubagentArgs",
    "background_task",
    "monitor_background_tasks",
    "monitor_subagents",
    "spawn_subagent",
    "steer_subagent",
]
