"""Add partial composite index on jobs (payload ->> 'run_id', created_at, id).

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-13
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create partial B-tree index accelerating run_id lookups on jobs.payload."""
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_jobs_payload_run_id_created_id "
            "ON jobs ((payload ->> 'run_id'), created_at, id) "
            "WHERE (payload ->> 'run_id') IS NOT NULL"
        )
    )


def downgrade() -> None:
    """Drop the partial composite run_id index from jobs."""
    op.execute(sa.text("DROP INDEX IF EXISTS ix_jobs_payload_run_id_created_id"))
