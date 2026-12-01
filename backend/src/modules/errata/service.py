"""Errata service: durable dissatisfaction capture, resolution, and 14-day clustering."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone
import re
from typing import ClassVar
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import ValidationError
from src.config.settings import Settings
from src.modules.errata.repository import (
    ErrataClusterDTO,
    ErrataCreateDTO,
    ErrataEntryDTO,
)
from src.schemas.errata import ERRATA_SEVERITIES, ErrataEntryModel

_SEVERITY_RANK: dict[str, int] = {
    "low": 1,
    "medium": 2,
    "high": 3,
    "critical": 4,
}


def _utc_now(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now(timezone.utc)
    if current.tzinfo is None:
        return current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc)


def _theme_key(verbatim: str) -> str:
    tokens = re.findall(r"[a-z0-9]+", verbatim.lower())
    stop = {"the", "a", "an", "to", "for", "and", "of", "in", "on", "it", "is", "was", "this"}
    filtered = [t for t in tokens if t not in stop][:4]
    return " ".join(filtered) if filtered else "general issue"


class ErrataService:
    """Service implementing ErrataRepository with Postgres persistence and in-memory fallback."""

    _entries: ClassVar[dict[UUID, ErrataEntryDTO]] = {}

    def __init__(self, session: AsyncSession | None, settings: Settings) -> None:
        self.session = session
        self.settings = settings

    def _is_db_session_active(self) -> bool:
        return isinstance(self.session, AsyncSession)

    @staticmethod
    def _to_dto(row: ErrataEntryModel) -> ErrataEntryDTO:
        return ErrataEntryDTO(
            id=row.id,
            user_id=row.user_id,
            run_id=row.run_id,
            card_id=row.card_id,
            subsystem=row.subsystem,
            verbatim_text=row.verbatim_text,
            severity=row.severity,
            resolved_at=row.resolved_at,
            created_at=row.created_at,
        )

    async def record_errata(self, data: ErrataCreateDTO) -> ErrataEntryDTO:
        """Persist one user dissatisfaction / miss entry verbatim."""
        cleaned = (data.verbatim_text or "").strip()
        if not cleaned:
            raise ValidationError("Errata verbatim_text must not be blank")
        severity = (data.severity or "medium").strip().lower()
        if severity not in ERRATA_SEVERITIES:
            raise ValidationError(f"Invalid errata severity {severity!r}")
        subsystem = (data.subsystem or "general").strip()[:64] or "general"

        now = _utc_now()
        entry_id = uuid4()
        if self._is_db_session_active():
            assert self.session is not None
            model = ErrataEntryModel(
                id=entry_id,
                user_id=data.user_id,
                run_id=data.run_id,
                card_id=data.card_id,
                subsystem=subsystem,
                verbatim_text=cleaned,
                severity=severity,
                resolved_at=None,
                created_at=now,
            )
            self.session.add(model)
            await self.session.commit()
            await self.session.refresh(model)
            return self._to_dto(model)

        dto = ErrataEntryDTO(
            id=entry_id,
            user_id=data.user_id,
            run_id=data.run_id,
            card_id=data.card_id,
            subsystem=subsystem,
            verbatim_text=cleaned,
            severity=severity,
            resolved_at=None,
            created_at=now,
        )
        self._entries[entry_id] = dto
        return dto

    async def list_entries(
        self,
        user_id: UUID,
        *,
        unresolved_only: bool = False,
        since_days: int | None = None,
        limit: int = 100,
    ) -> list[ErrataEntryDTO]:
        """List errata entries for ``user_id`` ordered newest-first."""
        cutoff = (
            _utc_now() - timedelta(days=since_days)
            if since_days is not None and since_days > 0
            else None
        )
        if self._is_db_session_active():
            assert self.session is not None
            stmt = select(ErrataEntryModel).where(ErrataEntryModel.user_id == user_id)
            if unresolved_only:
                stmt = stmt.where(ErrataEntryModel.resolved_at.is_(None))
            if cutoff is not None:
                stmt = stmt.where(ErrataEntryModel.created_at >= cutoff)
            stmt = stmt.order_by(ErrataEntryModel.created_at.desc()).limit(limit)
            rows = (await self.session.execute(stmt)).scalars().all()
            return [self._to_dto(r) for r in rows]

        rows_mem = [e for e in self._entries.values() if e.user_id == user_id]
        if unresolved_only:
            rows_mem = [e for e in rows_mem if e.resolved_at is None]
        if cutoff is not None:
            rows_mem = [e for e in rows_mem if _utc_now(e.created_at) >= cutoff]
        rows_mem.sort(key=lambda e: e.created_at, reverse=True)
        return rows_mem[:limit]

    async def resolve_entry(
        self, errata_id: UUID, user_id: UUID
    ) -> ErrataEntryDTO | None:
        """Mark an errata entry resolved when owned by ``user_id``."""
        now = _utc_now()
        if self._is_db_session_active():
            assert self.session is not None
            model = await self.session.get(ErrataEntryModel, errata_id)
            if model is None or model.user_id != user_id:
                return None
            if model.resolved_at is None:
                model.resolved_at = now
                await self.session.commit()
                await self.session.refresh(model)
            return self._to_dto(model)

        existing = self._entries.get(errata_id)
        if existing is None or existing.user_id != user_id:
            return None
        updated = existing.resolved_at or now
        saved = replace(existing, resolved_at=updated)
        self._entries[errata_id] = saved
        return saved

    async def cluster_recent_errata(
        self, user_id: UUID, *, window_days: int = 14
    ) -> list[ErrataClusterDTO]:
        """Group unresolved errata entries over the last ``window_days`` by subsystem & theme."""
        entries = await self.list_entries(
            user_id, unresolved_only=True, since_days=window_days, limit=250
        )
        buckets: dict[tuple[str, str], list[ErrataEntryDTO]] = {}
        for entry in entries:
            key = (entry.subsystem, _theme_key(entry.verbatim_text))
            buckets.setdefault(key, []).append(entry)

        clusters: list[ErrataClusterDTO] = []
        for (subsystem, theme), items in buckets.items():
            items.sort(key=lambda e: e.created_at, reverse=True)
            highest = max(
                items,
                key=lambda e: _SEVERITY_RANK.get(e.severity, 1),
            ).severity
            quotes = tuple(
                dict.fromkeys(e.verbatim_text[:200] for e in items if e.verbatim_text)
            )[:3]
            clusters.append(
                ErrataClusterDTO(
                    subsystem=subsystem,
                    theme=theme,
                    count=len(items),
                    highest_severity=highest,
                    sample_quotes=quotes,
                    latest_at=items[0].created_at,
                )
            )
        clusters.sort(
            key=lambda c: (c.count, _SEVERITY_RANK.get(c.highest_severity, 1), c.latest_at),
            reverse=True,
        )
        return clusters
