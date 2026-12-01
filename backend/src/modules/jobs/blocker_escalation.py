"""Phase 4 blocker escalation engine with 7-day dedupe and dry-run/live modes."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.dependencies import get_notification_dispatcher
from src.integrations.repositories import (
    NotificationDispatcherProtocol,
    NotificationPayloadDTO,
)
from src.schemas.runtime import ApprovalModel, RunModel
from src.schemas.system import AuditLogModel
from src.schemas.tasks import TaskModel

ACTION_BLOCKER_ESCALATION_DRY_RUN = "blocker_escalation_dry_run"
ACTION_BLOCKER_ESCALATION_SENT = "blocker_escalation_sent"
ESCALATION_DEDUPE_WINDOW = timedelta(days=7)


def _utc_now(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now(timezone.utc)
    if current.tzinfo is None:
        return current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc)


@dataclass(frozen=True)
class EscalationCandidate:
    """One stalled blocker eligible for user escalation."""

    kind: str  # "approval", "ask_user", "task"
    dedupe_key: str
    summary_line: str
    run_id: UUID | None = None
    approval_id: UUID | None = None
    task_id: UUID | None = None
    approval_nonce: str | None = None
    nonce_expires_at: datetime | None = None


@dataclass(frozen=True)
class BlockerEscalationResult:
    """Outcome summary from one blocker escalation evaluation pass."""

    mode: str
    scanned_count: int = 0
    escalated: list[str] = field(default_factory=list)
    skipped_dedupe: list[str] = field(default_factory=list)


async def _was_escalated_recently(
    session: AsyncSession,
    dedupe_key: str,
    *,
    now: datetime,
) -> bool:
    cutoff = now - ESCALATION_DEDUPE_WINDOW
    row = (
        await session.execute(
            select(AuditLogModel.id)
            .where(
                AuditLogModel.subject == dedupe_key,
                AuditLogModel.action.in_(
                    (ACTION_BLOCKER_ESCALATION_DRY_RUN, ACTION_BLOCKER_ESCALATION_SENT)
                ),
                AuditLogModel.created_at >= cutoff,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    return row is not None


async def evaluate_and_escalate_blockers(
    *,
    session: AsyncSession | None,
    settings: Settings,
    user_id: UUID | None = None,
    now: datetime | None = None,
    dispatcher: NotificationDispatcherProtocol | None = None,
    mode_override: str | None = None,
    delay_seconds_override: int | None = None,
) -> BlockerEscalationResult:
    """Scan stalled approvals/questions/failed Vigil tasks and log or push 1-line alerts.

    Respects ``BLOCKER_ESCALATION_DELAY_SECONDS`` (default 600s), enforces a 7-day
    dedupe window per ``(run_id, approval_id)`` or task blocker, and honors
    ``BLOCKER_ESCALATION_MODE`` (``dry-run`` writes audit_log only; ``live`` also
    pushes via ntfy).
    """
    effective_mode = (mode_override or settings.BLOCKER_ESCALATION_MODE or "dry-run").lower()
    if mode_override is None and user_id is not None and isinstance(session, AsyncSession):
        try:
            from src.modules.settings.vault import KeyVaultService

            vault = KeyVaultService(session=session, settings=settings)
            vault_mode = await vault.get_secret(user_id, "BLOCKER_ESCALATION_MODE")
            if vault_mode is not None and vault_mode.strip().lower() in ("dry-run", "live"):
                effective_mode = vault_mode.strip().lower()
        except Exception:
            pass
    if effective_mode not in ("dry-run", "live"):
        effective_mode = "dry-run"
    if not isinstance(session, AsyncSession):
        return BlockerEscalationResult(mode=effective_mode)

    current = _utc_now(now)
    delay_seconds = (
        delay_seconds_override
        if delay_seconds_override is not None
        else settings.BLOCKER_ESCALATION_DELAY_SECONDS
    )
    cutoff = current - timedelta(seconds=max(1, delay_seconds))

    candidates: list[EscalationCandidate] = []

    # 1. Stalled pending approvals & unanswered ask_user prompts
    approval_stmt = (
        select(ApprovalModel, RunModel)
        .join(RunModel, RunModel.id == ApprovalModel.run_id)
        .where(
            ApprovalModel.status == "pending",
            ApprovalModel.created_at <= cutoff,
            RunModel.status == "awaiting_approval",
        )
        .order_by(ApprovalModel.created_at.asc())
        .limit(20)
    )
    if user_id is not None:
        approval_stmt = approval_stmt.where(
            (RunModel.user_id == user_id) | (RunModel.user_id.is_(None))
        )

    rows = (await session.execute(approval_stmt)).all()
    for approval, run in rows:
        is_ask = approval.tool_name == "ask_user"
        dedupe_key = f"run:{run.id}:approval:{approval.id}"
        elapsed_mins = max(1, int((current - _utc_now(approval.created_at)).total_seconds() // 60))
        summary = (
            f"Run {str(run.id)[:8]} awaiting your reply on ask_user ({elapsed_mins}m)."
            if is_ask
            else f"Run {str(run.id)[:8]} awaiting approval for {approval.tool_name} ({elapsed_mins}m)."
        )
        candidates.append(
            EscalationCandidate(
                kind="ask_user" if is_ask else "approval",
                dedupe_key=dedupe_key,
                summary_line=summary,
                run_id=run.id,
                approval_id=approval.id,
                approval_nonce=getattr(approval, "approval_nonce", None),
                nonce_expires_at=getattr(approval, "nonce_expires_at", None),
            )
        )

    # 2. Failed or stalled critical/blocked For Vigil tasks
    task_stmt = (
        select(TaskModel)
        .where(
            TaskModel.assignee == "vigil",
            TaskModel.status.in_(("awaiting_approval", "failed")),
            TaskModel.updated_at <= cutoff,
        )
        .order_by(TaskModel.updated_at.asc())
        .limit(10)
    )
    if user_id is not None:
        task_stmt = task_stmt.where(TaskModel.user_id == user_id)
    for task in (await session.execute(task_stmt)).scalars().all():
        dedupe_key = f"task:{task.id}:{task.status}"
        summary = f"For Vigil task '{task.title[:80]}' is {task.status}."
        candidates.append(
            EscalationCandidate(
                kind="task",
                dedupe_key=dedupe_key,
                summary_line=summary,
                run_id=task.last_run_id,
                task_id=task.id,
            )
        )

    if not candidates:
        return BlockerEscalationResult(mode=effective_mode, scanned_count=0)

    notify_dispatcher = dispatcher or (
        get_notification_dispatcher(settings) if effective_mode == "live" else None
    )
    escalated: list[str] = []
    skipped_dedupe: list[str] = []

    for item in candidates:
        if await _was_escalated_recently(session, item.dedupe_key, now=current):
            skipped_dedupe.append(item.dedupe_key)
            continue

        action = ACTION_BLOCKER_ESCALATION_DRY_RUN
        delivery_info: dict[str, Any] = {}
        if effective_mode == "live" and notify_dispatcher is not None:
            payload_data: dict[str, Any] = {
                "kind": item.kind,
                "priority": "high",
            }
            if item.run_id is not None:
                payload_data["run_id"] = str(item.run_id)
            if item.approval_id is not None:
                payload_data["approval_id"] = str(item.approval_id)
            if item.approval_nonce is not None:
                payload_data["nonce"] = item.approval_nonce
            if item.nonce_expires_at is not None:
                payload_data["nonce_expires_at"] = item.nonce_expires_at.isoformat()
            result = await notify_dispatcher.dispatch(
                NotificationPayloadDTO(
                    target=settings.NTFY_TOPIC or "vigil-notifications",
                    title="Vigil Blocker Escalation",
                    body=item.summary_line,
                    data=payload_data,
                )
            )
            action = ACTION_BLOCKER_ESCALATION_SENT
            delivery_info = {
                "delivered": result.success,
                "message_id": result.message_id,
                "error": result.error,
            }

        session.add(
            AuditLogModel(
                id=uuid4(),
                actor="system",
                action=action,
                subject=item.dedupe_key,
                details={
                    "mode": effective_mode,
                    "kind": item.kind,
                    "summary": item.summary_line,
                    "run_id": str(item.run_id) if item.run_id else None,
                    "approval_id": str(item.approval_id) if item.approval_id else None,
                    "task_id": str(item.task_id) if item.task_id else None,
                    **delivery_info,
                },
                created_at=current,
            )
        )
        escalated.append(item.dedupe_key)

    if escalated:
        await session.commit()

    return BlockerEscalationResult(
        mode=effective_mode,
        scanned_count=len(candidates),
        escalated=escalated,
        skipped_dedupe=skipped_dedupe,
    )
