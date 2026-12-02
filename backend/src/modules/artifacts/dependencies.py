"""Artifacts module dependencies."""
from __future__ import annotations

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings, get_settings
from src.modules.artifacts.service import ArtifactsService
from src.dependencies import get_db_session


def get_artifacts_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> ArtifactsService:
    """Dependency provider for ArtifactsService."""
    return ArtifactsService(session=session, settings=settings)
