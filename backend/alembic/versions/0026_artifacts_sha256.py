"""Add sha256 to the artifacts row.

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-07 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0026"
down_revision: Union[str, Sequence[str], None] = "0025"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add a nullable sha256 hex digest to artifacts."""
    op.add_column(
        "artifacts",
        sa.Column("sha256", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    """Remove the sha256 column from artifacts."""
    op.drop_column("artifacts", "sha256")
