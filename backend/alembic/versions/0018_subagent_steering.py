"""Add run_steering_events table for main-agent and user run steering.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-01 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0018"
down_revision: Union[str, Sequence[str], None] = "0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create run_steering_events table."""
    op.create_table(
        "run_steering_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "source",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'user'"),
        ),
        sa.Column("instruction", sa.Text(), nullable=False),
        sa.Column(
            "priority",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'next_step'"),
        ),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("priority IN ('next_step', 'urgent')", name="priority"),
        sa.CheckConstraint("source IN ('user', 'parent_agent')", name="source"),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_run_steering_events"),
    )
    op.create_index(
        "ix_run_steering_events_run_id",
        "run_steering_events",
        ["run_id"],
        unique=False,
    )
    op.create_index(
        "ix_run_steering_events_user_id",
        "run_steering_events",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_run_steering_events_consumed_at",
        "run_steering_events",
        ["consumed_at"],
        unique=False,
    )
    op.create_index(
        "ix_run_steering_events_pending",
        "run_steering_events",
        ["run_id", "created_at"],
        unique=False,
        postgresql_where=sa.text("consumed_at IS NULL"),
    )


def downgrade() -> None:
    """Drop run_steering_events table."""
    op.drop_index("ix_run_steering_events_pending", table_name="run_steering_events")
    op.drop_index(
        "ix_run_steering_events_consumed_at", table_name="run_steering_events"
    )
    op.drop_index("ix_run_steering_events_user_id", table_name="run_steering_events")
    op.drop_index("ix_run_steering_events_run_id", table_name="run_steering_events")
    op.drop_table("run_steering_events")
