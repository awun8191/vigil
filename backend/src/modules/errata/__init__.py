"""Errata ledger domain module for capturing and clustering user dissatisfaction."""
from __future__ import annotations

from src.modules.errata.data import (
    ErrataClusterResponse,
    ErrataCreateRequest,
    ErrataEntryResponse,
)
from src.modules.errata.dependencies import get_errata_service
from src.modules.errata.repository import (
    ErrataClusterDTO,
    ErrataCreateDTO,
    ErrataEntryDTO,
    ErrataRepository,
)
from src.modules.errata.router import build_errata_router
from src.modules.errata.service import ErrataService

__all__ = [
    "ErrataClusterDTO",
    "ErrataClusterResponse",
    "ErrataCreateDTO",
    "ErrataCreateRequest",
    "ErrataEntryDTO",
    "ErrataEntryResponse",
    "ErrataRepository",
    "ErrataService",
    "build_errata_router",
    "get_errata_service",
]
