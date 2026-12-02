"""Tests for shared Modal workspace volume sync and artifact fallbacks."""
from __future__ import annotations

from pathlib import Path
import sys
from typing import AsyncIterator
from uuid import uuid4

import pytest

from src.config.exceptions import NotFoundError
from src.config.settings import Settings
from src.integrations import workspace_volume
from src.modules.artifacts.repository import ArtifactCreateDTO
from src.modules.artifacts.service import ArtifactsService


def _settings(base_path: Path) -> Settings:
    return Settings(APP_ENV="test", WORKSPACE_BASE_PATH=str(base_path))


def test_relative_volume_path_maps_workspace_files_and_rejects_escapes(
    tmp_path: Path,
) -> None:
    base = tmp_path / "workspaces"
    inside = base / "delivery" / "run-1" / "report.pdf"
    outside = tmp_path / "other" / "secret.txt"

    assert workspace_volume.relative_volume_path(inside, base) == "delivery/run-1/report.pdf"
    assert workspace_volume.relative_volume_path(base, base) is None
    assert workspace_volume.relative_volume_path(outside, base) is None


@pytest.mark.asyncio
async def test_volume_helpers_are_noops_outside_modal(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("MODAL_TASK_ID", raising=False)
    monkeypatch.delenv("MODAL_ENVIRONMENT", raising=False)

    assert await workspace_volume.commit_workspace_volume() is False
    assert await workspace_volume.reload_workspace_volume() is False
    assert (
        await workspace_volume.read_workspace_volume_bytes(
            tmp_path / "workspaces" / "a.txt", tmp_path / "workspaces"
        )
        is None
    )


@pytest.mark.asyncio
async def test_artifacts_service_reads_from_modal_volume_when_reload_cannot_run(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """When another request holds an open file and blocks reload(), volume read_file still serves."""
    base = tmp_path / "workspaces"
    target = base / "delivery" / "run-1" / "report.md"
    payload = b"# Election Brief\n\nFull markdown body."
    calls: list[str] = []

    class FakeVolume:
        @staticmethod
        def from_name(name: str) -> "FakeVolume":
            assert name == "vigil-workspaces"
            return FakeVolume()

        class _Reload:
            async def aio(self) -> None:
                calls.append("reload")
                raise RuntimeError("there are open files preventing the operation")

        reload = _Reload()

        class _ReadFile:
            async def aio(self, rel: str) -> AsyncIterator[bytes]:
                calls.append(f"read:{rel}")
                if rel != "delivery/run-1/report.md":
                    raise FileNotFoundError(rel)
                yield payload[:10]
                yield payload[10:]

        read_file = _ReadFile()

    fake_modal = type(sys)("modal")
    fake_modal.Volume = FakeVolume  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-api")
    monkeypatch.delenv("WORKSPACE_VOLUME_DISABLED", raising=False)

    service = ArtifactsService(session=None, settings=_settings(base))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=uuid4(),
            kind="document",
            path=str(target),
            size_bytes=len(payload),
            preview=None,
        )
    )

    chunks, filename, _, size_bytes = await service.get_artifact_stream(saved.id)
    assert filename == "report.md"
    assert size_bytes == len(payload)
    assert b"".join([c async for c in chunks]) == payload

    extracted = await service.get_artifact_text(saved.id)
    assert extracted == payload.decode("utf-8")
    assert "read:delivery/run-1/report.md" in calls


@pytest.mark.asyncio
async def test_artifacts_service_reloads_local_volume_when_materialized(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """When reload() materializes a committed file locally, local disk streaming works."""
    base = tmp_path / "workspaces"
    target = base / "delivery" / "run-2" / "shot.png"
    png_bytes = b"\x89PNG\r\n\x1a\nfake-shot"

    class FakeVolume:
        @staticmethod
        def from_name(name: str) -> "FakeVolume":
            return FakeVolume()

        class _Reload:
            async def aio(self) -> None:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(png_bytes)

        reload = _Reload()

        class _ReadFile:
            async def aio(self, rel: str) -> AsyncIterator[bytes]:
                raise AssertionError("should stream from reloaded local mount")
                yield b""  # pragma: no cover

        read_file = _ReadFile()

    fake_modal = type(sys)("modal")
    fake_modal.Volume = FakeVolume  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-api")
    monkeypatch.delenv("WORKSPACE_VOLUME_DISABLED", raising=False)

    service = ArtifactsService(session=None, settings=_settings(base))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=uuid4(),
            kind="screenshot",
            path=str(target),
            size_bytes=len(png_bytes),
            preview=None,
        )
    )

    chunks, filename, media_type, size_bytes = await service.get_artifact_stream(saved.id)
    assert filename == "shot.png"
    assert media_type == "image/png"
    assert size_bytes == len(png_bytes)
    assert b"".join([c async for c in chunks]) == png_bytes


@pytest.mark.asyncio
async def test_artifacts_service_missing_in_volume_raises_not_found(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    base = tmp_path / "workspaces"
    target = base / "delivery" / "run-3" / "gone.md"

    class FakeVolume:
        @staticmethod
        def from_name(name: str) -> "FakeVolume":
            return FakeVolume()

        class _Reload:
            async def aio(self) -> None:
                return None

        reload = _Reload()

        class _ReadFile:
            async def aio(self, rel: str) -> AsyncIterator[bytes]:
                if False:
                    yield b""
                raise FileNotFoundError(rel)

        read_file = _ReadFile()

    fake_modal = type(sys)("modal")
    fake_modal.Volume = FakeVolume  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setenv("MODAL_TASK_ID", "ta-api")
    monkeypatch.delenv("WORKSPACE_VOLUME_DISABLED", raising=False)

    service = ArtifactsService(session=None, settings=_settings(base))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=uuid4(),
            kind="document",
            path=str(target),
            size_bytes=42,
            preview=None,
        )
    )

    with pytest.raises(NotFoundError, match="not on this server"):
        await service.get_artifact_stream(saved.id)

    with pytest.raises(NotFoundError, match="missing"):
        await service.get_artifact_text(saved.id)
