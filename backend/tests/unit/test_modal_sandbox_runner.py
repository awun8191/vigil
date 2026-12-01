"""Unit tests for the Modal sandbox runner.

These are pure. Nothing here reaches the Modal API, so the suite stays fast and
deterministic; the live round trip lives in
``tests/integration/test_modal_sandbox_live.py``.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from src.config.settings import Settings
from src.integrations.sandbox.contract import MAX_STREAM_BYTES, SandboxSpec
from src.integrations.sandbox.modal import (
    MODAL_MIN_MEMORY_MB,
    ModalSandboxRunner,
    _strip_image_ref,
)

ALLOWED_IMAGE = "vigil-sandbox:latest"


@pytest.fixture()
def runner(tmp_path: Path) -> ModalSandboxRunner:
    settings = Settings(SANDBOX_IMAGE=ALLOWED_IMAGE, APP_ENV="test")
    return ModalSandboxRunner(
        settings, app_name="vigil-test", artifact_dir=tmp_path / "artifacts"
    )


# --- image reference handling -----------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("vigil-sandbox:latest", "vigil-sandbox"),
        ("vigil-sandbox", "vigil-sandbox"),
        ("registry.example:5000/vigil", "registry.example:5000/vigil"),
        ("registry.example:5000/vigil:tag", "registry.example:5000/vigil"),
        ("vigil@sha256:abc123", "vigil"),
        ("  ", ""),
    ],
)
def test_strip_image_ref(raw: str, expected: str) -> None:
    assert _strip_image_ref(raw) == expected


def test_runner_defaults_from_settings() -> None:
    settings = Settings(SANDBOX_IMAGE=ALLOWED_IMAGE, APP_ENV="test")
    runner = ModalSandboxRunner(settings)
    assert runner.image_name == "vigil-sandbox"
    assert runner.app_name == settings.MODAL_SANDBOX_APP
    assert runner.idle_timeout == settings.MODAL_IDLE_TIMEOUT_SECONDS
    assert ALLOWED_IMAGE in runner.allowed_images


# --- request boundary: the same validation the Docker runner applies ---------------


def test_validate_spec_rejects_unknown_keys(runner: ModalSandboxRunner) -> None:
    payload = {
        "image": ALLOWED_IMAGE,
        "command": ["true"],
        "HostConfig": {"Binds": ["/:/host"]},
    }
    with pytest.raises(ValueError):
        runner.validate_spec(payload)


def test_validate_spec_rejects_bind_mounts(runner: ModalSandboxRunner) -> None:
    with pytest.raises(ValueError):
        runner.validate_spec({"image": ALLOWED_IMAGE, "binds": ["/:/host"]})


def test_validate_spec_rejects_unlisted_image(runner: ModalSandboxRunner) -> None:
    with pytest.raises(ValueError):
        runner.validate_spec({"image": "evil:latest", "command": ["true"]})


def test_validate_spec_accepts_spec_instance(runner: ModalSandboxRunner) -> None:
    spec = SandboxSpec.from_payload(
        {"image": ALLOWED_IMAGE, "command": ["ls", "-la"]},
        allowed_images=[ALLOWED_IMAGE],
    )
    validated = runner.validate_spec(spec)
    # Rebuilt by value, exactly as the Docker runner does, not passed through.
    assert validated == spec
    assert validated.command == ["ls", "-la"]


# --- limit mapping ----------------------------------------------------------------


def test_limits_block_network_by_default(runner: ModalSandboxRunner) -> None:
    validated = runner.validate_spec(
        {"image": ALLOWED_IMAGE, "command": ["sleep", "1"], "network": "none"}
    )
    limits = runner._limits(validated)
    assert limits["block_network"] is True
    assert limits["timeout"] == validated.timeout_seconds
    assert limits["cpu"] == float(validated.cpu_quota)


def test_limits_allow_network_only_when_speced(runner: ModalSandboxRunner) -> None:
    validated = runner.validate_spec(
        {"image": ALLOWED_IMAGE, "command": ["sleep", "1"], "network": "bridge"}
    )
    assert runner._limits(validated)["block_network"] is False


def test_limits_floor_memory_at_modal_minimum(runner: ModalSandboxRunner) -> None:
    validated = runner.validate_spec(
        {"image": ALLOWED_IMAGE, "command": ["sleep", "1"], "memory_mb": 64}
    )
    limits = runner._limits(validated)
    assert limits["memory"] == MODAL_MIN_MEMORY_MB
    assert limits["memory"] >= validated.memory_mb


def test_limits_pass_through_larger_memory(runner: ModalSandboxRunner) -> None:
    validated = runner.validate_spec(
        {"image": ALLOWED_IMAGE, "command": ["sleep", "1"], "memory_mb": 512}
    )
    assert runner._limits(validated)["memory"] == 512


# --- container id validation -------------------------------------------------------


@pytest.mark.parametrize(
    "bad",
    ["", "   ", "abc; rm -rf /", "../escape", "has space", "bad\x00id"],
)
def test_check_id_rejects_bad_ids(bad: str) -> None:
    with pytest.raises(ValueError):
        ModalSandboxRunner._check_id(bad)


def test_check_id_accepts_a_modal_id() -> None:
    assert (
        ModalSandboxRunner._check_id("sb-01M8SPE06T4JQK0S7RNRX4HKSF")
        == "sb-01M8SPE06T4JQK0S7RNRX4HKSF"
    )


# --- capped output with artifact spill ----------------------------------------------


def test_spill_keeps_cap_in_memory_and_writes_the_rest(
    runner: ModalSandboxRunner,
) -> None:
    # Same contract as stream_exec: first cap_bytes stay in memory, the rest
    # goes to the artifact.
    full = "a" * (MAX_STREAM_BYTES + 500)
    kept, ref = runner._spill("stdout", full)

    assert len(kept) == MAX_STREAM_BYTES
    assert ref is not None
    assert ref.stream == "stdout"
    assert Path(ref.path).is_file()
    assert Path(ref.path).read_text(encoding="utf-8") == "a" * 500
    assert ref.byte_size == 500
    assert ref.total_bytes == MAX_STREAM_BYTES + 500
    assert ref.discarded_bytes == 500
    # The overflow lands in the runner's artifact directory, not a temp path.
    assert Path(ref.path).parent == runner.artifact_dir


def test_spill_leaves_small_output_alone(runner: ModalSandboxRunner) -> None:
    kept, ref = runner._spill("stderr", "small")
    assert kept == "small"
    assert ref is None
    assert not runner.artifact_dir.exists()


def test_spill_marks_both_streams_independently(runner: ModalSandboxRunner) -> None:
    big = "x" * (MAX_STREAM_BYTES + 1)
    _, out_ref = runner._spill("stdout", big)
    _, err_ref = runner._spill("stderr", big)
    assert out_ref is not None and err_ref is not None
    assert out_ref.stream == "stdout"
    assert err_ref.stream == "stderr"
    assert out_ref.path != err_ref.path


# --- factory gate: the backend is actually selected ---------------------------------


def test_default_backend_is_docker() -> None:
    assert Settings().SANDBOX_BACKEND == "docker"


def test_modal_backend_yields_the_real_modal_runner_not_the_stub() -> None:
    from src.dependencies import get_sandbox_runner

    runner = get_sandbox_runner(settings=Settings(SANDBOX_BACKEND="modal", APP_ENV="test"))
    assert isinstance(runner, ModalSandboxRunner)


def test_modal_backend_is_not_a_silent_success_stub() -> None:
    # The stub answers exit_code=0 and is_healthy()=True for every command, so a
    # wrong selection would look like a working sandbox. Assert against it.
    from src.dependencies import _StubSandboxRunner, get_sandbox_runner

    runner = get_sandbox_runner(settings=Settings(SANDBOX_BACKEND="modal", APP_ENV="test"))
    assert not isinstance(runner, _StubSandboxRunner)


def test_default_backend_still_yields_the_docker_runner() -> None:
    from src.dependencies import get_sandbox_runner
    from src.integrations.sandbox.sandbox import SandboxRunner

    runner = get_sandbox_runner(settings=Settings(APP_ENV="test"))
    assert isinstance(runner, SandboxRunner)


def test_unknown_backend_fails_loudly() -> None:
    from src.dependencies import get_sandbox_runner

    settings = Settings(APP_ENV="test")
    object.__setattr__(settings, "SANDBOX_BACKEND", "gvisor")
    with pytest.raises(RuntimeError, match="SANDBOX_BACKEND"):
        get_sandbox_runner(settings=settings)


def test_modal_backend_fails_closed_when_the_module_is_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # An operator who asked for Modal must never fall through to the stub.
    from src import dependencies

    monkeypatch.setitem(
        dependencies._SANDBOX_MODULES, "modal", "src.integrations.sandbox.does_not_exist"
    )
    settings = Settings(SANDBOX_BACKEND="modal", APP_ENV="test")
    with pytest.raises(RuntimeError, match="did not load"):
        dependencies.get_sandbox_runner(settings=settings)
