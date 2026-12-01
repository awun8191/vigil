"""Cloud ERD v2 additive schema updates: providers, models, user_skills, context_documents.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-01 00:00:00.000000

Additive rollout (Phase 1):
- Keeps card_actions as a separate table (matching current schema).
- Keeps UUIDv4 primary keys for now (migrate to UUIDv7 before cloud deployment).
- Keeps PostgreSQL jobs table/triggers for now (move to external triggers before
  cloud deployment).
- Retains legacy columns/tables (users.display_name, model_prices,
  mcp_servers.command/stdio, connector_items email columns,
  skills.storage_path/enabled) until each domain module migrates.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0016"
down_revision: Union[str, Sequence[str], None] = "0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


_ENUM_DEFINITIONS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("skill_scope", ("admin", "user")),
    ("context_doc_type", ("soul", "personality", "user", "memory", "general")),
    (
        "connector_item_type",
        ("email", "calendar_event", "issue", "message", "generic"),
    ),
    ("mcp_tool_loading_mode", ("eager", "on_demand")),
)


def _create_enums() -> None:
    for enum_name, values in _ENUM_DEFINITIONS:
        quoted = ", ".join(f"'{v}'" for v in values)
        op.execute(
            f"DO $$ BEGIN "
            f"IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = '{enum_name}') THEN "
            f"CREATE TYPE {enum_name} AS ENUM ({quoted}); "
            f"END IF; END $$;"
        )


def _drop_enums() -> None:
    for enum_name, _ in reversed(_ENUM_DEFINITIONS):
        op.execute(f"DROP TYPE IF EXISTS {enum_name};")


def upgrade() -> None:
    """Apply additive Cloud ERD v2 tables, enums, and transition columns."""
    _create_enums()

    # 1. providers (platform LLM provider catalog)
    op.create_table(
        "providers",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("display_name", sa.String(length=120), nullable=False),
        sa.Column("default_base_url", sa.Text(), nullable=False),
        sa.Column(
            "api_format",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'openai_compatible'"),
        ),
        sa.Column(
            "enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id", name="pk_providers"),
    )
    op.create_index("ix_providers_slug", "providers", ["slug"], unique=True)
    op.create_index("ix_providers_enabled", "providers", ["enabled"], unique=False)

    # 2. configured_providers (per-user BYOK provider credentials)
    op.create_table(
        "configured_providers",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("provider_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("display_name", sa.String(length=120), nullable=False),
        sa.Column("base_url", sa.Text(), nullable=True),
        sa.Column("vault_secret_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_configured_providers_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["provider_id"],
            ["providers.id"],
            name="fk_configured_providers_provider_id_providers",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["vault_secret_id"],
            ["vault_secrets.id"],
            name="fk_configured_providers_vault_secret_id_vault_secrets",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_configured_providers"),
        sa.UniqueConstraint(
            "user_id",
            "provider_id",
            "display_name",
            name="uq_configured_providers_user_prov_name",
        ),
    )
    op.create_index(
        "ix_configured_providers_user_id",
        "configured_providers",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_configured_providers_provider_id",
        "configured_providers",
        ["provider_id"],
        unique=False,
    )
    op.create_index(
        "ix_configured_providers_vault_secret_id",
        "configured_providers",
        ["vault_secret_id"],
        unique=False,
    )

    # 3. models (global catalog and user BYOK models)
    op.create_table(
        "models",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("provider_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "configured_provider_id", postgresql.UUID(as_uuid=True), nullable=True
        ),
        sa.Column("model_tag", sa.String(length=255), nullable=False),
        sa.Column("display_name", sa.String(length=255), nullable=False),
        sa.Column(
            "model_info",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("prompt_micros_per_mtok", sa.Integer(), nullable=True),
        sa.Column("completion_micros_per_mtok", sa.Integer(), nullable=True),
        sa.Column(
            "currency",
            sa.String(length=3),
            nullable=False,
            server_default=sa.text("'USD'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "prompt_micros_per_mtok IS NULL OR prompt_micros_per_mtok >= 0",
            name="prompt_non_negative",
        ),
        sa.CheckConstraint(
            "completion_micros_per_mtok IS NULL OR completion_micros_per_mtok >= 0",
            name="completion_non_negative",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_models_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["provider_id"],
            ["providers.id"],
            name="fk_models_provider_id_providers",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["configured_provider_id"],
            ["configured_providers.id"],
            name="fk_models_configured_provider_id_configured_providers",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_models"),
        sa.UniqueConstraint(
            "user_id",
            "provider_id",
            "model_tag",
            name="uq_models_user_provider_tag",
        ),
    )
    op.create_index("ix_models_user_id", "models", ["user_id"], unique=False)
    op.create_index("ix_models_provider_id", "models", ["provider_id"], unique=False)
    op.create_index(
        "ix_models_configured_provider_id",
        "models",
        ["configured_provider_id"],
        unique=False,
    )
    op.create_index(
        "uq_models_global_provider_tag",
        "models",
        ["provider_id", "model_tag"],
        unique=True,
        postgresql_where=sa.text("user_id IS NULL"),
    )

    # 4. users additive columns (keep display_name intact for existing modules)
    op.add_column("users", sa.Column("email", sa.String(length=320), nullable=True))
    op.add_column(
        "users", sa.Column("first_name", sa.String(length=120), nullable=True)
    )
    op.add_column(
        "users", sa.Column("last_name", sa.String(length=120), nullable=True)
    )
    op.add_column(
        "users",
        sa.Column("selected_model_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "memory_scopes",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "limits",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index(
        "ix_users_selected_model_id", "users", ["selected_model_id"], unique=False
    )
    op.create_foreign_key(
        "fk_users_selected_model_id_models",
        "users",
        "models",
        ["selected_model_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # 5. skills additive columns + user_skills join table
    op.add_column(
        "skills",
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "skills",
        sa.Column(
            "scope",
            postgresql.ENUM("admin", "user", name="skill_scope", create_type=False),
            nullable=False,
            server_default=sa.text("'user'::skill_scope"),
        ),
    )
    op.add_column("skills", sa.Column("content_md", sa.Text(), nullable=True))
    op.add_column(
        "skills",
        sa.Column(
            "is_disableable",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.create_index(
        "ix_skills_owner_user_id", "skills", ["owner_user_id"], unique=False
    )
    op.create_foreign_key(
        "fk_skills_owner_user_id_users",
        "skills",
        "users",
        ["owner_user_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.create_table(
        "user_skills",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("skill_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_user_skills_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["skill_id"],
            ["skills.id"],
            name="fk_user_skills_skill_id_skills",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "skill_id", name="pk_user_skills"),
    )

    # 6. context_documents (Postgres prompt-context slots)
    op.create_table(
        "context_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "doc_type",
            postgresql.ENUM(
                "soul",
                "personality",
                "user",
                "memory",
                "general",
                name="context_doc_type",
                create_type=False,
            ),
            nullable=False,
        ),
        sa.Column(
            "name",
            sa.String(length=100),
            nullable=False,
            server_default=sa.text("'default'"),
        ),
        sa.Column(
            "content",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column(
            "char_limit",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("8000"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_context_documents_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_context_documents"),
        sa.UniqueConstraint(
            "user_id",
            "doc_type",
            "name",
            name="uq_context_documents_user_type_name",
        ),
    )
    op.create_index(
        "ix_context_documents_user_id",
        "context_documents",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_context_documents_user_type_active",
        "context_documents",
        ["user_id", "doc_type", "is_active"],
        unique=False,
    )

    # 7. connector_items universal envelope additive columns
    op.add_column(
        "connector_items",
        sa.Column(
            "item_type",
            postgresql.ENUM(
                "email",
                "calendar_event",
                "issue",
                "message",
                "generic",
                name="connector_item_type",
                create_type=False,
            ),
            nullable=False,
            server_default=sa.text("'email'::connector_item_type"),
        ),
    )
    op.add_column("connector_items", sa.Column("title", sa.Text(), nullable=True))
    op.add_column(
        "connector_items",
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "connector_items",
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.create_index(
        "ix_connector_items_occurred_at",
        "connector_items",
        ["occurred_at"],
        unique=False,
    )

    # 8. mcp_servers additive columns & streamable_http transport support
    op.add_column(
        "mcp_servers",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "mcp_servers",
        sa.Column(
            "tool_loading_mode",
            postgresql.ENUM(
                "eager",
                "on_demand",
                name="mcp_tool_loading_mode",
                create_type=False,
            ),
            nullable=False,
            server_default=sa.text("'eager'::mcp_tool_loading_mode"),
        ),
    )
    op.add_column(
        "mcp_servers",
        sa.Column("vault_secret_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index("ix_mcp_servers_user_id", "mcp_servers", ["user_id"], unique=False)
    op.create_index(
        "ix_mcp_servers_vault_secret_id",
        "mcp_servers",
        ["vault_secret_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_mcp_servers_user_id_users",
        "mcp_servers",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "fk_mcp_servers_vault_secret_id_vault_secrets",
        "mcp_servers",
        "vault_secrets",
        ["vault_secret_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.drop_constraint("ck_mcp_servers_transport", "mcp_servers", type_="check")
    op.create_check_constraint(
        "ck_mcp_servers_transport",
        "mcp_servers",
        "transport IN ('stdio', 'sse', 'streamable_http')",
    )

    # 9. runs.user_id additive tenant scoping
    op.add_column(
        "runs",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index("ix_runs_user_id", "runs", ["user_id"], unique=False)
    op.create_foreign_key(
        "fk_runs_user_id_users",
        "runs",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    """Revert Cloud ERD v2 additive tables, columns, and enums."""
    # 9. runs.user_id
    op.drop_constraint("fk_runs_user_id_users", "runs", type_="foreignkey")
    op.drop_index("ix_runs_user_id", table_name="runs")
    op.drop_column("runs", "user_id")

    # 8. mcp_servers
    op.drop_constraint("ck_mcp_servers_transport", "mcp_servers", type_="check")
    op.create_check_constraint(
        "ck_mcp_servers_transport",
        "mcp_servers",
        "transport IN ('stdio', 'sse')",
    )
    op.drop_constraint(
        "fk_mcp_servers_vault_secret_id_vault_secrets",
        "mcp_servers",
        type_="foreignkey",
    )
    op.drop_constraint("fk_mcp_servers_user_id_users", "mcp_servers", type_="foreignkey")
    op.drop_index("ix_mcp_servers_vault_secret_id", table_name="mcp_servers")
    op.drop_index("ix_mcp_servers_user_id", table_name="mcp_servers")
    op.drop_column("mcp_servers", "vault_secret_id")
    op.drop_column("mcp_servers", "tool_loading_mode")
    op.drop_column("mcp_servers", "user_id")

    # 7. connector_items
    op.drop_index("ix_connector_items_occurred_at", table_name="connector_items")
    op.drop_column("connector_items", "metadata")
    op.drop_column("connector_items", "occurred_at")
    op.drop_column("connector_items", "title")
    op.drop_column("connector_items", "item_type")

    # 6. context_documents
    op.drop_index(
        "ix_context_documents_user_type_active", table_name="context_documents"
    )
    op.drop_index("ix_context_documents_user_id", table_name="context_documents")
    op.drop_table("context_documents")

    # 5. user_skills & skills
    op.drop_table("user_skills")
    op.drop_constraint("fk_skills_owner_user_id_users", "skills", type_="foreignkey")
    op.drop_index("ix_skills_owner_user_id", table_name="skills")
    op.drop_column("skills", "is_disableable")
    op.drop_column("skills", "content_md")
    op.drop_column("skills", "scope")
    op.drop_column("skills", "owner_user_id")

    # 4. users additive columns
    op.drop_constraint(
        "fk_users_selected_model_id_models", "users", type_="foreignkey"
    )
    op.drop_index("ix_users_selected_model_id", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_column("users", "limits")
    op.drop_column("users", "memory_scopes")
    op.drop_column("users", "selected_model_id")
    op.drop_column("users", "last_name")
    op.drop_column("users", "first_name")
    op.drop_column("users", "email")

    # 3. models
    op.drop_index("uq_models_global_provider_tag", table_name="models")
    op.drop_index("ix_models_configured_provider_id", table_name="models")
    op.drop_index("ix_models_provider_id", table_name="models")
    op.drop_index("ix_models_user_id", table_name="models")
    op.drop_table("models")

    # 2. configured_providers
    op.drop_index(
        "ix_configured_providers_vault_secret_id", table_name="configured_providers"
    )
    op.drop_index(
        "ix_configured_providers_provider_id", table_name="configured_providers"
    )
    op.drop_index("ix_configured_providers_user_id", table_name="configured_providers")
    op.drop_table("configured_providers")

    # 1. providers
    op.drop_index("ix_providers_enabled", table_name="providers")
    op.drop_index("ix_providers_slug", table_name="providers")
    op.drop_table("providers")

    _drop_enums()
