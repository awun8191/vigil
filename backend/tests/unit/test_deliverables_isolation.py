"""Deliverables are immutable and outside the sandbox workspace."""
from __future__ import annotations

import hashlib
from pathlib import Path
from uuid import uuid4

import pytest

from src.config.settings import Settings
from src.integrations.sandbox.contract import (
    DELIVERABLES_CONTAINER_PATH,
    assert_deliverables_not_mounted,
    sandbox_mount_targets,
)
from src.modules.artifacts.repository import ArtifactCreateDTO
from src.modules.artifacts.service import ArtifactsService
from src.modules.runs.tools import ToolContext


class _FakeRunner:
    def __init__(self, files: dict[str, bytes]) -> None:
        self.files = dict(files)
        self.calls: list[str] = []

    async def read_file(self, container_id: str, path: str) -> bytes:
        self.calls.append(f"read:{path}")
        if path not in self.files:
            raise FileNotFoundError(path)
        return self.files[path]

    async def write_file(self, container_id: str, path: str, content: bytes) -> None:
        self.calls.append(f"write:{path}")
        self.files[path] = content


def test_deliverables_container_path_is_not_mounted() -> None:
    targets = sandbox_mount_targets()
    assert DELIVERABLES_CONTAINER_PATH not in targets
    assert_deliverables_not_mounted()
    assert_deliverables_not_mounted(DELIVERABLES_CONTAINER_PATH)


def test_deliverables_inside_workspace_is_allowed(tmp_path: Path) -> None:
    """The volume is mounted at the workspace base, so the root must be below it."""
    base = tmp_path / "workspaces"
    settings = Settings(
        APP_ENV="test",
        WORKSPACE_BASE_PATH=str(base),
        DELIVERABLES_ROOT=str(base / "delivery"),
    )
    assert settings.DELIVERABLES_ROOT == str(base / "delivery")


def test_deliverables_above_workspace_is_rejected(tmp_path: Path) -> None:
    base = tmp_path / "workspaces"
    with pytest.raises(ValueError):
        Settings(
            APP_ENV="test",
            WORKSPACE_BASE_PATH=str(base),
            DELIVERABLES_ROOT=str(base.parent),
        )


def test_deliverables_root_defaults_on_the_workspace_mount() -> None:
    settings = Settings(APP_ENV="test")
    ws = Path(settings.WORKSPACE_BASE_PATH).resolve(strict=False)
    dl = Path(settings.DELIVERABLES_ROOT).resolve(strict=False)
    assert dl != ws
    assert ws in dl.parents


@pytest.mark.asyncio
async def test_copy_happens_after_volume_sync(tmp_path: Path, monkeypatch) -> None:
    from src.modules.runs.tools import delivery as delivery_mod

    order: list[str] = []
    payload = b"collected evidence v1"

    async def fake_sync() -> bool:
        order.append("sync")
        return True

    orig_write = delivery_mod._write

    def spy_write(directory: Path, name: str, data: bytes) -> Path:
        order.append("copy")
        return orig_write(directory, name, data)

    monkeypatch.setattr(delivery_mod, "sync_workspace_volume", fake_sync)
    monkeypatch.setattr(delivery_mod, "_write", spy_write)

    runner = _FakeRunner({"report.csv": payload})
    user_id = uuid4()
    context = ToolContext(
        runner=runner,  # type: ignore[arg-type]
        container_id="run-1",
        delivery_dir=tmp_path / "legacy",
        user_id=user_id,
        deliverables_root=tmp_path / "deliverables",
    )
    result = await delivery_mod.deliver_file(
        delivery_mod.DeliverFileArgs(path="report.csv"), context
    )
    assert result.ok is True
    assert order == ["sync", "copy"]
    target = Path(result.artifact_ref or "")
    assert target.is_file()
    assert target.read_bytes() == payload
    assert f"users/{user_id}/{result.content['artifact_id']}" in str(target)


@pytest.mark.asyncio
async def test_delivered_bytes_survive_source_edit(tmp_path: Path) -> None:
    from src.modules.runs.tools import delivery as delivery_mod

    payload = b"original bytes"
    runner = _FakeRunner({"brief.md": payload})
    user_id = uuid4()
    context = ToolContext(
        runner=runner,  # type: ignore[arg-type]
        container_id="run-1",
        delivery_dir=tmp_path / "legacy",
        user_id=user_id,
        deliverables_root=tmp_path / "deliverables",
        run_id=uuid4(),
        session=None,
    )
    result = await delivery_mod.deliver_file(
        delivery_mod.DeliverFileArgs(path="brief.md"), context
    )
    assert result.ok is True
    target = Path(result.artifact_ref or "")
    assert target.read_bytes() == payload

    runner.files["brief.md"] = b"edited after delivery"
    assert target.read_bytes() == payload

    digest = hashlib.sha256(payload).hexdigest()
    assert result.content["sha256"] == digest
    assert result.content["size_bytes"] == len(payload)

    service = ArtifactsService(session=None, settings=Settings(APP_ENV="test"))
    saved = await service.save_artifact(
        ArtifactCreateDTO(
            run_id=uuid4(),
            kind="document",
            path=str(target),
            size_bytes=len(payload),
            sha256=digest,
            id=__import__("uuid").UUID(result.content["artifact_id"]),
        )
    )
    assert saved.sha256 == digest
    assert saved.size_bytes == len(payload)
    assert saved.id == __import__("uuid").UUID(result.content["artifact_id"])
