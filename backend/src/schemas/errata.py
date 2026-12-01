"""Errata ledger and proactive task recommendation schemas."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING
import uuid

import sqlalchemy as sa
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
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
    from src.schemas.tasks import TaskModel
    from src.schemas.triage import CardModel

ERRATA_SEVERITIES: tuple[str, ...] = ("low", "medium", "high", "critical")
RECOMMENDATION_STATUSES: tuple[str, ...] = ("pending", "accepted", "dismissed")
RECOMMENDATION_ASSIGNEES: tuple[str, ...] = ("user", "vigil")


class ErrataEntryModel(Base):
    """Durable record of explicit or implicit user dissatisfaction for continuous self-correction."""

    __tablename__ = "errata_entries"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("runs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    card_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cards.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    subsystem: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="general",
        server_default=sa.text("'general'"),
        index=True,
    )
    verbatim_text: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="medium",
        server_default=sa.text("'medium'"),
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
        index=True,
    )

    __table_args__ = (
        CheckConstraint(
            "severity IN ('low', 'medium', 'high', 'critical')",
            name="ck_errata_entries_severity",
        ),
        Index(
            "ix_errata_entries_user_unresolved",
            "user_id",
            "created_at",
            postgresql_where=sa.text("resolved_at IS NULL"),
        ),
    )

    user: Mapped[UserModel] = relationship("UserModel")
    run: Mapped[RunModel | None] = relationship("RunModel")
    card: Mapped[CardModel | None] = relationship("CardModel")


class TaskRecommendationModel(Base):
    """Evidence-backed task suggestion awaiting explicit user acceptance or dismissal."""

    __tablename__ = "task_recommendations"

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
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_quote: Mapped[str] = mapped_column(Text, nullable=False)
    source_kind: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="memory",
        server_default=sa.text("'memory'"),
    )
    proposed_instruction: Mapped[str | None] = mapped_column(Text, nullable=True)
    proposed_recurrence_rule: Mapped[str | None] = mapped_column(
        String(128), nullable=True
    )
    proposed_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    input_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",
        server_default=sa.text("'pending'"),
        index=True,
    )
    accepted_task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
    )
    cost_micros: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=0,
        server_default=sa.text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
        index=True,
    )
    decided_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    __table_args__ = (
        CheckConstraint(
            "assignee IN ('user', 'vigil')",
            name="ck_task_recommendations_assignee",
        ),
        CheckConstraint(
            "status IN ('pending', 'accepted', 'dismissed')",
            name="ck_task_recommendations_status",
        ),
        Index(
            "ix_task_recommendations_user_status",
            "user_id",
            "status",
            "created_at",
        ),
    )

    user: Mapped[UserModel] = relationship("UserModel")
    accepted_task: Mapped[TaskModel | None] = relationship("TaskModel")
