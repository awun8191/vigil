"""Modal deployment for Vigil: the API web app and the job worker.

Two entrypoints, one image:

  vigil_api     an ASGI app that serves the FastAPI application over HTTPS
  wake_worker   a bounded job-queue drain, scheduled once a minute

The API scales to zero, so it bills nothing while no request arrives. The
worker has no HTTP traffic of its own, so it cannot scale up from zero on a
request; the schedule wakes it instead, and the API also pokes it right after
it enqueues a job.

There is deliberately no ``from __future__ import annotations`` in this file.
With it, FastAPI cannot resolve a locally imported Request and treats the
parameter as a required query field.

Deploy:   modal deploy deploy/modal_app.py
Logs:     modal app logs vigil
"""
import os
import subprocess

import modal

APP_NAME = os.environ.get("MODAL_APP_NAME", "vigil")
WORKSPACE_MOUNT_PATH = "/var/vigil/workspaces"
WORKSPACE_VOLUME_NAME = os.environ.get("MODAL_WORKSPACE_VOLUME", "vigil-workspaces")

# Directories are relative to this file, so the command works from any cwd.
_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_BACKEND = os.path.join(_REPO, "backend")

def _build_tag() -> str:
    """Tag the image with the commit, so every commit yields a new revision.

    Without this a deploy can report success while warm containers keep serving
    an older module, which made a shipped route answer 404.
    """
    try:
        out = subprocess.run(
            ["git", "-C", _REPO, "rev-parse", "--short", "HEAD"],
            capture_output=True, text=True, timeout=5,
        )
        return out.stdout.strip() or "unknown"
    except Exception:
        return "unknown"


api_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "curl",
        "libpq5",
        # The browser tools run in this container, not in the sandbox, so the
        # CDP driver needs a real Chromium here. Without it every driver fell
        # through to the mock and answered with a simulated page.
        "chromium",
        "fonts-liberation",
        "fonts-dejavu-core",
        # MCP servers run as `npx` children of this process. Without Node the
        # stdio handshake fails with "No such file or directory: 'npx'", which
        # is how the GitHub connection appeared broken.
        "nodejs",
        "npm",
    )
    .pip_install_from_pyproject(os.path.join(_BACKEND, "pyproject.toml"))
    # Build steps must precede add_local_*. Modal rejects a run step that
    # follows a local file copy.
    .workdir("/app")
    .env({
        "PYTHONPATH": "/app",
        "VIGIL_BUILD": _build_tag(),
        "MODAL_WORKSPACE_VOLUME": WORKSPACE_VOLUME_NAME,
    })
    .add_local_dir(os.path.join(_BACKEND, "src"), remote_path="/app/src")
    .add_local_dir(
        os.path.join(_BACKEND, "alembic"), remote_path="/app/alembic"
    )
    .add_local_file(
        os.path.join(_BACKEND, "alembic.ini"), remote_path="/app/alembic.ini"
    )
    .add_local_file(
        os.path.join(_BACKEND, "pyproject.toml"), remote_path="/app/pyproject.toml"
    )
)

app = modal.App(name=APP_NAME)
workspace_volume = modal.Volume.from_name(
    WORKSPACE_VOLUME_NAME,
    create_if_missing=True,
)


def _secret() -> modal.Secret:
    """Runtime settings, read from the Modal secret named vigil-env-pooler.

    The database URL must use the Supavisor pooler, not the direct host.
    Supabase's direct host publishes only an AAAA record, and Modal containers
    have no outbound IPv6, so a direct host fails with errno 101. The pooler is
    IPv4 only. Create the secret once with:

        modal secret create vigil-env-pooler \\
            DATABASE_URL=postgresql+asyncpg://postgres.<ref>:<pw>@aws-1-<region>.pooler.supabase.com:6543/postgres?ssl=require \\
            APP_ENV=production SECRET_KEY=... AUTH_MODE=supabase \\
            SUPABASE_URL=... SUPABASE_ANON_KEY=... CONTEXT_STORE=sql \\
            SANDBOX_BACKEND=modal EMBED_WORKER=false
    """
    return modal.Secret.from_name("vigil-env-pooler")


def _llm_secret() -> modal.Secret:
    """Model provider credentials, separate from the database settings.

    Kept apart so a provider key can rotate without rebuilding the whole
    settings secret. Without these the client falls back to the offline stub,
    which answers every prompt with "Acknowledged: ...".
    """
    return modal.Secret.from_name("vigil-llm")


@app.function(
    image=api_image,
    secrets=[_secret(), _llm_secret()],
    volumes={WORKSPACE_MOUNT_PATH: workspace_volume},
    # A Vigil run streams for up to five minutes, and the client resumes with
    # Last-Event-ID, so the ceiling is generous. Measured on Modal: a single
    # SSE response stayed open for 601 seconds without drift.
    timeout=900,
    # Traffic is bursty: a chat turn, then minutes of nothing. A 300-second tail
    # kept a container warm long after the last request, and that idle time is
    # billed. Sixty seconds still absorbs a quick follow-up message.
    scaledown_window=60,
    min_containers=0,
)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def vigil_api():
    from src.main import app as fastapi_app

    return fastapi_app


