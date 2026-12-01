"""Postgres-backed ContextStore over the context_documents table."""
from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import delete as sa_delete
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.modules.memory.repository import ContextStore
from src.modules.memory.store import MEMORY_CHAR_LIMIT, SOUL_CHAR_LIMIT, USER_CHAR_LIMIT
from src.schemas.memory import ContextDocumentModel

_VALID_DOC_TYPES = ("soul", "personality", "user", "memory", "general")


class SqlContextStore(ContextStore):
    """ContextStore keyed by (user_id, doc_type, name) in context_documents."""

    def __init__(
        self,
        session: AsyncSession,
        user_id: UUID,
        *,
        settings: Settings | None = None,
    ) -> None:
        self.session = session
        self.user_id = user_id
        cfg = settings or get_settings()
        self._limits = {
            "soul": int(getattr(cfg, "SOUL_CHAR_LIMIT", SOUL_CHAR_LIMIT)),
            "personality": int(getattr(cfg, "SOUL_CHAR_LIMIT", SOUL_CHAR_LIMIT)),
            "user": int(getattr(cfg, "USER_PROFILE_CHAR_LIMIT", USER_CHAR_LIMIT)),
            "memory": int(getattr(cfg, "MEMORY_NOTES_CHAR_LIMIT", MEMORY_CHAR_LIMIT)),
            "general": int(getattr(cfg, "MEMORY_NOTES_CHAR_LIMIT", MEMORY_CHAR_LIMIT)),
        }

    def _check_doc_type(self, doc_type: str) -> None:
        if doc_type not in _VALID_DOC_TYPES:
            raise ValueError(f"Unknown doc_type {doc_type!r}.")

    async def load(self, doc_type: str, name: str = "default") -> str | None:
        """Return active row content, or None when no active row exists."""
        self._check_doc_type(doc_type)
        stmt = select(ContextDocumentModel.content).where(
            ContextDocumentModel.user_id == self.user_id,
            ContextDocumentModel.doc_type == doc_type,
            ContextDocumentModel.name == name,
            ContextDocumentModel.is_active.is_(True),
        )
        result = await self.session.execute(stmt)
        row = result.first()
        return str(row[0]) if row is not None else None

    async def save(
        self,
        doc_type: str,
        content: str,
        name: str = "default",
        char_limit: int | None = None,
    ) -> None:
        """Upsert the row. Never commits, the caller owns the transaction."""
        self._check_doc_type(doc_type)
        stmt = select(ContextDocumentModel).where(
            ContextDocumentModel.user_id == self.user_id,
            ContextDocumentModel.doc_type == doc_type,
            ContextDocumentModel.name == name,
        )
        result = await self.session.execute(stmt)
        existing = result.scalars().first()
        if existing is not None:
            existing.content = content
            if char_limit is not None:
                existing.char_limit = int(char_limit)
            await self.session.flush()
            return
        row = ContextDocumentModel(
            user_id=self.user_id,
            doc_type=doc_type,
            name=name,
            content=content,
            char_limit=int(char_limit) if char_limit is not None else self._limits[doc_type],
            is_active=True,
        )
        self.session.add(row)
        try:
            await self.session.flush()
        except IntegrityError:
            await self.session.rollback()
            result = await self.session.execute(stmt)
            winner = result.scalars().first()
            if winner is None:
                raise
            winner.content = content
            if char_limit is not None:
                winner.char_limit = int(char_limit)
            await self.session.flush()

    async def delete(self, doc_type: str, name: str = "default") -> None:
        """Delete the row, no-op when absent. Never commits."""
        self._check_doc_type(doc_type)
        stmt = (
            sa_delete(ContextDocumentModel)
            .where(
                ContextDocumentModel.user_id == self.user_id,
                ContextDocumentModel.doc_type == doc_type,
                ContextDocumentModel.name == name,
            )
            .execution_options(synchronize_session=False)
        )
        await self.session.execute(stmt)
        await self.session.flush()

    async def default_char_limit(self, doc_type: str) -> int:
        """Return the character budget for a document type."""
        self._check_doc_type(doc_type)
        return self._limits[doc_type]


async def backfill_from_files(
    store: SqlContextStore,
    source: Any,
) -> dict[str, int]:
    """Copy SOUL/USER/MEMORY docs from a file MemoryStore into SQL rows.

    Reads through the file store (load_soul_raw, get_raw) and writes each
    non-empty document into context_documents. Documents with no content
    are skipped, never stored as empty rows. An existing non-empty row is
    never overwritten. Never commits, the caller owns the transaction.
    """
    counts = {"soul": 0, "user": 0, "memory": 0}
    soul_path = getattr(source, "soul_path", None)
    soul_content = source.load_soul_raw() if soul_path is not None and soul_path.exists() else ""
    docs = {
        "soul": soul_content,
        "user": source.get_raw("user"),
        "memory": source.get_raw("memory"),
    }
    for doc_type, content in docs.items():
        if not (content or "").strip():
            continue
        existing = await store.load(doc_type)
        if existing and existing.strip():
            continue
        await store.save(doc_type, content)
        counts[doc_type] = 1
    return counts


__all__ = ["SqlContextStore", "backfill_from_files"]
