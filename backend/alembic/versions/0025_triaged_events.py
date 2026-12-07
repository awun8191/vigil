"""Add the triaged_events dedupe ledger.

One row per (user_id, source, external_id). A worker claims the row with
INSERT ... ON CONFLICT DO NOTHING RETURNING id before any model call.
The winner runs the triage pipeline. The loser skips all model calls.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-07 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0025"
down_revision: Union[str, Sequence[str], None] = "0024"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create triaged_events with its dedupe key."""
    op.create_table(
        "triaged_events",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("source", sa.String(length=64), nullable=False),
        sa.Column("external_id", sa.String(length=255), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("verdict", sa.String(length=32), nullable=True),
        sa.Column("relevance_score", sa.Float(), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "source",
            "external_id",
            name="uq_triaged_events_user_source_external",
        ),
    )
    op.create_index(
        "ix_triaged_events_user_id", "triaged_events", ["user_id"], unique=False
    )
    op.create_index(
        "ix_triaged_events_user_received",
        "triaged_events",
        ["user_id", "received_at"],
        unique=False,
    )


def downgrade() -> None:
    """Drop the triaged_events ledger."""
    op.drop_index("ix_triaged_events_user_received", table_name="triaged_events")
    op.drop_index("ix_triaged_events_user_id", table_name="triaged_events")
    op.drop_table("triaged_events")
