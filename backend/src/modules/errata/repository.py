"""Errata ledger domain repository protocol and DTOs."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol, runtime_checkable
from uuid import UUID


@dataclass(frozen=True)
class ErrataEntryDTO:
    """Durable record of explicit or implicit user dissatisfaction."""

    id: UUID
    user_id: UUID
    run_id: UUID | None
    card_id: UUID | None
    subsystem: str
    verbatim_text: str
    severity: str
    resolved_at: datetime | None
    created_at: datetime


@dataclass(frozen=True)
class ErrataCreateDTO:
    """Payload to record a user dissatisfaction / miss entry."""

    user_id: UUID
    verbatim_text: str
    subsystem: str = "general"
    severity: str = "medium"
    run_id: UUID | None = None
    card_id: UUID | None = None


@dataclass(frozen=True)
class ErrataClusterDTO:
    """Aggregated theme cluster over recent unresolved errata entries."""

    subsystem: str
    theme: str
    count: int
    highest_severity: str
    sample_quotes: tuple[str, ...]
    latest_at: datetime


@runtime_checkable
class ErrataRepository(Protocol):
    """Repository protocol for the user dissatisfaction ledger."""

    async def record_errata(self, data: ErrataCreateDTO) -> ErrataEntryDTO:
        ...

    async def list_entries(
        self,
        user_id: UUID,
        *,
        unresolved_only: bool = False,
        since_days: int | None = None,
        limit: int = 100,
    ) -> list[ErrataEntryDTO]:
        ...

    async def resolve_entry(
        self, errata_id: UUID, user_id: UUID
    ) -> ErrataEntryDTO | None:
        ...

    async def cluster_recent_errata(
        self, user_id: UUID, *, window_days: int = 14
    ) -> list[ErrataClusterDTO]:
        ...
