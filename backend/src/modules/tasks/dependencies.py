"""Tasks module dependency provider."""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.modules.tasks.service import TasksService


def get_tasks_service(
    session: AsyncSession,
    settings: Settings,
) -> TasksService:
    """Dependency provider for TasksService."""
    return TasksService(session=session, settings=settings)
