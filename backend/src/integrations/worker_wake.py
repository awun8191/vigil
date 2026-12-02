"""Wake the job worker on demand, without paying for a schedule.

The worker normally runs on a cadence. A chat message cannot wait for it: a
fifteen-minute schedule would leave a reply unseen for up to fifteen minutes.
When the running environment can reach the deployed worker function, the API
pokes it right after it enqueues a job.

Outside Modal, or without the client installed, this is a no-op. The cadence
then remains the only trigger, which is correct for a self-hosted install that
runs its own long-lived worker.
"""
from __future__ import annotations

import asyncio
import logging
import os

logger = logging.getLogger("vigil.worker_wake")

#: Set when the worker has just been poked, so a burst of enqueues in one turn
#: does not spawn one worker per job.
_COOLDOWN_SECONDS = 20.0
_last_poke = 0.0
_lock = asyncio.Lock()


def _poke_available() -> bool:
    if os.environ.get("WORKER_PUSH_DISABLED", "").lower() in ("1", "true", "yes"):
        return False
    try:
        import modal  # noqa: F401
    except Exception:
        return False
    return bool(os.environ.get("MODAL_TASK_ID") or os.environ.get("MODAL_ENVIRONMENT"))


async def wake_worker_now() -> bool:
    """Ask the deployed worker to drain the queue now.

    Returns True when a poke was sent. Never raises: a failed poke must not fail
    the request that enqueued the job, because the schedule will pick it up.
    """
    global _last_poke

    if not _poke_available():
        return False

    loop_time = asyncio.get_running_loop().time()
    async with _lock:
        if loop_time - _last_poke < _COOLDOWN_SECONDS:
            return False
        _last_poke = loop_time

    try:
        import modal

        function = modal.Function.from_name("vigil", "wake_worker")
        # Fire and forget: the caller must not wait for a worker to spin up.
        function.spawn()
        logger.info("Poked the worker to drain the queue")
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Worker poke failed, the schedule will pick the job up: %s", exc)
        return False
