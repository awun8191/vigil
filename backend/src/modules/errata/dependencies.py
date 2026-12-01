"""FastAPI dependency providers for the errata ledger module."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.dependencies import get_db_session
from src.modules.errata.service import ErrataService


def get_errata_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> ErrataService:
    """Dependency provider returning an ErrataService bound to the current DB session."""
    return ErrataService(session=session, settings=settings)
