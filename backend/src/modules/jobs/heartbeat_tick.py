"""Zero-token deterministic heartbeat pre-check and subsystem liveness watchdog."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import re
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.modules.jobs.repository import JobCreateDTO
from src.modules.jobs.service import JobsService
from src.schemas.tasks import SystemHeartbeatModel, TaskModel

#: Canonical recurring pollers registered at startup so silent failures surface as never_ran/stale.
EXPECTED_SOURCES: dict[str, int] = {
    "heartbeat-tick": 600,
    "gmail-poller": 120,
    "calendar-poller": 300,
    "task-scheduler": 600,
    "widget-sweeper": 60,
}

#: Secret patterns scrubbed from system_heartbeats.last_error.
_SECRET_RE = re.compile(
    r"(Bearer\s+[A-Za-z0-9._\-]+|sk-[A-Za-z0-9_\-]{10,}|ghp_[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{12,})"
)


def _utc_now(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now(timezone.utc)
    if current.tzinfo is None:
        return current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc)


def compute_stale_threshold(interval_seconds: int) -> int:
    """Port LifeOS VIGIL/Heartbeats.ts staleness threshold: max(300, 5*interval) capped at 26h."""
    if interval_seconds > 14400:
        return 93600
    return max(300, 5 * max(1, interval_seconds))


def evaluate_heartbeat_status(
    *,
    last_beat_at: datetime | None,
    interval_seconds: int,
    last_error: str | None,
    now: datetime | None = None,
) -> str:
    """Evaluate liveness status for one heartbeat source."""
    if last_error:
        return "failing"
    if last_beat_at is None:
        return "never_ran"
    current = _utc_now(now)
    beat = _utc_now(last_beat_at)
    elapsed = (current - beat).total_seconds()
    if elapsed > compute_stale_threshold(interval_seconds):
        return "stale"
    return "healthy"


def sanitize_heartbeat_error(error: str | None) -> str | None:
    """Scrub token-like substrings and truncate error text before storing in Postgres."""
    if not error:
        return None
    scrubbed = _SECRET_RE.sub("[REDACTED]", str(error))
    return scrubbed.strip()[:400] or None


@dataclass(frozen=True)
class HeartbeatFinding:
    """One deterministic finding emitted by the zero-token heartbeat tick."""

    kind: str
    title: str
    severity: str
    dedupe_key: str
    details: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class HeartbeatTickResult:
    """Structured output from one zero-token heartbeat pass."""

    wake_agent: bool
    findings: list[HeartbeatFinding] = field(default_factory=list)
    digest_items: list[HeartbeatFinding] = field(default_factory=list)
    enqueued_task_ids: list[UUID] = field(default_factory=list)
    escalated_blockers: list[str] = field(default_factory=list)


async def register_expected_heartbeats(session: AsyncSession | None) -> None:
    """Ensure every expected poller source exists in system_heartbeats."""
    if not isinstance(session, AsyncSession):
        return
    now = _utc_now()
    for source, interval in EXPECTED_SOURCES.items():
        existing = await session.get(SystemHeartbeatModel, source)
        if existing is None:
            session.add(
                SystemHeartbeatModel(
                    source=source,
                    last_beat_at=None,
                    interval_seconds=interval,
                    last_error=None,
                    status="never_ran",
                    updated_at=now,
                )
            )
    await session.flush()


async def record_heartbeat(
    session: AsyncSession | None,
    source: str,
    interval_seconds: int | None = None,
    *,
    error: str | None = None,
    now: datetime | None = None,
) -> None:
    """Atomically record a successful beat or sanitized error for ``source``."""
    if not isinstance(session, AsyncSession):
        return
    current = _utc_now(now)
    sanitized = sanitize_heartbeat_error(error)
    resolved_interval = interval_seconds or EXPECTED_SOURCES.get(source, 600)
    row = await session.get(SystemHeartbeatModel, source)
    if row is None:
        row = SystemHeartbeatModel(
            source=source,
            last_beat_at=None if sanitized else current,
            interval_seconds=resolved_interval,
            last_error=sanitized,
            status="failing" if sanitized else "healthy",
            updated_at=current,
        )
        session.add(row)
    else:
        row.interval_seconds = resolved_interval
        if sanitized:
            row.last_error = sanitized
            row.status = "failing"
        else:
            row.last_beat_at = current
            row.last_error = None
            row.status = "healthy"
        row.updated_at = current
    await session.flush()


async def _has_recent_card_dedupe(
    session: AsyncSession, user_id: UUID, dedupe_key: str, *, now: datetime, hours: int = 72
) -> bool:
    from src.schemas.triage import CardModel

    cutoff = now - timedelta(hours=hours)
    found = (
        await session.execute(
            select(CardModel.id)
            .where(
                CardModel.user_id == user_id,
                CardModel.dedupe_key == dedupe_key,
                CardModel.created_at >= cutoff,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    return found is not None


async def run_heartbeat_tick(
    *,
    session: AsyncSession | None,
    settings: Settings,
    user_id: UUID,
    now: datetime | None = None,
    stale_approval_seconds: int = 600,
) -> HeartbeatTickResult:
    """Run deterministic zero-token probes before deciding whether to wake the LLM."""
    current = _utc_now(now)
    if not isinstance(session, AsyncSession):
        return HeartbeatTickResult(wake_agent=False)

    from src.modules.tasks.service import compute_next_run_at
    from src.schemas.connectors import ConnectedAccountModel, ConnectorItemModel
    from src.schemas.identity import UserModel
    from src.schemas.runtime import ApprovalModel, RunModel

    findings: list[HeartbeatFinding] = []
    digest_items: list[HeartbeatFinding] = []
    enqueued_task_ids: list[UUID] = []

    await register_expected_heartbeats(session)

    # Read user VIP senders config if present
    vip_senders: set[str] = set()
    user_row = await session.get(UserModel, user_id)
    if user_row is not None and isinstance(user_row.settings, dict):
        raw_vips = user_row.settings.get("vip_senders")
        if isinstance(raw_vips, list):
            vip_senders = {str(v).strip().lower() for v in raw_vips if str(v).strip()}

    # 1. Gmail Connector Probe (high-signal unread/VIP messages)
    gmail_accounts = (
        await session.execute(
            select(ConnectedAccountModel.id).where(
                ConnectedAccountModel.user_id == user_id,
                ConnectedAccountModel.connector_id == "gmail",
                ConnectedAccountModel.status == "active",
            )
        )
    ).scalars().all()
    if gmail_accounts:
        since = current - timedelta(minutes=30)
        mail_rows = (
            await session.execute(
                select(ConnectorItemModel)
                .where(
                    ConnectorItemModel.connector_account_id.in_(gmail_accounts),
                    ConnectorItemModel.received_at >= since,
                )
                .order_by(ConnectorItemModel.received_at.desc())
                .limit(20)
            )
        ).scalars().all()
        for item in mail_rows:
            labels = {str(lbl).upper() for lbl in (item.labels or [])}
            sender_l = (item.sender or "").lower()
            is_vip = any(vip in sender_l for vip in vip_senders)
            is_important = "IMPORTANT" in labels or "STARRED" in labels
            if is_vip or is_important:
                d_key = f"gmail_signal:{item.external_id}"
                if not await _has_recent_card_dedupe(session, user_id, d_key, now=current):
                    findings.append(
                        HeartbeatFinding(
                            kind="GMAIL_HIGH_SIGNAL",
                            title=f"High-priority email from {item.sender}: {item.subject}",
                            severity="high" if is_vip else "medium",
                            dedupe_key=d_key,
                            details={
                                "item_id": str(item.id),
                                "thread_id": item.thread_id,
                                "sender": item.sender,
                                "subject": item.subject,
                            },
                        )
                    )

    # 2. Calendar & Meeting Prep Probe (events starting in 2..20 minutes)
    cal_accounts = (
        await session.execute(
            select(ConnectedAccountModel.id).where(
                ConnectedAccountModel.user_id == user_id,
                ConnectedAccountModel.connector_id.in_(("google_calendar", "calendar")),
                ConnectedAccountModel.status == "active",
            )
        )
    ).scalars().all()
    if cal_accounts:
        win_start = current + timedelta(minutes=2)
        win_end = current + timedelta(minutes=20)
        cal_rows = (
            await session.execute(
                select(ConnectorItemModel)
                .where(
                    ConnectorItemModel.connector_account_id.in_(cal_accounts),
                    ConnectorItemModel.received_at >= win_start,
                    ConnectorItemModel.received_at <= win_end,
                )
                .order_by(ConnectorItemModel.received_at.asc())
                .limit(10)
            )
        ).scalars().all()
        for ev in cal_rows:
            d_key = f"meeting_prep:{ev.external_id}"
            if not await _has_recent_card_dedupe(session, user_id, d_key, now=current):
                findings.append(
                    HeartbeatFinding(
                        kind="MEETING_PREP_DUE",
                        title=f"Upcoming meeting: {ev.title or ev.subject}",
                        severity="high",
                        dedupe_key=d_key,
                        details={
                            "event_id": ev.external_id,
                            "starts_at": (ev.occurred_at or ev.received_at).isoformat(),
                        },
                    )
                )

    # 3. Task Schedule Probe (For You due within 30m + due For Vigil tasks)
    due_soon = current + timedelta(minutes=30)
    user_tasks = (
        await session.execute(
            select(TaskModel)
            .where(
                TaskModel.user_id == user_id,
                TaskModel.assignee == "user",
                TaskModel.status == "pending",
                TaskModel.due_at.is_not(None),
                TaskModel.due_at <= due_soon,
            )
            .order_by(TaskModel.due_at.asc())
            .limit(10)
        )
    ).scalars().all()
    for task in user_tasks:
        d_key = f"task_due:{task.id}"
        if not await _has_recent_card_dedupe(session, user_id, d_key, now=current):
            findings.append(
                HeartbeatFinding(
                    kind="USER_TASK_DUE",
                    title=f"Due soon: {task.title}",
                    severity="medium",
                    dedupe_key=d_key,
                    details={
                        "task_id": str(task.id),
                        "due_at": task.due_at.isoformat() if task.due_at else None,
                    },
                )
            )

    due_vigil_tasks = (
        await session.execute(
            select(TaskModel)
            .where(
                TaskModel.user_id == user_id,
                TaskModel.assignee == "vigil",
                TaskModel.status == "pending",
                TaskModel.next_run_at.is_not(None),
                TaskModel.next_run_at <= current,
            )
            .order_by(TaskModel.next_run_at.asc())
            .limit(10)
        )
    ).scalars().all()
    if due_vigil_tasks:
        jobs_service = JobsService(session=session, settings=settings)
        for v_task in due_vigil_tasks:
            await jobs_service.enqueue(
                JobCreateDTO(
                    type="execute_vigil_task",
                    payload={"task_id": str(v_task.id), "user_id": str(user_id)},
                )
            )
            v_task.status = "in_progress"
            if v_task.recurrence_rule:
                v_task.next_run_at = compute_next_run_at(
                    v_task.recurrence_rule, after=current
                )
            v_task.updated_at = current
            enqueued_task_ids.append(v_task.id)

    # 4. Time-Sensitive Queue & Stale Blocker Probe
    stale_cutoff = current - timedelta(seconds=stale_approval_seconds)
    stale_approvals = (
        await session.execute(
            select(ApprovalModel.id, ApprovalModel.tool_name, ApprovalModel.created_at)
            .join(RunModel, RunModel.id == ApprovalModel.run_id)
            .where(
                ApprovalModel.status == "pending",
                ApprovalModel.created_at <= stale_cutoff,
                (RunModel.user_id == user_id) | (RunModel.user_id.is_(None)),
            )
            .order_by(ApprovalModel.created_at.asc())
            .limit(5)
        )
    ).all()
    for app in stale_approvals:
        d_key = f"stale_approval:{app.id}"
        if not await _has_recent_card_dedupe(session, user_id, d_key, now=current):
            findings.append(
                HeartbeatFinding(
                    kind="STALE_APPROVAL",
                    title=f"Approval waiting for {app.tool_name}",
                    severity="high",
                    dedupe_key=d_key,
                    details={
                        "approval_id": str(app.id),
                        "tool_name": app.tool_name,
                        "created_at": app.created_at.isoformat(),
                    },
                )
            )

    hb_rows = (await session.execute(select(SystemHeartbeatModel))).scalars().all()
    for hb in hb_rows:
        if hb.source == "heartbeat-tick":
            continue
        status = evaluate_heartbeat_status(
            last_beat_at=hb.last_beat_at,
            interval_seconds=hb.interval_seconds,
            last_error=hb.last_error,
            now=current,
        )
        if status in ("stale", "failing"):
            d_key = f"stale:{hb.source}"
            if not await _has_recent_card_dedupe(session, user_id, d_key, now=current):
                findings.append(
                    HeartbeatFinding(
                        kind="STALE_HEARTBEAT",
                        title=f"Background poller {hb.source} is {status}",
                        severity="high",
                        dedupe_key=d_key,
                        details={
                            "source": hb.source,
                            "status": status,
                            "last_error": hb.last_error,
                        },
                    )
                )

    await record_heartbeat(session, "heartbeat-tick", EXPECTED_SOURCES["heartbeat-tick"], now=current)
    await record_heartbeat(session, "task-scheduler", EXPECTED_SOURCES["task-scheduler"], now=current)

    from src.modules.jobs.blocker_escalation import evaluate_and_escalate_blockers

    escalation_res = await evaluate_and_escalate_blockers(
        session=session,
        settings=settings,
        user_id=user_id,
        now=current,
    )

    actionable = [f for f in findings if f.severity in ("critical", "high", "medium")]
    low_items = [f for f in findings if f.severity == "low"]
    return HeartbeatTickResult(
        wake_agent=len(actionable) > 0,
        findings=actionable,
        digest_items=low_items,
        enqueued_task_ids=enqueued_task_ids,
        escalated_blockers=escalation_res.escalated,
    )
