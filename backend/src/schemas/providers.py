"""LLM provider, BYOK configuration, and model catalog schemas.

Note: Primary keys stay on UUIDv4 for now; migrate to UUIDv7 before official
deployment to the cloud provider.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
import uuid

import sqlalchemy as sa
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.schemas.base import Base

if TYPE_CHECKING:
    from src.schemas.identity import UserModel
    from src.schemas.vault import VaultSecretModel


class ProviderModel(Base):
    """Platform-managed catalog of supported LLM providers."""

    __tablename__ = "providers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    slug: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    default_base_url: Mapped[str] = mapped_column(Text, nullable=False)
    api_format: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="openai_compatible",
        server_default=sa.text("'openai_compatible'"),
    )
    enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=sa.text("true"),
        index=True,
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

    configured_providers: Mapped[list[ConfiguredProviderModel]] = relationship(
        "ConfiguredProviderModel", back_populates="provider"
    )
    models: Mapped[list[LLMModel]] = relationship(
        "LLMModel", back_populates="provider"
    )


class ConfiguredProviderModel(Base):
    """Per-user BYOK LLM provider configuration linked to Vault credentials."""

    __tablename__ = "configured_providers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("providers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    base_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    vault_secret_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("vault_secrets.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=sa.text("true"),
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

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "provider_id",
            "display_name",
            name="uq_configured_providers_user_prov_name",
        ),
    )

    user: Mapped[UserModel] = relationship(
        "UserModel", back_populates="configured_providers"
    )
    provider: Mapped[ProviderModel] = relationship(
        "ProviderModel", back_populates="configured_providers"
    )
    vault_secret: Mapped[VaultSecretModel | None] = relationship("VaultSecretModel")
    models: Mapped[list[LLMModel]] = relationship(
        "LLMModel",
        back_populates="configured_provider",
        cascade="all, delete-orphan",
    )


class LLMModel(Base):
    """Searchable registry of global catalog models and user-scoped BYOK models."""

    __tablename__ = "models"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    provider_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("providers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    configured_provider_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("configured_providers.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    model_tag: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    model_info: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=sa.text("'{}'::jsonb"),
    )
    prompt_micros_per_mtok: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completion_micros_per_mtok: Mapped[int | None] = mapped_column(Integer, nullable=True)
    currency: Mapped[str] = mapped_column(
        String(3),
        nullable=False,
        default="USD",
        server_default=sa.text("'USD'"),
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

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "provider_id",
            "model_tag",
            name="uq_models_user_provider_tag",
        ),
        Index(
            "uq_models_global_provider_tag",
            "provider_id",
            "model_tag",
            unique=True,
            postgresql_where=sa.text("user_id IS NULL"),
        ),
        CheckConstraint(
            "prompt_micros_per_mtok IS NULL OR prompt_micros_per_mtok >= 0",
            name="prompt_non_negative",
        ),
        CheckConstraint(
            "completion_micros_per_mtok IS NULL OR completion_micros_per_mtok >= 0",
            name="completion_non_negative",
        ),
    )

    user: Mapped[UserModel | None] = relationship(
        "UserModel",
        back_populates="models",
        foreign_keys=[user_id],
    )
    provider: Mapped[ProviderModel] = relationship(
        "ProviderModel", back_populates="models"
    )
    configured_provider: Mapped[ConfiguredProviderModel | None] = relationship(
        "ConfiguredProviderModel", back_populates="models"
    )


__all__ = ["ConfiguredProviderModel", "LLMModel", "ProviderModel"]
