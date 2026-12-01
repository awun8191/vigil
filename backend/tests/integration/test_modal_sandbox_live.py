"""Live Modal round trip for the Modal sandbox runner.

This test reaches the real Modal API with the published ``vigil-sandbox`` image.
It proves the runner a worker would construct end to end, which no mock can do.

It skips when this machine holds no Modal credentials, so CI stays green without
secrets. Run it locally after ``modal token set``.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from src.config.settings import Settings
from src.integrations.sandbox.modal import ModalSandboxRunner

_HOME_TOML = Path.home() / ".modal.toml"

_CREDENTIALS = bool(os.environ.get("MODAL_TOKEN_ID") and os.environ.get("MODAL_TOKEN_SECRET")) or _HOME_TOML.is_file()

pytestmark = pytest.mark.skipif(
    not _CREDENTIALS,
    reason=(
        "no Modal credentials: run `modal token set --token-id ... "
        "--token-secret ...` or set MODAL_TOKEN_ID/MODAL_TOKEN_SECRET"
    ),
)


@pytest.fixture()
def runner(tmp_path: Path) -> ModalSandboxRunner:
    settings = Settings(APP_ENV="test")
    return ModalSandboxRunner(settings, artifact_dir=tmp_path / "artifacts")


@pytest.mark.asyncio
async def test_is_healthy_reaches_the_real_api(runner: ModalSandboxRunner) -> None:
    assert await runner.is_healthy() is True


@pytest.mark.asyncio
async def test_full_round_trip_on_modal(runner: ModalSandboxRunner, tmp_path: Path) -> None:
    """Create, exec, read and write files, snapshot, restore, stop.

    A failure at any step means the runner cannot stand in for the Docker one,
    because each step maps a Protocol method the application depends on.
    """
    container = await runner.create_container("live-test", timeout_seconds=300)
    cid = container.container_id
    try:
        # A real Modal id, not a fake success. The stub would have returned
        # exit_code=0 without ever contacting Modal.
        assert cid.startswith("sb-"), f"expected a Modal sandbox id, got {cid!r}"
        assert container.workspace_path == "/workspace"

        result = await runner.execute_command(cid, ["sh", "-c", "echo modal-live && exit 7"])
        assert result.exit_code == 7, result
        assert "modal-live" in result.stdout
        assert result.duration_ms > 0

        # argv, no shell: a shell metacharacter stays literal.
        literal = await runner.execute_command(cid, ["echo", "$HOME", ";", "ls"])
        assert literal.exit_code == 0
        assert "$HOME" in literal.stdout

        await runner.write_file(cid, "/workspace/probe.txt", b"payload-live")
        assert await runner.read_file(cid, "/workspace/probe.txt") == b"payload-live"

        # Snapshot must move real bytes, not a text-decoded tarball.
        tar_path = tmp_path / "workspace.tar"
        size = await runner.snapshot_workspace(cid, str(tar_path))
        assert size > 0
        assert tar_path.is_file() and tar_path.stat().st_size > 0
        assert Path(str(tar_path) + ".sha256").is_file()

        # Change a captured file, then restore and confirm the snapshot state
        # comes back. tar extract overwrites, so this is the observable effect.
        await runner.write_file(cid, "/workspace/probe.txt", b"modified-after-snapshot")
        assert await runner.read_file(cid, "/workspace/probe.txt") == b"modified-after-snapshot"

        await runner.restore_workspace(cid, str(tar_path))
        assert await runner.read_file(cid, "/workspace/probe.txt") == b"payload-live"

        # Cap behaviour against real output above MAX_STREAM_BYTES.
        big = await runner.execute_command(
            cid, ["python3", "-c", "print('y' * 400000)"], timeout_seconds=120
        )
        assert big.exit_code == 0
        if big.stdout_truncated:
            assert len(big.stdout) > 0
            assert big.artifacts, "truncated output must reference an artifact"
    finally:
        await runner.stop_and_remove(cid)
