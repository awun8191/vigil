"""Add subagent_runs table for durable subagent provenance and compressed reporting.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-01 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0019"
down_revision: Union[str, Sequence[str], None] = "0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create subagent_runs table and indexes."""
    op.create_table(
        "subagent_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("parent_run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "role",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'subagent'"),
        ),
        sa.Column("task_prompt", sa.Text(), nullable=True),
        sa.Column("reasoning_effort", sa.String(length=16), nullable=True),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'queued'"),
        ),
        sa.Column("full_output", sa.Text(), nullable=True),
        sa.Column("compressed_summary", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column(
            "step_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "token_usage",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "cost_micros",
            sa.BigInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("viewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("injected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'failed', 'cancelled')",
            name="status",
        ),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["parent_run_id"], ["runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["session_id"], ["threads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_subagent_runs"),
        sa.UniqueConstraint("run_id", name="uq_subagent_runs_run_id"),
    )
    op.create_index("ix_subagent_runs_run_id", "subagent_runs", ["run_id"], unique=True)
    op.create_index(
        "ix_subagent_runs_parent_run_id", "subagent_runs", ["parent_run_id"], unique=False
    )
    op.create_index(
        "ix_subagent_runs_session_id", "subagent_runs", ["session_id"], unique=False
    )
    op.create_index("ix_subagent_runs_user_id", "subagent_runs", ["user_id"], unique=False)
    op.create_index(
        "ix_subagent_runs_session_created",
        "subagent_runs",
        ["session_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_subagent_runs_parent_created",
        "subagent_runs",
        ["parent_run_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_subagent_runs_uninjected",
        "subagent_runs",
        ["session_id", "created_at"],
        unique=False,
        postgresql_where=sa.text("injected_at IS NULL"),
    )


def downgrade() -> None:
    """Drop subagent_runs table."""
    op.drop_index("ix_subagent_runs_uninjected", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_parent_created", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_session_created", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_user_id", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_session_id", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_parent_run_id", table_name="subagent_runs")
    op.drop_index("ix_subagent_runs_run_id", table_name="subagent_runs")
    op.drop_table("subagent_runs")
