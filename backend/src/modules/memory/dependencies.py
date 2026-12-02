"""Memory module dependencies."""
from __future__ import annotations

from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.modules.memory.repository import ContextStore
from src.modules.memory.service import MemoryService
from src.dependencies import get_db_session


def get_memory_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> MemoryService:
    """Dependency provider for MemoryService."""
    return MemoryService(session=session, settings=settings)


def build_context_store(
    settings: Settings,
    *,
    session: AsyncSession | None = None,
    user_id: UUID | None = None,
) -> ContextStore:
    """Build the curated context store selected by settings.

    Returns a FileContextStore for CONTEXT_STORE="file". For "sql" it
    requires both session and user_id and raises ValueError otherwise,
    since silently falling back to files would hide a deployment mistake.
    """
    backend = (getattr(settings, "CONTEXT_STORE", "file") or "file").strip().lower()
    if backend == "sql":
        if session is None:
            raise ValueError(
                "CONTEXT_STORE='sql' requires a database session, got None."
            )
        if user_id is None:
            raise ValueError(
                "CONTEXT_STORE='sql' requires a user_id, got None."
            )
        from src.modules.memory.sql_context import SqlContextStore

        return SqlContextStore(session, user_id, settings=settings)
    from src.modules.memory.file_context import FileContextStore

    return FileContextStore(settings=settings)


__all__ = ["build_context_store", "get_memory_service"]
