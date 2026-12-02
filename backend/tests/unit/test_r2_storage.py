"""Artifact storage on R2: references, configuration, and honest failures.

The API and the worker are separate containers, so an artifact written to a
local path produced a download that returned 200 with an empty body. These
tests hold the replacement behaviour.
"""
from __future__ import annotations

import pytest

from src.config.settings import Settings
from src.integrations.storage import (
    R2ArtifactStore,
    StorageNotConfigured,
    parse_ref,
)


def _settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "APP_ENV": "test",
        "R2_ACCOUNT_ID": "",
        "R2_ACCESS_KEY_ID": "",
        "R2_SECRET_ACCESS_KEY": "",
        "R2_BUCKET": "vigil-artifacts",
    }
    base.update(overrides)
    return Settings(**base)  # type: ignore[arg-type]


def test_a_reference_round_trips() -> None:
    assert parse_ref("r2://vigil-artifacts/runs/abc/report.pdf") == (
        "vigil-artifacts",
        "runs/abc/report.pdf",
    )


def test_a_local_path_is_not_a_reference() -> None:
    assert parse_ref("/var/vigil/workspaces/delivery/x/report.pdf") is None


def test_a_reference_without_a_key_is_rejected() -> None:
    assert parse_ref("r2://vigil-artifacts") is None


def test_storage_reports_unconfigured_without_credentials() -> None:
    assert R2ArtifactStore(_settings()).configured is False


def test_storage_reports_configured_with_credentials() -> None:
    store = R2ArtifactStore(
        _settings(
            R2_ACCOUNT_ID="acc",
            R2_ACCESS_KEY_ID="key",
            R2_SECRET_ACCESS_KEY="secret",
        )
    )
    assert store.configured is True


@pytest.mark.asyncio
async def test_put_without_credentials_raises_a_clear_error() -> None:
    store = R2ArtifactStore(_settings())
    with pytest.raises(StorageNotConfigured) as caught:
        await store.put("runs/x/a.pdf", b"data", "application/pdf")
    text = str(caught.value)
    assert "R2_ACCESS_KEY_ID" in text
    assert "not configured" in text.lower()


@pytest.mark.asyncio
async def test_stream_without_credentials_raises() -> None:
    store = R2ArtifactStore(_settings())
    with pytest.raises(StorageNotConfigured):
        async for _chunk in store.stream("runs/x/a.pdf"):
            pass


@pytest.mark.asyncio
async def test_a_missing_local_file_is_an_error_not_an_empty_download(
    tmp_path,
) -> None:
    """A 200 with zero bytes looks like a successful empty file. Fail instead."""
    from src.modules.artifacts.service import ArtifactsService
    from src.config.exceptions import NotFoundError

    service = ArtifactsService(session=None, settings=_settings())  # type: ignore[arg-type]

    class Row:
        path = str(tmp_path / "gone.pdf")
        size_bytes = 123

    async def fake_get(_artifact_id):  # noqa: ANN001, ANN202
        return Row()

    service.get_artifact_by_id = fake_get  # type: ignore[assignment]

    import uuid

    with pytest.raises(NotFoundError):
        await service.get_artifact_stream(uuid.uuid4())
