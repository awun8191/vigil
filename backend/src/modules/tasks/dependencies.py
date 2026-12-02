"""Tasks module dependencies."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.dependencies import get_db_session
from src.modules.tasks.service import TasksService


def get_tasks_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> TasksService:
    """Dependency provider for TasksService."""
    return TasksService(session=session, settings=settings)
