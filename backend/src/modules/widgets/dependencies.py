"""Widgets module dependencies."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.dependencies import get_db_session
from src.modules.widgets.service import WidgetsService


def get_widgets_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> WidgetsService:
    """Dependency provider for WidgetsService."""
    return WidgetsService(session=session, settings=settings)
