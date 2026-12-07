"""Add run origin, thread_id and current_stage columns.

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-07 00:00:00.000000

``runs.origin`` records how a run started (plain user chat, an escalation
subagent, a background task, or a generic subagent). It is NOT NULL with a
``user_chat`` default so every pre-existing row keeps a valid value.
``runs.thread_id`` is an optional link back to the chat thread that spawned
the run, and ``runs.current_stage`` is a short free-text stage label.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0024"
down_revision: Union[str, Sequence[str], None] = "0023"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_RUN_ORIGIN_VALUES = ("user_chat", "escalation_subagent", "background_task", "subagent")
_RUN_ORIGIN_ENUM_SQL = ", ".join(f"'{v}'" for v in _RUN_ORIGIN_VALUES)


def _log_runs_table_size() -> None:
    """Log the runs row count and total size before the table rewrite.

    Adding a NOT NULL column with a default rewrites every row, so the
    size is recorded first. Skipped during offline SQL generation, where
    there is no live connection to probe.
    """
    try:
        bind = op.get_bind()
        rows = bind.execute(sa.text("SELECT count(*) FROM runs")).scalar()
        size = bind.execute(sa.text("SELECT pg_total_relation_size('runs')")).scalar()
    except Exception:
        return
    print(f"0024: runs has {rows} rows and {size} bytes before migration")


def upgrade() -> None:
    """Add origin, thread_id and current_stage to runs."""
    _log_runs_table_size()

    op.execute(
        "DO $$ BEGIN "
        "IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'run_origin') THEN "
        f"CREATE TYPE run_origin AS ENUM ({_RUN_ORIGIN_ENUM_SQL}); "
        "END IF; END $$;"
    )
    op.add_column(
        "runs",
        sa.Column(
            "origin",
            postgresql.ENUM(*_RUN_ORIGIN_VALUES, name="run_origin", create_type=False),
            nullable=False,
            server_default=sa.text("'user_chat'"),
        ),
    )
    op.add_column(
        "runs",
        sa.Column("thread_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_runs_thread_id_threads",
        "runs",
        "threads",
        ["thread_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_runs_thread_id", "runs", ["thread_id"], unique=False)
    op.add_column(
        "runs",
        sa.Column("current_stage", sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    """Remove current_stage, thread_id and origin from runs."""
    op.drop_column("runs", "current_stage")
    op.drop_index("ix_runs_thread_id", table_name="runs")
    op.drop_constraint(
        "fk_runs_thread_id_threads", "runs", type_="foreignkey"
    )
    op.drop_column("runs", "thread_id")
    op.drop_column("runs", "origin")
    op.execute("DROP TYPE IF EXISTS run_origin;")
