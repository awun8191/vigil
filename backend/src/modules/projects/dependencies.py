"""Projects module dependencies."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.dependencies import get_db_session
from src.modules.projects.service import ProjectsService


def get_projects_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> ProjectsService:
    """Dependency provider for ProjectsService."""
    return ProjectsService(session=session, settings=settings)
