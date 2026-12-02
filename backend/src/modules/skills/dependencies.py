"""Skills module dependencies."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.modules.skills.service import SkillsService
from src.dependencies import get_db_session


def get_skills_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> SkillsService:
    """Dependency provider for SkillsService."""
    return SkillsService(session=session, settings=settings)
