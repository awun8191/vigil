"""One user's artifacts are invisible to another user on every read route.

Before this card the routes resolved a device but never compared its user to
the owner of the run, so any paired device could read any artifact by UUID.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI

from src.config.exceptions import register_exception_handlers
from src.config.settings import Settings
from src.dependencies import get_artifacts_service, get_current_device
from src.modules.artifacts.repository import ArtifactCreateDTO
from src.modules.artifacts.router import build_artifacts_router
from src.modules.artifacts.service import ArtifactsService
from src.modules.auth.repository import DeviceDTO

SECRET = "unit-test-secret"


def _device(user_id: UUID) -> DeviceDTO:
    now = datetime.now(timezone.utc)
    return DeviceDTO(
        id=uuid4(),
        user_id=user_id,
        name="test",
        token_hash="x",
        push_token=None,
        last_seen_at=now,
        revoked_at=None,
        created_at=now,
    )


def _client(service: ArtifactsService, user_id: UUID) -> httpx.AsyncClient:
    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(build_artifacts_router(Settings(SECRET_KEY=SECRET)), prefix="/api/v1")
    app.dependency_overrides[get_artifacts_service] = lambda: service
    app.dependency_overrides[get_current_device] = lambda: _device(user_id)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_another_user_cannot_read_an_artifact(tmp_path: Path) -> None:
    target = tmp_path / "private.txt"
    target.write_text("owner only", encoding="utf-8")
    owner, stranger = uuid4(), uuid4()
    run_id = uuid4()
    service = ArtifactsService(session=None, settings=Settings(SECRET_KEY=SECRET))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=run_id,
            kind="document",
            path=str(target),
            size_bytes=10,
            user_id=owner,
        )
    )

    routes = [
        f"/api/v1/artifacts/{saved.id}",
        f"/api/v1/artifacts/{saved.id}/download",
        f"/api/v1/artifacts/{saved.id}/stream",
        f"/api/v1/artifacts/{saved.id}/text",
    ]

    async with _client(service, stranger) as client:
        for route in routes:
            assert (await client.get(route)).status_code == 404, route
        listed = await client.get(f"/api/v1/artifacts/run/{run_id}")
        assert listed.status_code == 200
        assert listed.json() == []

    async with _client(service, owner) as client:
        for route in routes:
            assert (await client.get(route)).status_code == 200, route
        listed = await client.get(f"/api/v1/artifacts/run/{run_id}")
        assert [row["id"] for row in listed.json()] == [str(saved.id)]
