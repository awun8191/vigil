"""Synchronize the shared Modal workspace volume between API and worker containers.

In Modal deployments, ``vigil_api`` and ``wake_worker`` run in separate
containers. Attaching the same ``modal.Volume`` at ``WORKSPACE_BASE_PATH`` makes
uploads, session workspaces, screenshots, and generated deliverables durable,
while explicit commits and reloads/reads keep newly written files visible across
containers immediately without waiting for container shutdown.

Outside Modal (local dev, Docker, and tests), every helper is a fast no-op.
"""
from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path
from typing import Any, AsyncIterator

logger = logging.getLogger("vigil.workspace_volume")

_VOLUME_NAME_ENV = "MODAL_WORKSPACE_VOLUME"
_DEFAULT_VOLUME_NAME = "vigil-workspaces"
_locks: dict[int, asyncio.Lock] = {}


def _volume_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    key = id(loop)
    lock = _locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _locks[key] = lock
    return lock


def _volume_available() -> bool:
    if os.environ.get("WORKSPACE_VOLUME_DISABLED", "").lower() in ("1", "true", "yes"):
        return False
    if not (os.environ.get("MODAL_TASK_ID") or os.environ.get("MODAL_ENVIRONMENT")):
        return False
    try:
        import modal  # noqa: F401
    except Exception:
        return False
    return True


def _remote_volume_available() -> bool:
    """Return True when Modal API credentials allow remote Volume reads/uploads from Cloud Run."""
    if os.environ.get("WORKSPACE_VOLUME_DISABLED", "").lower() in ("1", "true", "yes"):
        return False
    if os.environ.get("APP_ENV", "").lower() == "test":
        return False
    token_id = (os.environ.get("MODAL_TOKEN_ID") or os.environ.get("MODAL_TOKEN") or "").strip()
    token_secret = (os.environ.get("MODAL_TOKEN_SECRET") or "").strip()
    if not (token_id and token_secret):
        return False
    if not os.environ.get("MODAL_TOKEN_ID"):
        os.environ["MODAL_TOKEN_ID"] = token_id
    try:
        import modal  # noqa: F401
    except Exception:
        return False
    return True


def _get_volume() -> Any:
    import modal

    name = os.environ.get(_VOLUME_NAME_ENV, _DEFAULT_VOLUME_NAME).strip() or _DEFAULT_VOLUME_NAME
    return modal.Volume.from_name(name)


async def _call_aio(method: Any, *args: Any, **kwargs: Any) -> Any:
    aio = getattr(method, "aio", None)
    if callable(aio):
        return await aio(*args, **kwargs)
    result = method(*args, **kwargs)
    if asyncio.iscoroutine(result):
        return await result
    return result


def relative_volume_path(
    file_path: Path | str,
    workspace_base_path: str | Path,
) -> str | None:
    """Return the POSIX path relative to ``workspace_base_path``, or None if outside."""
    base_raw = str(workspace_base_path or "").strip()
    if not base_raw:
        return None
    raw_path = Path(file_path)
    base_path = Path(base_raw)
    candidates = [
        (raw_path, base_path),
        (raw_path.resolve(strict=False), base_path.resolve(strict=False)),
    ]
    for target, root in candidates:
        try:
            rel = target.relative_to(root)
        except ValueError:
            continue
        posix = rel.as_posix()
        if posix and posix != "." and not posix.startswith(".."):
            return posix
    return None


async def commit_workspace_volume() -> bool:
    """Persist local workspace volume writes so other Modal containers can see them."""
    if not _volume_available():
        return False
    try:
        vol = _get_volume()
        async with _volume_lock():
            await _call_aio(vol.commit)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Workspace volume commit failed: %s", exc)
        return False


async def reload_workspace_volume() -> bool:
    """Refresh the mounted workspace volume to see commits from other Modal containers."""
    if not _volume_available():
        return False
    try:
        vol = _get_volume()
        async with _volume_lock():
            await _call_aio(vol.reload)
        return True
    except Exception as exc:  # noqa: BLE001
        # Reload can fail while another concurrent request streams an open file;
        # callers fall back to reading directly from the volume API.
        logger.debug("Workspace volume reload skipped: %s", exc)
        return False


async def upload_to_workspace_volume(
    file_path: Path | str,
    workspace_base_path: str | Path,
) -> bool:
    """Upload one local file to the remote Modal Volume so Cloud Run containers share artifacts."""
    if not (_volume_available() or _remote_volume_available()):
        return False
    rel = relative_volume_path(file_path, workspace_base_path)
    if rel is None:
        return False
    local = Path(file_path)
    if not local.is_file():
        return False

    def _put() -> None:
        vol = _get_volume()
        with vol.batch_upload(force=True) as batch:
            batch.put_file(str(local), f"/{rel}")

    try:
        await asyncio.to_thread(_put)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Workspace volume upload failed for %s: %s", rel, exc)
        return False


async def open_workspace_volume_stream(
    file_path: Path | str,
    workspace_base_path: str | Path,
) -> AsyncIterator[bytes] | None:
    """Stream a file directly from the Modal volume if present there."""
    if not (_volume_available() or _remote_volume_available()):
        return None
    rel = relative_volume_path(file_path, workspace_base_path)
    if rel is None:
        return None
    try:
        vol = _get_volume()
        read_fn = getattr(vol.read_file, "aio", None)
        gen = read_fn(rel) if callable(read_fn) else vol.read_file(rel)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Workspace volume stream setup failed for %s: %s", rel, exc)
        return None

    try:
        first_chunk = await gen.__anext__()
    except StopAsyncIteration:
        async def empty_stream() -> AsyncIterator[bytes]:
            yield b""

        return empty_stream()
    except FileNotFoundError:
        await _close_async_gen(gen)
        return None
    except Exception as exc:  # noqa: BLE001
        await _close_async_gen(gen)
        logger.warning("Workspace volume read failed for %s: %s", rel, exc)
        return None

    async def volume_chunks() -> AsyncIterator[bytes]:
        try:
            yield first_chunk
            async for chunk in gen:
                yield chunk
        finally:
            await _close_async_gen(gen)

    return volume_chunks()


async def read_workspace_volume_bytes(
    file_path: Path | str,
    workspace_base_path: str | Path,
) -> bytes | None:
    """Read full file bytes directly from the Modal volume, or None if missing."""
    stream = await open_workspace_volume_stream(file_path, workspace_base_path)
    if stream is None:
        return None
    buf = bytearray()
    async for chunk in stream:
        buf.extend(chunk)
    return bytes(buf)


async def _close_async_gen(gen: Any) -> None:
    aclose = getattr(gen, "aclose", None)
    if callable(aclose):
        try:
            await aclose()
        except Exception:  # noqa: BLE001
            pass
