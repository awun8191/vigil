"""Identity schemas: users and devices."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
import uuid

import sqlalchemy as sa
from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from src.schemas.base import Base

if TYPE_CHECKING:
    from src.schemas.connectors import ConnectedAccountModel, MCPServerModel
    from src.schemas.memory import ContextDocumentModel, MemoryChunkModel
    from src.schemas.providers import ConfiguredProviderModel, LLMModel
    from src.schemas.runtime import RunModel, ThreadModel
    from src.schemas.skills import SkillModel, UserSkillModel
    from src.schemas.triage import CardModel
    from src.schemas.vault import VaultSecretModel


class UserModel(Base):
    """Top-level user account and identity settings.

    Note: Primary keys use UUIDv4 for now; migrate to UUIDv7 before official
    cloud deployment.
    """

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # Legacy column kept during additive migration 0016 until auth/web migrate.
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str | None] = mapped_column(
        String(320), nullable=True, unique=True, index=True
    )
    first_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    selected_model_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "models.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_users_selected_model_id_models",
        ),
        nullable=True,
        index=True,
    )
    memory_scopes: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=sa.text("'[]'::jsonb"),
    )
    limits: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=sa.text("'{}'::jsonb"),
    )
    settings: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=sa.text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )

    devices: Mapped[list[DeviceModel]] = relationship(
        "DeviceModel", back_populates="user", cascade="all, delete-orphan"
    )
    connected_accounts: Mapped[list[ConnectedAccountModel]] = relationship(
        "ConnectedAccountModel", back_populates="user", cascade="all, delete-orphan"
    )
    cards: Mapped[list[CardModel]] = relationship(
        "CardModel", back_populates="user", cascade="all, delete-orphan"
    )
    threads: Mapped[list[ThreadModel]] = relationship(
        "ThreadModel", back_populates="user", cascade="all, delete-orphan"
    )
    memory_chunks: Mapped[list[MemoryChunkModel]] = relationship(
        "MemoryChunkModel", back_populates="user", cascade="all, delete-orphan"
    )
    vault_secrets: Mapped[list[VaultSecretModel]] = relationship(
        "VaultSecretModel", back_populates="user", cascade="all, delete-orphan"
    )
    configured_providers: Mapped[list[ConfiguredProviderModel]] = relationship(
        "ConfiguredProviderModel", back_populates="user", cascade="all, delete-orphan"
    )
    models: Mapped[list[LLMModel]] = relationship(
        "LLMModel",
        back_populates="user",
        foreign_keys="LLMModel.user_id",
        cascade="all, delete-orphan",
    )
    selected_model: Mapped[LLMModel | None] = relationship(
        "LLMModel",
        foreign_keys=[selected_model_id],
        post_update=True,
    )
    owned_skills: Mapped[list[SkillModel]] = relationship(
        "SkillModel", back_populates="owner_user", cascade="all, delete-orphan"
    )
    user_skills: Mapped[list[UserSkillModel]] = relationship(
        "UserSkillModel", back_populates="user", cascade="all, delete-orphan"
    )
    context_documents: Mapped[list[ContextDocumentModel]] = relationship(
        "ContextDocumentModel", back_populates="user", cascade="all, delete-orphan"
    )
    mcp_servers: Mapped[list[MCPServerModel]] = relationship(
        "MCPServerModel", back_populates="user", cascade="all, delete-orphan"
    )
    runs: Mapped[list[RunModel]] = relationship(
        "RunModel", back_populates="user", cascade="all, delete-orphan"
    )


class DeviceModel(Base):
    """Client device paired with a user, authenticated via long-lived bearer token hash."""

    __tablename__ = "devices"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    token_hash: Mapped[str] = mapped_column(
        String(64), nullable=False, unique=True, index=True
    )
    push_token: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )

    user: Mapped[UserModel] = relationship("UserModel", back_populates="devices")


class PairingCodeModel(Base):
    """One-time pairing code exchanged for a device token.

    Stored in Postgres, not in process memory: a serverless API runs several
    containers, and a code minted in one must be visible in the next.
    """

    __tablename__ = "pairing_codes"

    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )
