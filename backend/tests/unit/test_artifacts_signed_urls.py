"""Signed artifact links: the signature is the only proof for the content route.

The token must bind one artifact, one user, one disposition and one expiry.
These tests pin the rejection cases, not only the happy path.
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
from src.modules.artifacts.signing import (
    InvalidArtifactToken,
    issue_artifact_token,
    verify_artifact_token,
)
from src.modules.auth.repository import DeviceDTO

SECRET = "unit-test-secret"
ARTIFACT = uuid4()
USER = uuid4()


def test_round_trip_returns_the_claims() -> None:
    token, expires_at = issue_artifact_token(SECRET, ARTIFACT, USER, now=1000)
    claims = verify_artifact_token(SECRET, token, ARTIFACT, now=1001)
    assert claims.artifact_id == ARTIFACT
    assert claims.user_id == USER
    assert claims.expires_at == expires_at


def test_expired_token_is_rejected() -> None:
    token, expires_at = issue_artifact_token(SECRET, ARTIFACT, USER, ttl_seconds=5, now=1000)
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token(SECRET, token, ARTIFACT, now=expires_at + 1)


def test_token_for_another_artifact_is_rejected() -> None:
    token, _ = issue_artifact_token(SECRET, ARTIFACT, USER, now=1000)
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token(SECRET, token, uuid4(), now=1001)


def test_disposition_mismatch_is_rejected() -> None:
    token, _ = issue_artifact_token(SECRET, ARTIFACT, USER, disposition="attachment", now=1000)
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token(SECRET, token, ARTIFACT, disposition="inline", now=1001)


def test_tampered_token_is_rejected() -> None:
    token, _ = issue_artifact_token(SECRET, ARTIFACT, USER, now=1000)
    payload, signature = token.split(".", 1)
    forged = payload[:-2] + ("AA" if not payload.endswith("AA") else "BB")
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token(SECRET, f"{forged}.{signature}", ARTIFACT, now=1001)


def test_another_secret_is_rejected() -> None:
    token, _ = issue_artifact_token(SECRET, ARTIFACT, USER, now=1000)
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token("other-secret", token, ARTIFACT, now=1001)


def test_malformed_token_is_rejected() -> None:
    with pytest.raises(InvalidArtifactToken):
        verify_artifact_token(SECRET, "not-a-token", ARTIFACT)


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
async def test_sign_then_content_returns_the_bytes(tmp_path: Path) -> None:
    target = tmp_path / "report.txt"
    target.write_text("signed body", encoding="utf-8")
    service = ArtifactsService(session=None, settings=Settings(SECRET_KEY=SECRET))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=uuid4(),
            kind="document",
            path=str(target),
            size_bytes=11,
            user_id=USER,
        )
    )

    async with _client(service, USER) as client:
        signed = await client.post(
            f"/api/v1/artifacts/{saved.id}/sign", json={"disposition": "inline"}
        )
        assert signed.status_code == 200
        url = signed.json()["url"]

        content = await client.get(url)
        assert content.status_code == 200
        assert content.text == "signed body"
        assert content.headers["cache-control"] == "private, max-age=3600"

        tampered = await client.get(url.replace("token=", "token=x"))
        assert tampered.status_code == 403

    async with _client(service, uuid4()) as client:
        denied = await client.post(f"/api/v1/artifacts/{saved.id}/sign", json={})
        assert denied.status_code == 404
