"""Task tool: ``manage_tasks``.

Persists ``For You`` (user) and ``For Vigil`` (autonomous scheduled) tasks via
:class:`TasksService` when a user/session context is active, and supports the
stateless in-memory list mode when called with an explicit ``tasks`` payload
without a user context.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.config.exceptions import AppException
from src.config.settings import get_settings
from src.modules.runs.tools import Tool, ToolContext, ToolResult
from src.modules.tasks.repository import TaskCreateDTO, TaskDTO, TaskUpdateDTO
from src.modules.tasks.service import TasksService

TaskStatus = Literal[
    "pending",
    "in_progress",
    "awaiting_approval",
    "completed",
    "paused",
    "failed",
]

#: The maximum number of tasks in one stateless list.
MAX_TASKS = 50


class TaskItem(BaseModel):
    """One task in the stateless list mode."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64, description="Task identifier.")
    title: str = Field(..., min_length=1, max_length=500, description="Task text.")
    status: TaskStatus = Field(default="pending", description="Task state.")


class ManageTasksArgs(BaseModel):
    """Arguments for the ``manage_tasks`` tool."""

    model_config = ConfigDict(extra="forbid")

    operation: Literal["list", "create", "update", "delete"] = Field(
        ...,
        description="The operation to apply to the task list.",
    )
    tasks: list[TaskItem] = Field(
        default_factory=list,
        max_length=MAX_TASKS,
        description="Optional stateless task list (legacy mode when no persistent user context exists).",
    )
    task_id: str | None = Field(
        default=None,
        max_length=64,
        description="Target task UUID (or stateless id) for update and delete.",
    )
    title: str | None = Field(
        default=None,
        max_length=500,
        description="Task text for create, or the new text for update.",
    )
    status: TaskStatus | None = Field(
        default=None,
        description="New state for create/update.",
    )
    assignee: Literal["user", "vigil"] = Field(
        default="user",
        description="Owner of the task: 'user' (For You) or 'vigil' (For Vigil autonomous task).",
    )
    notes: str | None = Field(
        default=None,
        max_length=10000,
        description="Optional markdown notes or context.",
    )
    due_at: datetime | None = Field(
        default=None,
        description="Optional ISO-8601 deadline for For You tasks.",
    )
    scheduled_at: datetime | None = Field(
        default=None,
        description="Optional ISO-8601 next run timestamp for For Vigil tasks.",
    )
    recurrence_rule: str | None = Field(
        default=None,
        max_length=128,
        description="Optional 5-field cron expression (e.g. '0 8 * * 1-5') or @daily/@hourly.",
    )
    instruction: str | None = Field(
        default=None,
        max_length=12000,
        description="Exact execution prompt for For Vigil tasks.",
    )
    done_criteria: str | None = Field(
        default=None,
        max_length=2000,
        description="Verifiable completion criteria checked before marking completed.",
    )
    approval_policy: Literal["require_approval", "pre_approved", "none"] = Field(
        default="require_approval",
        description="Approval policy for For Vigil tasks.",
    )

    @model_validator(mode="after")
    def _check_operation_fields(self) -> "ManageTasksArgs":
        """Reject a call that lacks the fields of its operation."""
        if self.operation == "create" and not self.title:
            raise ValueError("create needs title")
        if self.operation in ("update", "delete") and not self.task_id:
            raise ValueError(f"{self.operation} needs task_id")
        if (
            self.operation == "update"
            and self.title is None
            and self.status is None
            and self.notes is None
            and self.due_at is None
            and self.scheduled_at is None
            and self.recurrence_rule is None
            and self.instruction is None
            and self.done_criteria is None
        ):
            raise ValueError("update needs at least one field to modify")
        return self


def _next_id(tasks: list[TaskItem]) -> str:
    """Return an unused stateless task identifier."""
    used = {task.id for task in tasks}
    index = len(tasks) + 1
    while f"task-{index}" in used:
        index += 1
    return f"task-{index}"


def _as_content(tasks: list[TaskItem]) -> dict[str, object]:
    """Return the stateless task list as tool content."""
    return {"tasks": [task.model_dump() for task in tasks], "count": len(tasks)}


def _dto_to_dict(task: TaskDTO) -> dict[str, object]:
    return {
        "id": str(task.id),
        "assignee": task.assignee,
        "title": task.title,
        "notes": task.notes,
        "status": task.status,
        "due_at": task.due_at.isoformat() if task.due_at else None,
        "scheduled_at": task.scheduled_at.isoformat() if task.scheduled_at else None,
        "next_run_at": task.next_run_at.isoformat() if task.next_run_at else None,
        "recurrence_rule": task.recurrence_rule,
        "instruction": task.instruction,
        "done_criteria": task.done_criteria,
        "approval_policy": task.approval_policy,
    }


