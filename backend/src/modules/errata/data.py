"""Pydantic v2 request and response wire schemas for the errata ledger."""
from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ErrataCreateRequest(BaseModel):
    """Inbound payload to log a user dissatisfaction or miss entry."""

    model_config = ConfigDict(extra="forbid")

    verbatim_text: str = Field(..., min_length=1, max_length=4000)
    subsystem: str = Field(default="general", min_length=1, max_length=64)
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    run_id: UUID | None = None
    card_id: UUID | None = None


class ErrataEntryResponse(BaseModel):
    """Outbound wire schema for one errata ledger entry."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    run_id: UUID | None = None
    card_id: UUID | None = None
    subsystem: str
    verbatim_text: str
    severity: str
    resolved_at: datetime | None = None
    created_at: datetime


class ErrataClusterResponse(BaseModel):
    """Aggregated theme cluster across recent unresolved errata."""

    model_config = ConfigDict(from_attributes=True)

    subsystem: str
    theme: str
    count: int
    highest_severity: str
    sample_quotes: list[str]
    latest_at: datetime
