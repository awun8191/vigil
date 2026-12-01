"""Tasks and subsystem liveness heartbeat schemas."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
import uuid

import sqlalchemy as sa
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.schemas.base import Base

if TYPE_CHECKING:
    from src.schemas.identity import UserModel
    from src.schemas.runtime import RunModel

TASK_ASSIGNEES: tuple[str, ...] = ("user", "vigil")
TASK_STATUSES: tuple[str, ...] = (
    "pending",
    "in_progress",
    "awaiting_approval",
    "completed",
    "paused",
    "failed",
)
TASK_APPROVAL_POLICIES: tuple[str, ...] = (
    "require_approval",
    "pre_approved",
    "none",
)


class TaskModel(Base):
    """Unified persistent task row for For You (user) and For Vigil (autonomous) work.

    Note: Uses UUIDv4 primary keys for now; migrate to UUIDv7 before official
    cloud deployment.
    """

    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    assignee: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="user",
        server_default=sa.text("'user'"),
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",
        server_default=sa.text("'pending'"),
        index=True,
    )
    due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    scheduled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    recurrence_rule: Mapped[str | None] = mapped_column(String(128), nullable=True)
    instruction: Mapped[str | None] = mapped_column(Text, nullable=True)
    done_criteria: Mapped[str | None] = mapped_column(Text, nullable=True)
    approval_policy: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="require_approval",
        server_default=sa.text("'require_approval'"),
    )
    last_run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("runs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    next_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )

    __table_args__ = (
        CheckConstraint("assignee IN ('user', 'vigil')", name="assignee"),
        CheckConstraint(
            "status IN ('pending', 'in_progress', 'awaiting_approval', 'completed', 'paused', 'failed')",
            name="status",
        ),
        CheckConstraint(
            "approval_policy IN ('require_approval', 'pre_approved', 'none')",
            name="approval_policy",
        ),
        CheckConstraint(
            "assignee <> 'vigil' OR (instruction IS NOT NULL AND length(btrim(instruction)) > 0)",
            name="vigil_requires_instruction",
        ),
        Index("ix_tasks_user_assignee_status", "user_id", "assignee", "status"),
    )

    user: Mapped[UserModel] = relationship("UserModel")
    last_run: Mapped[RunModel | None] = relationship("RunModel")


class SystemHeartbeatModel(Base):
    """Liveness watchdog tracking recurring pollers and background loops."""

    __tablename__ = "system_heartbeats"

    source: Mapped[str] = mapped_column(String(128), primary_key=True)
    last_beat_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    interval_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="never_ran",
        server_default=sa.text("'never_ran'"),
        index=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )

    __table_args__ = (
        CheckConstraint("interval_seconds > 0", name="interval_positive"),
        CheckConstraint(
            "status IN ('healthy', 'stale', 'failing', 'never_ran')",
            name="status",
        ),
    )


__all__ = [
    "SystemHeartbeatModel",
    "TASK_APPROVAL_POLICIES",
    "TASK_ASSIGNEES",
    "TASK_STATUSES",
    "TaskModel",
]