async def _run_persistent(args: ManageTasksArgs, context: ToolContext) -> ToolResult:
    assert context.user_id is not None
    service = TasksService(session=context.session, settings=get_settings())
    try:
        if args.operation == "list":
            assignee_filter = (
                args.assignee if "assignee" in args.model_fields_set else None
            )
            rows = await service.list_tasks(context.user_id, assignee=assignee_filter)
            serialized = [_dto_to_dict(row) for row in rows]
            return ToolResult.success({"tasks": serialized, "count": len(serialized)})

        if args.operation == "create":
            instruction = args.instruction
            if args.assignee == "vigil" and not (instruction and instruction.strip()):
                instruction = args.title
            created = await service.create_task(
                TaskCreateDTO(
                    user_id=context.user_id,
                    assignee=args.assignee,
                    title=args.title or "",
                    notes=args.notes,
                    status=args.status or "pending",
                    due_at=args.due_at,
                    scheduled_at=args.scheduled_at,
                    recurrence_rule=args.recurrence_rule,
                    instruction=instruction,
                    done_criteria=args.done_criteria,
                    approval_policy=args.approval_policy,
                )
            )
            return ToolResult.success({"task": _dto_to_dict(created)})

        try:
            task_uuid = UUID(str(args.task_id))
        except ValueError:
            return ToolResult.failure(f"invalid task_id UUID: {args.task_id!r}")

        if args.operation == "delete":
            deleted = await service.delete_task(task_uuid, context.user_id)
            if not deleted:
                return ToolResult.failure(f"task not found: {args.task_id!r}")
            return ToolResult.success({"deleted": True, "task_id": str(task_uuid)})

        updated = await service.update_task(
            task_uuid,
            context.user_id,
            TaskUpdateDTO(
                title=args.title,
                notes=args.notes,
                status=args.status,
                due_at=args.due_at,
                scheduled_at=args.scheduled_at,
                recurrence_rule=args.recurrence_rule,
                instruction=args.instruction,
                done_criteria=args.done_criteria,
                approval_policy=args.approval_policy
                if "approval_policy" in args.model_fields_set
                else None,
            ),
        )
        if updated is None:
            return ToolResult.failure(f"task not found: {args.task_id!r}")
        return ToolResult.success({"task": _dto_to_dict(updated)})
    except AppException as exc:
        return ToolResult.failure(str(exc))


async def manage_tasks(args: ManageTasksArgs, context: ToolContext) -> ToolResult:
    """Apply one operation to persistent Postgres tasks or a supplied stateless list."""
    if context.user_id is not None and not args.tasks:
        return await _run_persistent(args, context)

    tasks = list(args.tasks)

    if args.operation == "list":
        return ToolResult.success(_as_content(tasks))

    if args.operation == "create":
        identifier = args.task_id or _next_id(tasks)
        if any(task.id == identifier for task in tasks):
            return ToolResult.failure(f"task id already exists: {identifier!r}")
        if len(tasks) >= MAX_TASKS:
            return ToolResult.failure(f"the task list is full: {MAX_TASKS} tasks")
        tasks.append(
            TaskItem(
                id=identifier,
                title=args.title or "",
                status=args.status or "pending",
            )
        )
        return ToolResult.success(_as_content(tasks))

    index = next((i for i, task in enumerate(tasks) if task.id == args.task_id), None)
    if index is None:
        return ToolResult.failure(f"task not found: {args.task_id!r}")

    if args.operation == "delete":
        tasks.pop(index)
        return ToolResult.success(_as_content(tasks))

    updated = tasks[index].model_copy(
        update={
            "title": args.title if args.title is not None else tasks[index].title,
            "status": args.status if args.status is not None else tasks[index].status,
        }
    )
    tasks[index] = updated
    return ToolResult.success(_as_content(tasks))


PlanStepStatus = Literal["pending", "in_progress", "completed"]


class PlanStep(BaseModel):
    """One ordered step in an active run's live working checklist."""

    model_config = ConfigDict(extra="forbid")

    step: str = Field(..., min_length=1, max_length=240, description="Short imperative step title.")
    status: PlanStepStatus = Field(default="pending", description="Current step state.")


class UpdatePlanArgs(BaseModel):
    """Arguments for the ``update_plan`` live run checklist tool."""

    model_config = ConfigDict(extra="forbid")

    steps: list[PlanStep] = Field(
        ...,
        min_length=1,
        max_length=12,
        description="Full ordered checklist of 1 to 12 steps for the current multi-step turn.",
    )
    summary: str | None = Field(
        default=None,
        max_length=280,
        description="Optional 1-line summary of the current phase.",
    )


async def update_plan(args: UpdatePlanArgs, context: ToolContext) -> ToolResult:
    """Validate and emit an updated live working plan for the active run."""
    steps = [item.model_dump() for item in args.steps]
    completed = sum(1 for item in args.steps if item.status == "completed")
    in_progress = [item.step for item in args.steps if item.status == "in_progress"]
    return ToolResult.success(
        {
            "steps": steps,
            "summary": args.summary,
            "completed_count": completed,
            "total_count": len(steps),
            "active_step": in_progress[0] if in_progress else None,
        }
    )


TASK_TOOLS: tuple[Tool, ...] = (
    Tool.define(
        name="manage_tasks",
        description=(
            "List, create, update or delete persistent For You (user) and For Vigil "
            "(scheduled/recurring autonomous) tasks in PostgreSQL."
        ),
        level="local",
        args_model=ManageTasksArgs,
        handler=manage_tasks,
    ),
    Tool.define(
        name="update_plan",
        description=(
            "Create or update a live 1-to-12 step working checklist (pending/in_progress/completed) "
            "for multi-step work inside the current run. Streams live progress to the user without pausing."
        ),
        level="local",
        args_model=UpdatePlanArgs,
        handler=update_plan,
    ),
)


__all__ = [
    "MAX_TASKS",
    "TASK_TOOLS",
    "ManageTasksArgs",
    "PlanStep",
    "PlanStepStatus",
    "TaskItem",
    "TaskStatus",
    "UpdatePlanArgs",
    "manage_tasks",
    "update_plan",
]
