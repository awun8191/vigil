"""Errata ledger router exposing capture, listing, 14-day clustering, and resolution."""
from __future__ import annotations

from typing import Any

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from src.config.exceptions import NotFoundError
from src.config.router import resolve_router
from src.config.settings import Settings
from src.dependencies import get_current_user, get_errata_service
from src.modules.auth.repository import UserDTO
from src.modules.errata.data import (
    ErrataClusterResponse,
    ErrataCreateRequest,
    ErrataEntryResponse,
)
from src.modules.errata.repository import ErrataCreateDTO
from src.modules.errata.service import ErrataService


def build_errata_router(settings: Settings, target: Any | None = None) -> APIRouter:
    """Build and configure the /errata APIRouter instance."""
    router = resolve_router(target, prefix="/errata", tags=["Errata"])

    @router.get(
        "",
        response_model=list[ErrataEntryResponse],
        status_code=status.HTTP_200_OK,
        summary="List Errata Entries",
    )
    async def list_errata(
        unresolved_only: bool = Query(default=False),
        days: int | None = Query(default=None, ge=1, le=365),
        limit: int = Query(default=100, ge=1, le=250),
        service: ErrataService = Depends(get_errata_service),
        user: UserDTO = Depends(get_current_user),
    ) -> list[ErrataEntryResponse]:
        items = await service.list_entries(
            user.id, unresolved_only=unresolved_only, since_days=days, limit=limit
        )
        return [ErrataEntryResponse.model_validate(item) for item in items]

    @router.get(
        "/clusters",
        response_model=list[ErrataClusterResponse],
        status_code=status.HTTP_200_OK,
        summary="Cluster Recent Unresolved Errata",
    )
    async def list_errata_clusters(
        days: int = Query(default=14, ge=1, le=90),
        service: ErrataService = Depends(get_errata_service),
        user: UserDTO = Depends(get_current_user),
    ) -> list[ErrataClusterResponse]:
        clusters = await service.cluster_recent_errata(user.id, window_days=days)
        return [ErrataClusterResponse.model_validate(c) for c in clusters]

    @router.post(
        "",
        response_model=ErrataEntryResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Create Errata Entry",
    )
    async def create_errata(
        payload: ErrataCreateRequest,
        service: ErrataService = Depends(get_errata_service),
        user: UserDTO = Depends(get_current_user),
    ) -> ErrataEntryResponse:
        entry = await service.record_errata(
            ErrataCreateDTO(
                user_id=user.id,
                verbatim_text=payload.verbatim_text,
                subsystem=payload.subsystem,
                severity=payload.severity,
                run_id=payload.run_id,
                card_id=payload.card_id,
            )
        )
        return ErrataEntryResponse.model_validate(entry)

    @router.post(
        "/{errata_id}/resolve",
        response_model=ErrataEntryResponse,
        status_code=status.HTTP_200_OK,
        summary="Resolve Errata Entry",
    )
    async def resolve_errata(
        errata_id: UUID,
        service: ErrataService = Depends(get_errata_service),
        user: UserDTO = Depends(get_current_user),
    ) -> ErrataEntryResponse:
        resolved = await service.resolve_entry(errata_id, user.id)
        if resolved is None:
            raise NotFoundError(f"Errata entry {errata_id} not found")
        return ErrataEntryResponse.model_validate(resolved)

    return router
