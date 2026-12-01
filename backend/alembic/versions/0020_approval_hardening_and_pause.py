"""Add run cancel_requested_at and approval payload_sha256 / nonce hardening columns.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-01 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0020"
down_revision: Union[str, Sequence[str], None] = "0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add cancel_requested_at on runs and hash/nonce columns on approvals."""
    op.add_column(
        "runs",
        sa.Column("cancel_requested_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "approvals",
        sa.Column("payload_sha256", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "approvals",
        sa.Column("approval_nonce", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "approvals",
        sa.Column("nonce_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_approvals_approval_nonce",
        "approvals",
        ["approval_nonce"],
        unique=False,
    )


def downgrade() -> None:
    """Remove run cancel_requested_at and approval hash/nonce hardening columns."""
    op.drop_index("ix_approvals_approval_nonce", table_name="approvals")
    op.drop_column("approvals", "nonce_expires_at")
    op.drop_column("approvals", "approval_nonce")
    op.drop_column("approvals", "payload_sha256")
    op.drop_column("runs", "cancel_requested_at")
