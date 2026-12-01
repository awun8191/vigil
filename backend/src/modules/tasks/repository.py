"""Tasks repository protocol and immutable data transfer objects (zero SQL imports)."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal, Protocol, runtime_checkable
from uuid import UUID

TaskAssignee = Literal["user", "vigil"]
TaskStatus = Literal[
    "pending",
    "in_progress",
    "awaiting_approval",
    "completed",
    "paused",
    "failed",
]
TaskApprovalPolicy = Literal["require_approval", "pre_approved", "none"]
ProbeStatus = Literal["ok", "unconfigured", "error"]


@dataclass(frozen=True)
class TaskDTO:
    """Persistent For You or For Vigil task record."""

    id: UUID
    user_id: UUID
    assignee: str
    title: str
    notes: str | None
    status: str
    due_at: datetime | None
    scheduled_at: datetime | None
    recurrence_rule: str | None
    instruction: str | None
    done_criteria: str | None
    approval_policy: str
    last_run_id: UUID | None
    next_run_at: datetime | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class TaskCreateDTO:
    """Payload for creating a new persistent task."""

    user_id: UUID
    title: str
    assignee: str = "user"
    notes: str | None = None
    status: str = "pending"
    due_at: datetime | None = None
    scheduled_at: datetime | None = None
    recurrence_rule: str | None = None
    instruction: str | None = None
    done_criteria: str | None = None
    approval_policy: str = "require_approval"
    next_run_at: datetime | None = None


@dataclass(frozen=True)
class TaskUpdateDTO:
    """Partial update payload for an existing task."""

    title: str | None = None
    notes: str | None = None
    status: str | None = None
    assignee: str | None = None
    due_at: datetime | None = None
    scheduled_at: datetime | None = None
    recurrence_rule: str | None = None
    instruction: str | None = None
    done_criteria: str | None = None
    approval_policy: str | None = None
    last_run_id: UUID | None = None
    next_run_at: datetime | None = None
    clear_due_at: bool = False
    clear_scheduled_at: bool = False
    clear_recurrence_rule: bool = False
    clear_next_run_at: bool = False


@dataclass(frozen=True)
class ProbeStateDTO:
    """Honest status wrapper for one Today View probe."""

    status: ProbeStatus
    items: list[dict[str, Any]] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


@dataclass(frozen=True)
class TodayPayloadDTO:
    """Fail-soft aggregated Today View payload modeled on LifeOS PULSE/today.ts."""

    generated_at: datetime
    for_you: ProbeStateDTO
    for_vigil: ProbeStateDTO
    blockers: ProbeStateDTO
    recommended_move: dict[str, Any] | None = None
    recommended_move_status: ProbeStatus = "unconfigured"


@runtime_checkable
class TasksRepository(Protocol):
    """Protocol contract for persistent task storage and Today View aggregation."""

    async def list_tasks(
        self,
        user_id: UUID,
        *,
        assignee: str | None = None,
        status: str | None = None,
        limit: int = 100,
    ) -> list[TaskDTO]: ...

    async def get_task(self, task_id: UUID) -> TaskDTO | None: ...

    async def get_owned_task(self, task_id: UUID, user_id: UUID) -> TaskDTO | None: ...

    async def create_task(self, data: TaskCreateDTO) -> TaskDTO: ...

    async def update_task(
        self, task_id: UUID, user_id: UUID, data: TaskUpdateDTO
    ) -> TaskDTO | None: ...

    async def delete_task(self, task_id: UUID, user_id: UUID) -> bool: ...

    async def run_now(self, task_id: UUID, user_id: UUID) -> TaskDTO: ...

    async def build_today_payload(
        self, user_id: UUID, *, now: datetime | None = None
    ) -> TodayPayloadDTO: ...