@app.function(image=api_image, secrets=[_secret(), _llm_secret()], timeout=120)
def env_report() -> str:
    """Report what the deployed container actually resolves. Prints no secret."""
    import os

    from src.config.settings import get_settings

    settings = get_settings()
    env_url = os.environ.get("DATABASE_URL", "")
    lines = [
        f"env.readings={len([k for k in os.environ if k.isupper()])}",
        f"env.DATABASE_URL_host={env_url.split('@')[-1] if '@' in env_url else env_url[:40]}",
        f"settings.DATABASE_URL_host={settings.DATABASE_URL.split('@')[-1]}",
        f"APP_ENV={settings.APP_ENV}",
        f"AUTH_MODE_set={getattr(settings, 'AUTH_MODE', '<missing>') == 'supabase'}",
        f"AUTH_MODE_repr={getattr(settings, 'AUTH_MODE', '<missing>')!r}",
        f"CONTEXT_STORE={getattr(settings, 'CONTEXT_STORE', '?')}",
        f"SANDBOX_BACKEND={getattr(settings, 'SANDBOX_BACKEND', '?')}",
        f"engine_uses_statement_cache_zero={'statement_cache_size' if 'pooler.supabase.com' in settings.DATABASE_URL else 'n/a'}",
        # Whether a model can answer at all. Names and lengths only, never a key.
        f"REASONING_LLM_API_KEY={'set(%d)' % len(settings.REASONING_LLM_API_KEY) if settings.REASONING_LLM_API_KEY else '<MISSING>'}",
        f"REASONING_LLM_BASE_URL={settings.REASONING_LLM_BASE_URL}",
        f"REASONING_LLM_MODEL={settings.REASONING_LLM_MODEL}",
        f"FAST_LLM_API_KEY={'set(%d)' % len(settings.FAST_LLM_API_KEY) if settings.FAST_LLM_API_KEY else '<MISSING>'}",
        f"FAST_LLM_MODEL={settings.FAST_LLM_MODEL}",
        f"secret.vigil-llm_resolves={
            'yes' if any(k.startswith('REASONING_LLM') or k.startswith('FAST_LLM') for k in os.environ) else 'no'
        }",
    ]
    return "\n".join(lines)


@app.function(image=api_image, secrets=[_secret(), _llm_secret()], timeout=120)
def prove_missing_key_error() -> str:
    """Run the client with no key and return the error it raises.

    Proves what an operator sees on an install that has no model credentials,
    without touching the live configuration.
    """
    import asyncio

    from src.config.settings import Settings
    from src.integrations.llm.client import LLMClient, LLMProviderError

    settings = Settings(
        REASONING_LLM_API_KEY="",
        FAST_LLM_API_KEY="",
        APP_ENV="production",
    )
    try:
        asyncio.run(LLMClient(settings=settings).complete(
            [{"role": "user", "content": "hi"}]
        ))
    except LLMProviderError as error:
        return f"code={error.code}\n{error}"
    return "NO ERROR RAISED: the client still answers without a key"


@app.function(image=api_image, secrets=[_secret(), _llm_secret()], timeout=120)
def mint_pairing_code() -> str:
    """Mint a one-time pairing code for a device, like the boot banner does.

    Useful when the container is already warm and no fresh banner is printed.
    """
    import asyncio

    async def _mint() -> str:
        from src.config.settings import get_settings
        from src.dependencies import _get_sessionmaker
        from src.modules.auth.service import AuthService

        settings = get_settings()
        factory = _get_sessionmaker(settings)
        async with factory() as session:
            service = AuthService(session=session, settings=settings)
            code = await service.generate_startup_pairing_code()
            await session.commit()
            return code

    return asyncio.run(_mint())


@app.function(
    image=api_image,
    secrets=[_secret(), _llm_secret()],
    volumes={WORKSPACE_MOUNT_PATH: workspace_volume},
    timeout=1800,
    # Ten minutes, or every fifteen minutes when the install is idle, so a
    # quiet system does not pay for wake-ups that find no work. The API also
    # pokes this function the moment it enqueues a job, so a chat reply never
    # waits for the cadence.
    schedule=modal.Period(minutes=int(os.environ.get("WORKER_WAKE_MINUTES", "15"))),
)
async def wake_worker() -> str:
    """Drain the job queue until it is empty, then stop.

    A fixed window is wrong here. A run with a browser or a document build takes
    longer than a short window, and stopping mid-run left the job locked until
    the reaper released it ninety seconds later. The worker now stops when the
    queue is empty, or at the safety ceiling.
    """
    import asyncio
    import os

    os.environ.setdefault("WORKER_CONCURRENCY", "2")
    os.environ.setdefault("JOB_POLL_INTERVAL_SECONDS", "2")

    from src.worker import run_worker

    stop_event = asyncio.Event()

    async def stop_after(seconds: float) -> None:
        await asyncio.sleep(seconds)
        stop_event.set()

    async def stop_when_idle() -> None:
        """Stop once the queue has stayed empty for a settling period."""
        from src.config.settings import get_settings
        from src.dependencies import get_db_session
        from src.modules.jobs.service import JobsService

        settings = get_settings()
        idle_polls = 0
        while not stop_event.is_set():
            await asyncio.sleep(5)
            try:
                pending = 0
                async for session in get_db_session(settings):
                    stats = await JobsService(
                        session=session, settings=settings
                    ).get_queue_stats()
                    pending = int(stats.get("pending", 0)) + int(stats.get("locked", 0))
                    break
            except Exception:  # noqa: BLE001
                continue
            idle_polls = idle_polls + 1 if pending == 0 else 0
            if idle_polls >= 24:  # two minutes with nothing queued or running
                stop_event.set()

    ceiling = float(os.environ.get("WORKER_WAKE_SECONDS", "1800"))
    tasks = [
        asyncio.create_task(stop_after(ceiling)),
        asyncio.create_task(stop_when_idle()),
    ]
    try:
        await run_worker(stop_event=stop_event, install_signal_handlers=False)
    finally:
        for task in tasks:
            task.cancel()
    return "drained"
