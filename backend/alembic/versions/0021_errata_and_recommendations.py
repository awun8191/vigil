"""Add errata_entries and task_recommendations tables.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-01 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: Union[str, Sequence[str], None] = "0020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create errata_entries and task_recommendations tables and indexes."""
    op.create_table(
        "errata_entries",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "subsystem",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'general'"),
        ),
        sa.Column("verbatim_text", sa.Text(), nullable=False),
        sa.Column(
            "severity",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'medium'"),
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "severity IN ('low', 'medium', 'high', 'critical')",
            name="ck_errata_entries_severity",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["card_id"], ["cards.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_errata_entries_user_id", "errata_entries", ["user_id"])
    op.create_index("ix_errata_entries_run_id", "errata_entries", ["run_id"])
    op.create_index("ix_errata_entries_card_id", "errata_entries", ["card_id"])
    op.create_index("ix_errata_entries_subsystem", "errata_entries", ["subsystem"])
    op.create_index("ix_errata_entries_resolved_at", "errata_entries", ["resolved_at"])
    op.create_index("ix_errata_entries_created_at", "errata_entries", ["created_at"])
    op.create_index(
        "ix_errata_entries_user_unresolved",
        "errata_entries",
        ["user_id", "created_at"],
        postgresql_where=sa.text("resolved_at IS NULL"),
    )

    op.create_table(
        "task_recommendations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "assignee",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'user'"),
        ),
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("evidence_quote", sa.Text(), nullable=False),
        sa.Column(
            "source_kind",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'memory'"),
        ),
        sa.Column("proposed_instruction", sa.Text(), nullable=True),
        sa.Column("proposed_recurrence_rule", sa.String(length=128), nullable=True),
        sa.Column("proposed_due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("input_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column("accepted_task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "cost_micros",
            sa.BigInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "assignee IN ('user', 'vigil')",
            name="ck_task_recommendations_assignee",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'accepted', 'dismissed')",
            name="ck_task_recommendations_status",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["accepted_task_id"], ["tasks.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_task_recommendations_user_id", "task_recommendations", ["user_id"]
    )
    op.create_index(
        "ix_task_recommendations_input_hash", "task_recommendations", ["input_hash"]
    )
    op.create_index(
        "ix_task_recommendations_status", "task_recommendations", ["status"]
    )
    op.create_index(
        "ix_task_recommendations_created_at", "task_recommendations", ["created_at"]
    )
    op.create_index(
        "ix_task_recommendations_user_status",
        "task_recommendations",
        ["user_id", "status", "created_at"],
    )


def downgrade() -> None:
    """Drop task_recommendations and errata_entries tables."""
    op.drop_index(
        "ix_task_recommendations_user_status", table_name="task_recommendations"
    )
    op.drop_index(
        "ix_task_recommendations_created_at", table_name="task_recommendations"
    )
    op.drop_index("ix_task_recommendations_status", table_name="task_recommendations")
    op.drop_index(
        "ix_task_recommendations_input_hash", table_name="task_recommendations"
    )
    op.drop_index("ix_task_recommendations_user_id", table_name="task_recommendations")
    op.drop_table("task_recommendations")

    op.drop_index("ix_errata_entries_user_unresolved", table_name="errata_entries")
    op.drop_index("ix_errata_entries_created_at", table_name="errata_entries")
    op.drop_index("ix_errata_entries_resolved_at", table_name="errata_entries")
    op.drop_index("ix_errata_entries_subsystem", table_name="errata_entries")
    op.drop_index("ix_errata_entries_card_id", table_name="errata_entries")
    op.drop_index("ix_errata_entries_run_id", table_name="errata_entries")
    op.drop_index("ix_errata_entries_user_id", table_name="errata_entries")
    op.drop_table("errata_entries")
