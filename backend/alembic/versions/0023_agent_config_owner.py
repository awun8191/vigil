"""Give every agent config an owner, and scope its name to that owner.

An agent had no ``user_id`` and its ``name`` was unique across the whole
system, so "provision one agent per user" could not work: two users could not
even share the default agent name, and nothing recorded who owned a config. The
same default row was therefore shared by every account, which is the leak a
user reported.

``user_id`` is nullable so a system-wide template can still exist, but any row
with an owner is unique per ``(user_id, name)``.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0023"
down_revision: Union[str, Sequence[str], None] = "0022"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add the owner column and replace the global name constraint."""
    op.add_column(
        "agent_configs",
        sa.Column("user_id", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_agent_configs_user_id_users",
        "agent_configs",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_agent_configs_user_id", "agent_configs", ["user_id"], unique=False
    )

    # The old constraint was a plain unique on the name. Drop it by its
    # auto-generated name, then scope the name to the owner.
    op.drop_constraint("agent_configs_name_key", "agent_configs", type_="unique")
    op.create_unique_constraint(
        "uq_agent_configs_user_id_name",
        "agent_configs",
        ["user_id", "name"],
    )


def downgrade() -> None:
    """Return to one global name space."""
    op.drop_constraint(
        "uq_agent_configs_user_id_name", "agent_configs", type_="unique"
    )
    op.create_unique_constraint(
        "agent_configs_name_key", "agent_configs", ["name"]
    )
    op.drop_index("ix_agent_configs_user_id", table_name="agent_configs")
    op.drop_constraint(
        "fk_agent_configs_user_id_users", "agent_configs", type_="foreignkey"
    )
    op.drop_column("agent_configs", "user_id")
