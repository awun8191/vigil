"""Modal sandbox runner: the Path 1 implementation of ``SandboxRunnerProtocol``.

Why this exists
---------------
The Docker runner needs ``/var/run/docker.sock``, which ties the worker to a host
with a Docker daemon. This module runs the same work in a Modal sandbox, so the
worker can run anywhere with outbound HTTPS and no socket at all.

Select it with ``SANDBOX_BACKEND=modal``. The default stays ``docker`` so no
existing deployment changes behaviour by upgrading.

What maps, and what does not
----------------------------
The request boundary is unchanged: ``validate_spec`` still applies
``SandboxSpec`` with ``extra="forbid"`` and the image allowlist, so a privileged
payload or a bind mount is still rejected before anything is created.

The limits map directly:

========================  ================================
``SandboxSpec``           Modal ``Sandbox.create``
========================  ================================
``memory_mb``             ``memory=`` (MiB, floored)
``cpu_quota``             ``cpu=`` (fractional vCPU)
``network: none``         ``block_network=True``
``network: bridge``       ``block_network=False``
``timeout_seconds``       ``timeout=``
``command``               positional args
========================  ================================

The Docker *security* policy does not map, and this module does not pretend
otherwise. ``cap_drop``, ``security_opt``, ``read_only``, ``pids_limit``,
``tmpfs noexec`` and ``user=`` are Docker concepts. A Modal sandbox is a gVisor
microVM, so those flags have no equivalent here, and they are not simulated.
Request validation still holds every ``SandboxSpec`` invariant, because those
are schema checks rather than runner behaviour. Modal's gVisor isolation is the
security boundary on this path.

Measured call forms (modal 1.7.0, live account, 2026-12-01)
------------------------------------------------------------
Several Modal methods reject the obvious spelling, so each one below is written
against a probe that ran a real sandbox rather than against documentation:

* ``await modal.Client.from_env.aio()``. Awaiting ``Client.from_env()`` raises
  ``TypeError: 'Client' object can't be awaited``.
* ``await modal.App.lookup.aio(name, create_if_missing=True)``. A sandbox created
  outside a Modal container **requires** an app, else ``InvalidError``.
* ``await modal.Sandbox.create.aio(*command, app=..., ...)`` takes the command as
  positional arguments.
* ``proc.returncode`` is a plain ``int``. Awaiting it raises.
* ``proc.stdout.read.aio()`` works, while ``await proc.stderr.read()`` raises
  ``TypeError: 'str' object can't be awaited`` because the direct call already
  returns the value. ``_read_stream`` handles both spellings.
* ``filesystem.write_bytes.aio(data, remote_path)`` takes the data **first**.
* Output streams are **text**, so a tarball never travels through them. Snapshot
  and restore write to a file inside the sandbox and move bytes with
  ``copy_to_local`` / ``copy_from_local``, which the probe round-tripped.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any, Mapping, Sequence

import modal

from src.config.settings import Settings, get_settings
from src.integrations.repositories import SandboxContainerDTO
from src.integrations.sandbox.archive import (
    read_checksum_sidecar,
    record_archive,
    verify_archive,
    write_checksum_sidecar,
)
from src.integrations.sandbox.contract import (
    MAX_STREAM_BYTES,
    SANDBOX_CONTAINER_ENV,
    WORKSPACE_PATH,
    SandboxArtifactRef,
    SandboxExecResult,
    SandboxSpec,
    container_path,
    normalize_command,
    resolve_image_allowlist,
)
from src.integrations.sandbox.sandbox import (
    SandboxError,
    SandboxExecFailed,
    SandboxTimeout,
    SandboxUnavailable,
)

logger = logging.getLogger("vigil.sandbox.modal")

#: Modal rejects memory below this, while ``SandboxSpec`` allows 64 MiB. The
#: floor grants more RAM than asked for, never less, so a valid spec still holds.
MODAL_MIN_MEMORY_MB = 128

_CONTAINER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")

#: Matches ``sandbox._artifact_paths`` naming so both runners write the same shape.
_ARTIFACT_TEMPLATE = "exec-{token}-{stream}.log"


async def _read_stream(reader: Any) -> str:
    """Read a Modal stream whatever spelling the SDK picked.

    Measured: ``read.aio()`` is awaitable, and a direct ``read()`` already
    returns the value. Both spellings appear on one process object.
    """
    read = getattr(reader, "read", None)
    if read is None:
        return ""
    aio = getattr(read, "aio", None)
    if aio is not None:
        try:
            return str(await aio())
        except TypeError:
            pass
    value = read()
    if asyncio.iscoroutine(value):
        return str(await value)
    return str(value)


def _strip_image_ref(ref: str) -> str:
    """Drop a tag or digest so the value can name a Modal image.

    ``vigil-sandbox:latest`` becomes ``vigil-sandbox``. A registry port stays,
    because only the last path segment is examined: ``host:5000/vigil`` is left
    alone, and ``host:5000/vigil:tag`` loses only its tag.
    """
    value = (ref or "").strip()
    if not value:
        return value
    if "@" in value:
        value = value.split("@", 1)[0]
    if ":" in value.rsplit("/", 1)[-1]:
        value = value.rsplit(":", 1)[0]
    return value


class ModalSandboxRunner:
    """Run one sandbox per request on Modal.

    The runner is stateless between calls. It reattaches with
    ``Sandbox.from_id``, so a sandbox outlives the object that created it and a
    restart of the worker loses nothing.
    """

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        app_name: str | None = None,
        image_name: str | None = None,
        artifact_dir: str | Path | None = None,
        idle_timeout: int | None = None,
    ) -> None:
        self.settings = settings if settings is not None else get_settings()
        self.allowed_images = resolve_image_allowlist(self.settings)

        base = Path(
            getattr(self.settings, "WORKSPACE_BASE_PATH", None) or "/var/vigil/workspaces"
        )
        self.artifact_dir = Path(artifact_dir) if artifact_dir else base / "artifacts"

        self.app_name = app_name or str(
            getattr(self.settings, "MODAL_SANDBOX_APP", None) or "vigil-sandbox"
        )
        self.image_name = _strip_image_ref(
            image_name
            or str(getattr(self.settings, "MODAL_SANDBOX_IMAGE_NAME", None) or "vigil-sandbox")
        )
        if idle_timeout is None:
            idle_timeout = int(getattr(self.settings, "MODAL_IDLE_TIMEOUT_SECONDS", 300))
        self.idle_timeout = int(idle_timeout)

        self._app: Any | None = None

    # --- spec boundary, identical in shape to the Docker runner ------------------

    def validate_spec(
        self, spec: SandboxSpec | Mapping[str, Any]
    ) -> SandboxSpec:
        """Validate a spec or a raw payload against the runner allowlist.

        ``extra="forbid"`` rejects ``HostConfig``, ``binds`` and any other key
        the schema does not know before a sandbox is requested.
        """
        payload = spec.model_dump() if isinstance(spec, SandboxSpec) else spec
        if not isinstance(payload, Mapping):
            raise TypeError("sandbox payload must be a mapping")
        return SandboxSpec.from_payload(dict(payload), allowed_images=self.allowed_images)

    def _modal_image(self) -> Any:
        """Resolve the published Modal image for this runner."""
        if not self.image_name:
            raise SandboxUnavailable("no MODAL_SANDBOX_IMAGE_NAME is configured")
        return modal.Image.from_name(self.image_name)

    async def _get_app(self) -> Any:
        """Look the Modal app up once and cache it.

        Sandboxes created outside a Modal container require an app, so this is
        mandatory for the worker process, which never runs inside Modal.
        """
        if self._app is None:
            try:
                self._app = await modal.App.lookup.aio(
                    self.app_name, create_if_missing=True
                )
            except Exception as exc:
                raise SandboxUnavailable(
                    f"Modal app lookup failed for {self.app_name!r}: {exc}"
                ) from exc
        return self._app

    async def _attach(self, container_id: str) -> Any:
        """Reopen a sandbox by id.

        ``Sandbox.from_id`` performs no IO, so Modal asks for the plain call even
        here. The ``.aio`` form raises a DeprecationError dated 2026-11-24.
        """
        sandbox_id = self._check_id(container_id)
        try:
            sandbox = modal.Sandbox.from_id(sandbox_id)
        except Exception as exc:
            raise SandboxUnavailable(
                f"cannot attach to Modal sandbox {sandbox_id!r}: {exc}"
            ) from exc
        if asyncio.iscoroutine(sandbox):
            sandbox = await sandbox
        return sandbox

    @staticmethod
    def _check_id(container_id: Any) -> str:
        """Reject an id that is not a plain sandbox handle."""
        if not isinstance(container_id, str) or not container_id.strip():
            raise ValueError("container id must be a non-empty string")
        value = container_id.strip()
        if "\x00" in value:
            raise ValueError("container id must not contain a NUL byte")
        if not _CONTAINER_ID_RE.match(value):
            raise ValueError(f"container id is not a Modal sandbox id: {value!r}")
        return value

    def _limits(self, validated: SandboxSpec) -> dict[str, Any]:
        """Map a validated spec onto Modal creation arguments."""
        memory = max(int(validated.memory_mb), MODAL_MIN_MEMORY_MB)
        return {
            "timeout": int(validated.timeout_seconds),
            "idle_timeout": self.idle_timeout if self.idle_timeout > 0 else None,
            "cpu": float(validated.cpu_quota),
            "memory": memory,
            "block_network": validated.network != "bridge",
        }

    # --- lifecycle ------------------------------------------------------------------

    async def create(
        self, spec: SandboxSpec | Mapping[str, Any], run_id: str
    ) -> SandboxContainerDTO:
        """Create one sandbox from a validated spec."""
        validated = self.validate_spec(spec)
        app = await self._get_app()
        image = self._modal_image()
        limits = self._limits(validated)

        # The wrapper asks for a long lived sleep so the sandbox stays alive
        # between commands, exactly as the Docker path runs `sleep <idle>`.
        command = tuple(validated.command)
        if not command:
            command = ("sleep", str(validated.timeout_seconds))

        try:
            sandbox = await modal.Sandbox.create.aio(
                *command,
                app=app,
                image=image,
                workdir=WORKSPACE_PATH,
                env=dict(SANDBOX_CONTAINER_ENV),
                **limits,
            )
        except SandboxError:
            raise
        except Exception as exc:
            raise SandboxError(
                f"Modal sandbox create failed for run {run_id}: {exc}"
            ) from exc

        sandbox_id = str(getattr(sandbox, "object_id", "") or "")
        if not sandbox_id:
            raise SandboxError(f"Modal returned no sandbox id for run {run_id}")
        logger.info(
            "modal sandbox created",
            extra={
                "run_id": str(run_id),
                "sandbox_id": sandbox_id,
                "network": validated.network,
                "memory_mb": limits["memory"],
                "cpu": limits["cpu"],
            },
        )
        return SandboxContainerDTO(
            container_id=sandbox_id,
            workspace_path=WORKSPACE_PATH,
            created_at=time.time(),
        )

    async def create_container(
        self, run_id: str, timeout_seconds: int = 900
    ) -> SandboxContainerDTO:
        """Protocol entry point. Builds the spec the wrapper would have built.

        The default spec mirrors ``_create_container``: a bounded ``sleep`` and
        the resolved network mode, so both runners start the same shape of job.
        """
        seconds = min(max(int(timeout_seconds), 1), 3600)
        spec = SandboxSpec.from_payload(
            {
                "image": self.allowed_images[0],
                "command": ["sleep", str(seconds)],
                "timeout_seconds": seconds,
            },
            allowed_images=self.allowed_images,
        )
        return await self.create(spec, run_id)

    async def stop_and_remove(self, container_id: str) -> None:
        """Terminate the sandbox and release its resources."""
        sandbox = await self._attach(container_id)
        try:
            await sandbox.terminate.aio()
        except Exception as exc:
            raise SandboxError(
                f"cannot terminate Modal sandbox {container_id!r}: {exc}"
            ) from exc

    async def is_healthy(self) -> bool:
        """Report whether the Modal API answers with these credentials."""
        try:
            client = await modal.Client.from_env.aio()
        except Exception as exc:
            logger.warning("modal health check failed", extra={"error": str(exc)})
            return False
        try:
            close = getattr(client, "close", None)
            if close is not None:
                aio = getattr(close, "aio", None)
                if aio is not None:
                    await aio()
                else:
                    result = close()
                    if asyncio.iscoroutine(result):
                        await result
        except Exception:
            pass
        return True

    # --- command execution -----------------------------------------------------------

    async def execute_command(
        self,
        container_id: str,
        command: str | Sequence[str],
        timeout_seconds: int = 60,
    ) -> SandboxExecResult:
        """Run argv inside the sandbox with capped, artifact backed output.

        The command is tokenised with ``normalize_command``, so no shell is
        started here. A shell runs only when the caller names one as the first
        token, which is the same rule the Docker runner applies.
        """
        tokens = normalize_command(command)
        if not tokens:
            raise ValueError("command must not be empty")
        sandbox = await self._attach(container_id)

        started = time.monotonic()
        try:
            process = await sandbox.exec.aio(*tokens, timeout=int(timeout_seconds))
        except Exception as exc:
            raise SandboxUnavailable(
                f"cannot start {tokens[0]!r} in {container_id!r}: {exc}"
            ) from exc

        try:
            await process.wait.aio()
        except Exception as exc:
            raise SandboxTimeout(
                f"command exceeded {timeout_seconds} seconds: {tokens[0]}"
            ) from exc

        returncode = process.returncode
        if asyncio.iscoroutine(returncode):
            returncode = await returncode

        raw_stdout = await _read_stream(getattr(process, "stdout", None))
        raw_stderr = await _read_stream(getattr(process, "stderr", None))

        stdout, stdout_ref = self._spill("stdout", raw_stdout)
        stderr, stderr_ref = self._spill("stderr", raw_stderr)
        artifacts = tuple(a for a in (stdout_ref, stderr_ref) if a is not None)

        if returncode is None:
            raise SandboxExecFailed(
                f"{tokens[0]!r} returned no exit code in {container_id!r}"
            )

        return SandboxExecResult(
            exit_code=int(returncode),
            stdout=stdout,
            stderr=stderr,
            duration_ms=(time.monotonic() - started) * 1000.0,
            stdout_truncated=stdout_ref is not None,
            stderr_truncated=stderr_ref is not None,
            artifacts=artifacts,
        )

    def _spill(self, name: str, text: str) -> tuple[str, SandboxArtifactRef | None]:
        """Keep the first cap in memory and write the rest to an artifact.

        Same contract as ``stream_exec``: a stream above ``cap_bytes`` keeps its
        first ``cap_bytes`` in memory and writes the remainder to disk.
        """
        data = text.encode("utf-8", errors="replace")
        if len(data) <= MAX_STREAM_BYTES:
            return text, None

        overflow = data[MAX_STREAM_BYTES:]
        self.artifact_dir.mkdir(parents=True, exist_ok=True)
        path = self.artifact_dir / _ARTIFACT_TEMPLATE.format(
            token=uuid.uuid4().hex, stream=name
        )
        path.write_bytes(overflow)
        ref = SandboxArtifactRef(
            stream=name,  # type: ignore[arg-type]
            path=str(path),
            byte_size=len(overflow),
            total_bytes=len(data),
            discarded_bytes=len(overflow),
            sha256=hashlib.sha256(overflow).hexdigest(),
        )
        kept = data[:MAX_STREAM_BYTES].decode("utf-8", errors="replace")
        return kept, ref

    # --- files -----------------------------------------------------------------------

    async def read_file(self, container_id: str, path: str) -> bytes:
        """Read a file below ``/workspace`` as raw bytes."""
        sandbox = await self._attach(container_id)
        target = container_path(path)
        try:
            return await sandbox.filesystem.read_bytes.aio(target)
        except Exception as exc:
            message = str(exc)
            if "No such file" in message or "not found" in message.lower():
                raise FileNotFoundError(message) from exc
            raise SandboxError(f"read {target} from {container_id!r} failed: {exc}") from exc

    async def write_file(
        self, container_id: str, path: str, content: bytes
    ) -> None:
        """Write raw bytes to a file below ``/workspace``."""
        if not isinstance(content, (bytes, bytearray)):
            raise ValueError("content must be bytes")
        sandbox = await self._attach(container_id)
        target = container_path(path)
        parent = os.path.dirname(target)
        if parent and parent != WORKSPACE_PATH:
            try:
                await sandbox.filesystem.make_directory.aio(parent, create_parents=True)
            except Exception as exc:
                raise SandboxError(
                    f"create {parent} in {container_id!r} failed: {exc}"
                ) from exc
        try:
            await sandbox.filesystem.write_bytes.aio(bytes(content), target)
        except Exception as exc:
            raise SandboxError(
                f"write {target} in {container_id!r} failed: {exc}"
            ) from exc

    # --- snapshot and restore ---------------------------------------------------------
    #
    # Both directions write to a file inside the sandbox and move bytes with the
    # filesystem API. A tarball never crosses ``proc.stdout``, which decodes to
    # text and would corrupt binary content.

    async def snapshot_workspace(
        self, container_id: str, target_tar_path: str
    ) -> int:
        """Archive ``/workspace`` to a host tarball and write its checksum sidecar."""
        sandbox = await self._attach(container_id)
        target = Path(target_tar_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        remote = f"/tmp/{uuid.uuid4().hex}.tar"

        process = await sandbox.exec.aio(
            "tar", "-C", WORKSPACE_PATH, "-cf", remote, "."
        )
        await process.wait.aio()
        if process.returncode not in (0, None):
            raise SandboxError(
                f"sandbox snapshot failed in {container_id!r} with exit {process.returncode}"
            )
        try:
            await sandbox.filesystem.copy_to_local.aio(remote, str(target))
        except Exception as exc:
            raise SandboxError(
                f"snapshot copy to {target} failed: {exc}"
            ) from exc
        finally:
            await self._quiet_remove(sandbox, remote)

        record = record_archive(target)
        write_checksum_sidecar(record)
        return record.size_bytes

    async def restore_workspace(
        self,
        container_id: str,
        source_tar_path: str,
        *,
        expected_sha256: str | None = None,
    ) -> None:
        """Verify the archive checksum, then extract it into ``/workspace``."""
        sandbox = await self._attach(container_id)
        source = Path(source_tar_path)
        checksum = expected_sha256 or read_checksum_sidecar(source)
        if not checksum:
            raise SandboxError(f"a checksum is required to restore {source}")
        verify_archive(source, checksum)

        remote = f"/tmp/{uuid.uuid4().hex}.tar"
        try:
            await sandbox.filesystem.copy_from_local.aio(str(source), remote)
            process = await sandbox.exec.aio(
                "tar", "-C", WORKSPACE_PATH, "-xf", remote
            )
            await process.wait.aio()
            if process.returncode not in (0, None):
                raise SandboxError(
                    f"restore failed in {container_id!r} with exit {process.returncode}"
                )
        except SandboxError:
            raise
        except Exception as exc:
            raise SandboxError(
                f"restore {source} into {container_id!r} failed: {exc}"
            ) from exc
        finally:
            await self._quiet_remove(sandbox, remote)

    @staticmethod
    async def _quiet_remove(sandbox: Any, remote: str) -> None:
        """Drop a scratch file. A cleanup failure never masks the real error."""
        try:
            await sandbox.filesystem.remove.aio(remote)
        except Exception:
            pass


__all__ = [
    "MODAL_MIN_MEMORY_MB",
    "ModalSandboxRunner",
]
