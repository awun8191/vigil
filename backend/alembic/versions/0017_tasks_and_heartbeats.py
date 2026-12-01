"""Add tasks, system_heartbeats, and cards.dedupe_key for PR 1 LifeOS adaptation.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-01 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0017"
down_revision: Union[str, Sequence[str], None] = "0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create tasks, system_heartbeats, and add cards.dedupe_key."""
    op.create_table(
        "tasks",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "assignee",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'user'"),
        ),
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("recurrence_rule", sa.String(length=128), nullable=True),
        sa.Column("instruction", sa.Text(), nullable=True),
        sa.Column("done_criteria", sa.Text(), nullable=True),
        sa.Column(
            "approval_policy",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'require_approval'"),
        ),
        sa.Column("last_run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("assignee IN ('user', 'vigil')", name="assignee"),
        sa.CheckConstraint(
            "status IN ('pending', 'in_progress', 'awaiting_approval', 'completed', 'paused', 'failed')",
            name="status",
        ),
        sa.CheckConstraint(
            "approval_policy IN ('require_approval', 'pre_approved', 'none')",
            name="approval_policy",
        ),
        sa.CheckConstraint(
            "assignee <> 'vigil' OR (instruction IS NOT NULL AND length(btrim(instruction)) > 0)",
            name="vigil_requires_instruction",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["last_run_id"], ["runs.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
    )
    op.create_index("ix_tasks_user_id", "tasks", ["user_id"], unique=False)
    op.create_index("ix_tasks_status", "tasks", ["status"], unique=False)
    op.create_index("ix_tasks_due_at", "tasks", ["due_at"], unique=False)
    op.create_index("ix_tasks_last_run_id", "tasks", ["last_run_id"], unique=False)
    op.create_index("ix_tasks_next_run_at", "tasks", ["next_run_at"], unique=False)
    op.create_index(
        "ix_tasks_user_assignee_status",
        "tasks",
        ["user_id", "assignee", "status"],
        unique=False,
    )

    op.create_table(
        "system_heartbeats",
        sa.Column("source", sa.String(length=128), nullable=False),
        sa.Column("last_beat_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("interval_seconds", sa.Integer(), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'never_ran'"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("interval_seconds > 0", name="interval_positive"),
        sa.CheckConstraint(
            "status IN ('healthy', 'stale', 'failing', 'never_ran')",
            name="status",
        ),
        sa.PrimaryKeyConstraint("source", name="pk_system_heartbeats"),
    )
    op.create_index(
        "ix_system_heartbeats_status", "system_heartbeats", ["status"], unique=False
    )

    op.add_column(
        "cards", sa.Column("dedupe_key", sa.String(length=255), nullable=True)
    )
    op.create_index("ix_cards_dedupe_key", "cards", ["dedupe_key"], unique=False)


def downgrade() -> None:
    """Drop cards.dedupe_key, system_heartbeats, and tasks."""
    op.drop_index("ix_cards_dedupe_key", table_name="cards")
    op.drop_column("cards", "dedupe_key")

    op.drop_index("ix_system_heartbeats_status", table_name="system_heartbeats")
    op.drop_table("system_heartbeats")

    op.drop_index("ix_tasks_user_assignee_status", table_name="tasks")
    op.drop_index("ix_tasks_next_run_at", table_name="tasks")
    op.drop_index("ix_tasks_last_run_id", table_name="tasks")
    op.drop_index("ix_tasks_due_at", table_name="tasks")
    op.drop_index("ix_tasks_status", table_name="tasks")
    op.drop_index("ix_tasks_user_id", table_name="tasks")
    op.drop_table("tasks")
