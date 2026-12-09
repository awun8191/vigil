"""Backfill generic connector_items envelope fields (title, occurred_at, metadata JSONB).

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-09
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Populate generic envelope columns from legacy email columns on existing rows."""
    op.execute(
        sa.text(
            """
            UPDATE connector_items
            SET
                title = COALESCE(NULLIF(title, ''), subject),
                occurred_at = COALESCE(occurred_at, received_at),
                metadata = CASE
                    WHEN metadata IS NULL OR metadata = '{}'::jsonb THEN
                        jsonb_build_object(
                            'sender', sender,
                            'recipients', COALESCE(recipients, '[]'::jsonb),
                            'subject', subject,
                            'labels', COALESCE(labels, '[]'::jsonb),
                            'thread_id', thread_id
                        )
                    ELSE metadata
                END
            """
        )
    )


def downgrade() -> None:
    """Revert backfilled envelope metadata cleanly when rolling back 0027."""
    op.execute(
        sa.text(
            """
            UPDATE connector_items
            SET metadata = '{}'::jsonb
            WHERE metadata ? 'sender' AND metadata ? 'thread_id'
            """
        )
    )
