"""Tasks domain service: persistent For You / For Vigil tasks, cron scheduling, and Honest Today View."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any, ClassVar
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import NotFoundError, ValidationError
from src.config.settings import Settings
from src.modules.jobs.repository import JobCreateDTO
from src.modules.jobs.service import JobsService
from src.modules.tasks.repository import (
    ProbeStateDTO,
    TaskCreateDTO,
    TaskDTO,
    TaskUpdateDTO,
    TodayPayloadDTO,
)
from src.schemas.tasks import (
    SystemHeartbeatModel,
    TASK_APPROVAL_POLICIES,
    TASK_ASSIGNEES,
    TASK_STATUSES,
    TaskModel,
)

_CRON_ALIASES: dict[str, str] = {
    "@hourly": "0 * * * *",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@weekly": "0 0 * * 0",
    "@monthly": "0 0 1 * *",
}


def _utc_now(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now(timezone.utc)
    if current.tzinfo is None:
        return current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc)


def _parse_cron_field(expr: str, minimum: int, maximum: int, *, normalize_sunday: bool = False) -> tuple[set[int], bool]:
    """Parse one 5-field cron component into a set of matching integers and wildcard flag."""
    raw = expr.strip()
    if not raw:
        raise ValidationError("Empty cron field")
    is_wildcard = raw == "*"
    values: set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            raise ValidationError(f"Invalid cron segment in {expr!r}")
        if "/" in part:
            base, step_str = part.split("/", 1)
            if not step_str.isdigit() or int(step_str) <= 0:
                raise ValidationError(f"Invalid cron step {part!r}")
            step = int(step_str)
        else:
            base, step = part, 1

        if base == "*":
            start, end = minimum, maximum
        elif "-" in base:
            lo_s, hi_s = base.split("-", 1)
            if not (lo_s.isdigit() and hi_s.isdigit()):
                raise ValidationError(f"Invalid cron range {part!r}")
            start, end = int(lo_s), int(hi_s)
            if start > end or start < minimum or end > maximum:
                raise ValidationError(f"Cron range out of bounds {part!r}")
        else:
            if not base.isdigit():
                raise ValidationError(f"Invalid cron value {part!r}")
            val = int(base)
            if val < minimum or val > maximum:
                raise ValidationError(f"Cron value out of bounds {part!r}")
            start, end = val, val

        for num in range(start, end + 1, step):
            values.add(0 if (normalize_sunday and num == 7) else num)
    if not values:
        raise ValidationError(f"Cron field {expr!r} matched no values")
    return values, is_wildcard


def _parse_cron(rule: str) -> tuple[set[int], set[int], set[int], bool, set[int], set[int], bool]:
    normalized = _CRON_ALIASES.get(rule.strip().lower(), rule.strip())
    parts = normalized.split()
    if len(parts) != 5:
        raise ValidationError(
            f"Invalid recurrence_rule {rule!r}: expected 5 cron fields (e.g. '0 8 * * 1-5')"
        )
    minutes, _ = _parse_cron_field(parts[0], 0, 59)
    hours, _ = _parse_cron_field(parts[1], 0, 23)
    doms, dom_wild = _parse_cron_field(parts[2], 1, 31)
    months, _ = _parse_cron_field(parts[3], 1, 12)
    dows, dow_wild = _parse_cron_field(parts[4], 0, 7, normalize_sunday=True)
    return minutes, hours, doms, dom_wild, months, dows, dow_wild


def validate_recurrence_rule(rule: str | None) -> str | None:
    """Validate and normalize a cron recurrence rule, returning None when unset."""
    if rule is None:
        return None
    cleaned = rule.strip()
    if not cleaned:
        return None
    _parse_cron(cleaned)
    return cleaned


def compute_next_run_at(rule: str, *, after: datetime | None = None) -> datetime:
    """Compute the next UTC occurrence strictly after ``after`` for a 5-field cron rule."""
    minutes, hours, doms, dom_wild, months, dows, dow_wild = _parse_cron(rule)
    base = _utc_now(after).replace(second=0, microsecond=0) + timedelta(minutes=1)
    limit = base + timedelta(days=366)
    cursor = base
    while cursor <= limit:
        if cursor.month not in months:
            # Advance to start of next day/month cleanly
            cursor = (cursor + timedelta(days=1)).replace(hour=0, minute=0)
            continue
        # Python weekday(): Mon=0..Sun=6 -> cron dow: Sun=0, Mon=1..Sat=6
        cron_dow = (cursor.weekday() + 1) % 7
        dom_match = cursor.day in doms
        dow_match = cron_dow in dows
        if dom_wild and dow_wild:
            day_ok = True
        elif dom_wild:
            day_ok = dow_match
        elif dow_wild:
            day_ok = dom_match
        else:
            day_ok = dom_match or dow_match
        if not day_ok:
            cursor = (cursor + timedelta(days=1)).replace(hour=0, minute=0)
            continue
        if cursor.hour not in hours:
            cursor = (cursor + timedelta(hours=1)).replace(minute=0)
            continue
        if cursor.minute not in minutes:
            cursor = cursor + timedelta(minutes=1)
            continue
        return cursor
    raise ValidationError(f"Cron expression {rule!r} has no occurrence within 366 days")


class TasksService:
    """Persistent task manager and Honest Today View aggregator."""

    _tasks: ClassVar[dict[UUID, TaskDTO]] = {}

    def __init__(self, session: AsyncSession | None, settings: Settings) -> None:
        self.session = session
        self.settings = settings

    def _is_db_session_active(self) -> bool:
        return isinstance(self.session, AsyncSession)

    @staticmethod
    def _to_dto(row: TaskModel) -> TaskDTO:
        return TaskDTO(
            id=row.id,
            user_id=row.user_id,
            assignee=row.assignee,
            title=row.title,
            notes=row.notes,
            status=row.status,
            due_at=row.due_at,
            scheduled_at=row.scheduled_at,
            recurrence_rule=row.recurrence_rule,
            instruction=row.instruction,
            done_criteria=row.done_criteria,
            approval_policy=row.approval_policy,
            last_run_id=row.last_run_id,
            next_run_at=row.next_run_at,
            created_at=row.created_at,
            updated_at=row.updated_at,
        )

    @staticmethod
    def _validate_fields(
        *,
        assignee: str,
        status: str,
        approval_policy: str,
        title: str,
        instruction: str | None,
        recurrence_rule: str | None,
    ) -> str | None:
        if assignee not in TASK_ASSIGNEES:
            raise ValidationError(f"Invalid assignee {assignee!r}")
        if status not in TASK_STATUSES:
            raise ValidationError(f"Invalid task status {status!r}")
        if approval_policy not in TASK_APPROVAL_POLICIES:
            raise ValidationError(f"Invalid approval_policy {approval_policy!r}")
        if not title.strip():
            raise ValidationError("Task title must not be blank")
        if assignee == "vigil" and not (instruction and instruction.strip()):
            raise ValidationError("For Vigil tasks require a non-empty instruction")
        from src.modules.tasks.validator import validate_task_policy

        validate_task_policy(
            assignee=assignee,
            title=title,
            instruction=instruction,
            approval_policy=approval_policy,
        )
        return validate_recurrence_rule(recurrence_rule)

    async def list_tasks(
        self,
        user_id: UUID,
        *,
        assignee: str | None = None,
        status: str | None = None,
        limit: int = 100,
    ) -> list[TaskDTO]:
        if assignee is not None and assignee not in TASK_ASSIGNEES:
            raise ValidationError(f"Invalid assignee {assignee!r}")
        if status is not None and status not in TASK_STATUSES:
            raise ValidationError(f"Invalid task status {status!r}")

        if self._is_db_session_active():
            assert self.session is not None
            stmt = select(TaskModel).where(TaskModel.user_id == user_id)
            if assignee is not None:
                stmt = stmt.where(TaskModel.assignee == assignee)
            if status is not None:
                stmt = stmt.where(TaskModel.status == status)
            stmt = stmt.order_by(
                TaskModel.due_at.asc().nulls_last(),
                TaskModel.next_run_at.asc().nulls_last(),
                TaskModel.created_at.desc(),
            ).limit(limit)
            rows = (await self.session.execute(stmt)).scalars().all()
            return [self._to_dto(r) for r in rows]

        items = [t for t in self._tasks.values() if t.user_id == user_id]
        if assignee is not None:
            items = [t for t in items if t.assignee == assignee]
        if status is not None:
            items = [t for t in items if t.status == status]
        items.sort(key=lambda t: t.created_at, reverse=True)
        return items[:limit]

    async def get_task(self, task_id: UUID) -> TaskDTO | None:
        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskModel, task_id)
            return None if row is None else self._to_dto(row)
        return self._tasks.get(task_id)

    async def get_owned_task(self, task_id: UUID, user_id: UUID) -> TaskDTO | None:
        task = await self.get_task(task_id)
        if task is None or task.user_id != user_id:
            return None
        return task

    async def create_task(self, data: TaskCreateDTO) -> TaskDTO:
        cleaned_rule = self._validate_fields(
            assignee=data.assignee,
            status=data.status,
            approval_policy=data.approval_policy,
            title=data.title,
            instruction=data.instruction,
            recurrence_rule=data.recurrence_rule,
        )
        now = _utc_now()
        next_run_at = data.next_run_at
        if data.assignee == "vigil" and next_run_at is None:
            if data.scheduled_at is not None:
                next_run_at = _utc_now(data.scheduled_at)
            elif cleaned_rule is not None:
                next_run_at = compute_next_run_at(cleaned_rule, after=now)

        task_id = uuid4()
        if self._is_db_session_active():
            assert self.session is not None
            model = TaskModel(
                id=task_id,
                user_id=data.user_id,
                assignee=data.assignee,
                title=data.title.strip(),
                notes=data.notes,
                status=data.status,
                due_at=data.due_at,
                scheduled_at=data.scheduled_at,
                recurrence_rule=cleaned_rule,
                instruction=data.instruction.strip() if data.instruction else None,
                done_criteria=data.done_criteria,
                approval_policy=data.approval_policy,
                last_run_id=None,
                next_run_at=next_run_at,
                created_at=now,
                updated_at=now,
            )
            self.session.add(model)
            await self.session.flush()
            return self._to_dto(model)

        dto = TaskDTO(
            id=task_id,
            user_id=data.user_id,
            assignee=data.assignee,
            title=data.title.strip(),
            notes=data.notes,
            status=data.status,
            due_at=data.due_at,
            scheduled_at=data.scheduled_at,
            recurrence_rule=cleaned_rule,
            instruction=data.instruction.strip() if data.instruction else None,
            done_criteria=data.done_criteria,
            approval_policy=data.approval_policy,
            last_run_id=None,
            next_run_at=next_run_at,
            created_at=now,
            updated_at=now,
        )
        self._tasks[task_id] = dto
        return dto

    async def update_task(
        self, task_id: UUID, user_id: UUID, data: TaskUpdateDTO
    ) -> TaskDTO | None:
        existing = await self.get_owned_task(task_id, user_id)
        if existing is None:
            return None

        assignee = data.assignee if data.assignee is not None else existing.assignee
        title = data.title.strip() if data.title is not None else existing.title
        notes = data.notes if data.notes is not None else existing.notes
        status = data.status if data.status is not None else existing.status
        instruction = (
            data.instruction.strip()
            if data.instruction is not None
            else existing.instruction
        )
        done_criteria = (
            data.done_criteria if data.done_criteria is not None else existing.done_criteria
        )
        approval_policy = (
            data.approval_policy
            if data.approval_policy is not None
            else existing.approval_policy
        )
        due_at = None if data.clear_due_at else (
            data.due_at if data.due_at is not None else existing.due_at
        )
        scheduled_at = None if data.clear_scheduled_at else (
            data.scheduled_at
            if data.scheduled_at is not None
            else existing.scheduled_at
        )
        raw_rule = None if data.clear_recurrence_rule else (
            data.recurrence_rule
            if data.recurrence_rule is not None
            else existing.recurrence_rule
        )

        cleaned_rule = self._validate_fields(
            assignee=assignee,
            status=status,
            approval_policy=approval_policy,
            title=title,
            instruction=instruction,
            recurrence_rule=raw_rule,
        )

        now = _utc_now()
        if data.clear_next_run_at:
            next_run_at = None
        elif data.next_run_at is not None:
            next_run_at = _utc_now(data.next_run_at)
        elif data.recurrence_rule is not None and cleaned_rule is not None:
            next_run_at = compute_next_run_at(cleaned_rule, after=now)
        elif data.scheduled_at is not None:
            next_run_at = _utc_now(data.scheduled_at)
        else:
            next_run_at = existing.next_run_at

        last_run_id = (
            data.last_run_id if data.last_run_id is not None else existing.last_run_id
        )

        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskModel, task_id)
            if row is None or row.user_id != user_id:
                return None
            row.assignee = assignee
            row.title = title
            row.notes = notes
            row.status = status
            row.due_at = due_at
            row.scheduled_at = scheduled_at
            row.recurrence_rule = cleaned_rule
            row.instruction = instruction
            row.done_criteria = done_criteria
            row.approval_policy = approval_policy
            row.last_run_id = last_run_id
            row.next_run_at = next_run_at
            row.updated_at = now
            await self.session.flush()
            return self._to_dto(row)

        updated = replace(
            existing,
            assignee=assignee,
            title=title,
            notes=notes,
            status=status,
            due_at=due_at,
            scheduled_at=scheduled_at,
            recurrence_rule=cleaned_rule,
            instruction=instruction,
            done_criteria=done_criteria,
            approval_policy=approval_policy,
            last_run_id=last_run_id,
            next_run_at=next_run_at,
            updated_at=now,
        )
        self._tasks[task_id] = updated
        return updated

    async def delete_task(self, task_id: UUID, user_id: UUID) -> bool:
        existing = await self.get_owned_task(task_id, user_id)
        if existing is None:
            return False
        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskModel, task_id)
            if row is None or row.user_id != user_id:
                return False
            await self.session.delete(row)
            await self.session.flush()
            return True
        return self._tasks.pop(task_id, None) is not None

    async def run_now(self, task_id: UUID, user_id: UUID) -> TaskDTO:
        task = await self.get_owned_task(task_id, user_id)
        if task is None:
            raise NotFoundError(f"Task {task_id} not found")
        if task.assignee != "vigil":
            raise ValidationError("Only For Vigil tasks can be executed autonomously")

        now = _utc_now()
        jobs_service = JobsService(session=self.session, settings=self.settings)
        already_queued = await jobs_service.has_active_job(
            job_type="execute_vigil_task",
            payload_key="task_id",
            payload_value=str(task.id),
        )
        enqueued_job = None
        if not already_queued:
            enqueued_job = await jobs_service.enqueue(
                JobCreateDTO(
                    type="execute_vigil_task",
                    payload={"task_id": str(task.id), "user_id": str(user_id)},
                )
            )
        next_run = (
            compute_next_run_at(task.recurrence_rule, after=now)
            if task.recurrence_rule
            else task.next_run_at
        )
        updated = await self.update_task(
            task.id,
            user_id,
            TaskUpdateDTO(status="in_progress", next_run_at=next_run),
        )
        assert updated is not None
        if self._is_db_session_active() and self.session is not None:
            await self.session.commit()
            if enqueued_job is not None:
                from src.modules.jobs.inline_runner import (
                    should_dispatch_inline,
                    spawn_inline_job,
                )

                if should_dispatch_inline(self.settings):
                    spawn_inline_job(enqueued_job.id, self.settings)
                else:
                    from src.integrations.worker_wake import wake_worker_now

                    await wake_worker_now()
        return updated

    async def list_due_vigil_tasks(
        self, *, now: datetime | None = None, limit: int = 25
    ) -> list[TaskDTO]:
        """Return active For Vigil tasks whose next_run_at <= now."""
        current = _utc_now(now)
        if self._is_db_session_active():
            assert self.session is not None
            stmt = (
                select(TaskModel)
                .where(
                    TaskModel.assignee == "vigil",
                    TaskModel.status == "pending",
                    TaskModel.next_run_at.is_not(None),
                    TaskModel.next_run_at <= current,
                )
                .order_by(TaskModel.next_run_at.asc())
                .limit(limit)
            )
            rows = (await self.session.execute(stmt)).scalars().all()
            return [self._to_dto(r) for r in rows]

        due = [
            t
            for t in self._tasks.values()
            if t.assignee == "vigil"
            and t.status == "pending"
            and t.next_run_at is not None
            and _utc_now(t.next_run_at) <= current
        ]
        due.sort(key=lambda t: _utc_now(t.next_run_at))
        return due[:limit]

    async def build_today_payload(
        self, user_id: UUID, *, now: datetime | None = None
    ) -> TodayPayloadDTO:
        """Assemble the 4 fail-soft Today View probes without fabricating empty state."""
        current = _utc_now(now)
        for_you = await self._probe_for_you(user_id, current)
        for_vigil = await self._probe_for_vigil(user_id, current)
        blockers = await self._probe_blockers(user_id, current)
        rec_item, rec_status = await self._probe_recommended_move(user_id)
        return TodayPayloadDTO(
            generated_at=current,
            for_you=for_you,
            for_vigil=for_vigil,
            blockers=blockers,
            recommended_move=rec_item,
            recommended_move_status=rec_status,
        )

    @staticmethod
    def _serialize_task(task: TaskDTO) -> dict[str, Any]:
        return {
            "id": str(task.id),
            "assignee": task.assignee,
            "title": task.title,
            "status": task.status,
            "due_at": task.due_at.isoformat() if task.due_at else None,
            "scheduled_at": task.scheduled_at.isoformat() if task.scheduled_at else None,
            "next_run_at": task.next_run_at.isoformat() if task.next_run_at else None,
            "recurrence_rule": task.recurrence_rule,
            "approval_policy": task.approval_policy,
        }

    async def _probe_for_you(self, user_id: UUID, now: datetime) -> ProbeStateDTO:
        try:
            tasks = await self.list_tasks(user_id, assignee="user", limit=100)
            active = [t for t in tasks if t.status not in ("completed",)]
            calendar_status = "unconfigured"
            calendar_events: list[dict[str, Any]] = []
            if self._is_db_session_active():
                assert self.session is not None
                from src.schemas.connectors import ConnectedAccountModel, ConnectorItemModel

                cal_accounts = (
                    await self.session.execute(
                        select(ConnectedAccountModel.id).where(
                            ConnectedAccountModel.user_id == user_id,
                            ConnectedAccountModel.connector_id.in_(
                                ("google_calendar", "calendar")
                            ),
                            ConnectedAccountModel.status == "active",
                        )
                    )
                ).scalars().all()
                if cal_accounts:
                    calendar_status = "ok"
                    horizon = now + timedelta(hours=24)
                    ev_rows = (
                        await self.session.execute(
                            select(ConnectorItemModel)
                            .where(
                                ConnectorItemModel.connector_account_id.in_(cal_accounts),
                                ConnectorItemModel.received_at >= now - timedelta(minutes=30),
                                ConnectorItemModel.received_at <= horizon,
                            )
                            .order_by(ConnectorItemModel.received_at.asc())
                            .limit(10)
                        )
                    ).scalars().all()
                    calendar_events = [
                        {
                            "id": str(ev.id),
                            "title": ev.title or ev.subject,
                            "starts_at": (ev.occurred_at or ev.received_at).isoformat(),
                        }
                        for ev in ev_rows
                    ]

            return ProbeStateDTO(
                status="ok",
                items=[self._serialize_task(t) for t in active],
                meta={
                    "calendar_status": calendar_status,
                    "calendar_events": calendar_events,
                    "total_open": len(active),
                },
            )
        except Exception as exc:  # noqa: BLE001
            return ProbeStateDTO(status="error", error=str(exc))

    async def _probe_for_vigil(self, user_id: UUID, now: datetime) -> ProbeStateDTO:
        try:
            from src.modules.jobs.heartbeat_tick import evaluate_heartbeat_status

            tasks = await self.list_tasks(user_id, assignee="vigil", limit=100)
            heartbeats: list[dict[str, Any]] = []
            if self._is_db_session_active():
                assert self.session is not None
                hb_rows = (
                    await self.session.execute(
                        select(SystemHeartbeatModel).order_by(SystemHeartbeatModel.source.asc())
                    )
                ).scalars().all()
                for hb in hb_rows:
                    computed = evaluate_heartbeat_status(
                        last_beat_at=hb.last_beat_at,
                        interval_seconds=hb.interval_seconds,
                        last_error=hb.last_error,
                        now=now,
                    )
                    heartbeats.append(
                        {
                            "source": hb.source,
                            "status": computed,
                            "last_beat_at": hb.last_beat_at.isoformat()
                            if hb.last_beat_at
                            else None,
                            "interval_seconds": hb.interval_seconds,
                            "last_error": hb.last_error,
                        }
                    )

            return ProbeStateDTO(
                status="ok",
                items=[self._serialize_task(t) for t in tasks],
                meta={
                    "heartbeats": heartbeats,
                    "active_count": sum(
                        1 for t in tasks if t.status in ("pending", "in_progress")
                    ),
                },
            )
        except Exception as exc:  # noqa: BLE001
            return ProbeStateDTO(status="error", error=str(exc))

    async def _probe_blockers(self, user_id: UUID, now: datetime) -> ProbeStateDTO:
        try:
            from src.modules.jobs.heartbeat_tick import evaluate_heartbeat_status

            items: list[dict[str, Any]] = []
            tasks = await self.list_tasks(user_id, limit=100)
            for t in tasks:
                if t.status in ("awaiting_approval", "failed"):
                    items.append(
                        {
                            "kind": "task",
                            "id": str(t.id),
                            "title": t.title,
                            "status": t.status,
                            "assignee": t.assignee,
                        }
                    )

            if self._is_db_session_active():
                assert self.session is not None
                from src.schemas.runtime import ApprovalModel, RunModel

                approvals = (
                    await self.session.execute(
                        select(
                            ApprovalModel.id,
                            ApprovalModel.run_id,
                            ApprovalModel.tool_name,
                            ApprovalModel.created_at,
                        )
                        .join(RunModel, RunModel.id == ApprovalModel.run_id)
                        .where(
                            ApprovalModel.status == "pending",
                            (RunModel.user_id == user_id) | (RunModel.user_id.is_(None)),
                        )
                        .order_by(ApprovalModel.created_at.desc())
                        .limit(20)
                    )
                ).all()
                for app in approvals:
                    items.append(
                        {
                            "kind": "approval",
                            "id": str(app.id),
                            "run_id": str(app.run_id),
                            "title": f"Approval required: {app.tool_name}",
                            "status": "pending",
                            "created_at": app.created_at.isoformat(),
                        }
                    )

                hb_rows = (
                    await self.session.execute(select(SystemHeartbeatModel))
                ).scalars().all()
                for hb in hb_rows:
                    computed = evaluate_heartbeat_status(
                        last_beat_at=hb.last_beat_at,
                        interval_seconds=hb.interval_seconds,
                        last_error=hb.last_error,
                        now=now,
                    )
                    if computed in ("stale", "failing"):
                        items.append(
                            {
                                "kind": "heartbeat",
                                "id": hb.source,
                                "title": f"Poller {hb.source} is {computed}",
                                "status": computed,
                                "last_error": hb.last_error,
                            }
                        )

            return ProbeStateDTO(
                status="ok",
                items=items,
                meta={"count": len(items)},
            )
        except Exception as exc:  # noqa: BLE001
            return ProbeStateDTO(status="error", error=str(exc))

    async def _probe_recommended_move(
        self, user_id: UUID
    ) -> tuple[dict[str, Any] | None, str]:
        try:
            from src.modules.tasks.recommender import TaskRecommenderService

            recommender = TaskRecommenderService(session=self.session, settings=self.settings)
            pending = await recommender.list_recommendations(user_id, status="pending", limit=1)
            if not pending:
                return None, "unconfigured"
            rec = pending[0]
            return (
                {
                    "id": str(rec.id),
                    "assignee": rec.assignee,
                    "title": rec.title,
                    "rationale": rec.rationale,
                    "evidence_quote": rec.evidence_quote,
                    "source_kind": rec.source_kind,
                    "proposed_instruction": rec.proposed_instruction,
                    "proposed_recurrence_rule": rec.proposed_recurrence_rule,
                    "created_at": rec.created_at.isoformat(),
                },
                "ok",
            )
        except Exception:  # noqa: BLE001
            return None, "error"

    async def list_recommendations(
        self, user_id: UUID, *, status: str | None = "pending", limit: int = 20
    ) -> list[Any]:
        from src.modules.tasks.recommender import TaskRecommenderService

        recommender = TaskRecommenderService(session=self.session, settings=self.settings)
        return await recommender.list_recommendations(user_id, status=status, limit=limit)

    async def generate_recommendations(
        self,
        user_id: UUID,
        *,
        llm_client: Any | None = None,
        force: bool = False,
    ) -> Any:
        from src.dependencies import get_llm_client
        from src.modules.tasks.recommender import TaskRecommenderService

        client = llm_client or get_llm_client(self.settings)
        recommender = TaskRecommenderService(
            session=self.session, settings=self.settings, llm_client=client
        )
        return await recommender.generate_recommendations(user_id, force=force)

    async def accept_recommendation(
        self,
        rec_id: UUID,
        user_id: UUID,
        *,
        assignee_override: str | None = None,
        run_now: bool = False,
    ) -> TaskDTO | None:
        from src.config.exceptions import ConflictError
        from src.modules.tasks.recommender import TaskRecommenderService

        recommender = TaskRecommenderService(session=self.session, settings=self.settings)
        rec = await recommender.get_recommendation(rec_id, user_id)
        if rec is None:
            return None
        if rec.status != "pending":
            raise ConflictError(f"Recommendation {rec_id} is already {rec.status}")

        target_assignee = assignee_override if assignee_override in TASK_ASSIGNEES else rec.assignee
        effective_instruction = rec.proposed_instruction
        if target_assignee == "vigil" and not (effective_instruction and effective_instruction.strip()):
            effective_instruction = f"{rec.title}\n\nContext: {rec.rationale}"

        task = await self.create_task(
            TaskCreateDTO(
                user_id=user_id,
                assignee=target_assignee,
                title=rec.title,
                notes=f"Accepted recommendation ({rec.source_kind}): {rec.rationale}",
                instruction=effective_instruction,
                recurrence_rule=rec.proposed_recurrence_rule,
                due_at=rec.proposed_due_at,
                approval_policy="require_approval",
            )
        )
        await recommender.mark_accepted(rec_id, user_id, task_id=task.id)
        if run_now and target_assignee == "vigil":
            task = await self.run_now(task.id, user_id)
        return task

    async def send_task_to_chat(self, task_id: UUID, user_id: UUID) -> dict[str, Any]:
        """Inject a compressed provenance summary of a Vigil task run into primary chat."""
        task = await self.get_owned_task(task_id, user_id)
        if task is None:
            raise NotFoundError(f"Task {task_id} not found")

        run_status = task.status
        final_output = ""
        docs_summary: list[str] = []

        if self._is_db_session_active() and task.last_run_id is not None:
            assert self.session is not None
            from src.schemas.runtime import ArtifactModel, MessageModel, RunModel

            run_row = await self.session.get(RunModel, task.last_run_id)
            if run_row is not None:
                run_status = run_row.status

            msg_rows = (
                await self.session.execute(
                    select(MessageModel)
                    .where(
                        MessageModel.run_id == task.last_run_id,
                        MessageModel.role == "assistant",
                    )
                    .order_by(MessageModel.created_at.desc())
                    .limit(10)
                )
            ).scalars().all()
            for row in msg_rows:
                if row.content and row.content.strip():
                    final_output = row.content.strip()
                    break

            art_rows = (
                await self.session.execute(
                    select(ArtifactModel)
                    .where(ArtifactModel.run_id == task.last_run_id)
                    .order_by(ArtifactModel.created_at.asc())
                )
            ).scalars().all()
            docs_summary = [a.path.rsplit("/", 1)[-1] for a in art_rows if a.path]

        if not final_output:
            if task.status == "in_progress":
                final_output = "This autonomous job is currently running in isolation. Inspect live steps on the Tasks page or steer it directly."
            else:
                final_output = task.instruction or task.notes or "No assistant output has been produced yet."

        bounded_body = final_output[:3200].rstrip()
        if len(final_output) > 3200:
            bounded_body += "\n[... truncated; full run journal stored separately ...]"

        header = (
            f"[TASK RUN SUMMARY | title={task.title} | task_id={task.id} | "
            f"status={run_status}"
            + (f" | run_id={task.last_run_id}" if task.last_run_id else "")
            + "]"
        )
        lines = [header]
        if docs_summary:
            lines.append("Documents: " + " | ".join(docs_summary))
        lines.append(bounded_body)
        summary_text = "\n".join(lines)

        session_id = uuid4()
        message_id = uuid4()
        if self._is_db_session_active():
            assert self.session is not None
            from src.modules.chat.service import ChatService
            from src.schemas.runtime import MessageModel

            chat_svc = ChatService(session=self.session, settings=self.settings)
            primary = await chat_svc.get_or_create_primary_session(user_id)
            session_id = primary.session_id
            msg = MessageModel(
                id=message_id,
                run_id=task.last_run_id,
                session_id=session_id,
                role="assistant",
                content=summary_text,
            )
            self.session.add(msg)
            await self.session.commit()

        return {
            "session_id": session_id,
            "message_id": message_id,
            "run_id": task.last_run_id,
            "summary": summary_text,
        }

    async def dismiss_recommendation(self, rec_id: UUID, user_id: UUID) -> Any | None:
        from src.config.exceptions import ConflictError
        from src.modules.tasks.recommender import TaskRecommenderService

        recommender = TaskRecommenderService(session=self.session, settings=self.settings)
        rec = await recommender.get_recommendation(rec_id, user_id)
        if rec is None:
            return None
        if rec.status != "pending":
            raise ConflictError(f"Recommendation {rec_id} is already {rec.status}")
        return await recommender.dismiss_recommendation(rec_id, user_id)
