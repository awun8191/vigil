"""Application factory create_app assembling middlewares, exception handlers, and the root api router."""
from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.config.exceptions import register_exception_handlers
from src.config.logging import configure_logging, get_logger
from src.config.router import mount_api_routes
from src.config.settings import Settings, get_settings, is_unsafe_secret_key
from src.middlewares.idempotency import IdempotencyMiddleware
from src.middlewares.request_id import RequestIdMiddleware
from src.middlewares.timing import TimingMiddleware


def assert_safe_startup_config(settings: Settings) -> None:
    """Refuse to boot a configuration that cannot work.

    Settings validation raises first for the published secret key. This guard
    also covers a Settings object that a caller builds around validation.

    A production API process must not poll the queue: the deployment gives that
    job to the worker service, which owns the Docker socket, and a second poller
    claims the same runs and fails at its first sandbox call.
    """
    if settings.APP_ENV == "production" and is_unsafe_secret_key(settings.SECRET_KEY):
        raise RuntimeError(
            "Refusing to start: SECRET_KEY is not safe for production. "
            "Set SECRET_KEY to a unique value, for example: openssl rand -hex 32"
        )
    if settings.APP_ENV == "production" and settings.EMBED_WORKER:
        raise RuntimeError(
            "Refusing to start: EMBED_WORKER is true in production. "
            "Run `python -m src.worker` as its own process and keep "
            "EMBED_WORKER=false in the API service."
        )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Lifespan context manager for database connection pool and resource management."""
    settings: Settings = app.state.settings
    logger = get_logger("vigil.lifespan")
    logger.info("Starting Vigil application", app_env=settings.APP_ENV, port=settings.PORT)

    # Output startup ASCII QR code and device pairing code in development/production
    if settings.APP_ENV != "test":
        try:
            from src.modules.auth.service import AuthService
            auth_service = AuthService(session=None, settings=settings)  # type: ignore[arg-type]
            pairing_code = await auth_service.generate_startup_pairing_code()
            pair_url = f"vigil://pair?code={pairing_code}&server=http://localhost:{settings.PORT}"

            import io
            import qrcode
            qr = qrcode.QRCode()
            qr.add_data(pair_url)
            qr.make()
            buf = io.StringIO()
            qr.print_ascii(out=buf)
            qr_ascii = buf.getvalue()

            import socket

            def _get_lan_ip() -> str | None:
                try:
                    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                        sock.connect(("8.8.8.8", 80))
                        ip = sock.getsockname()[0]
                        return ip if ip and not ip.startswith("127.") else None
                except OSError:
                    return None

            lan_ip = _get_lan_ip()
            logger.info("============================================================")
            logger.info("VIGIL DEVICE PAIRING READY")
            logger.info(f"Temporary Pairing Code: {pairing_code}")
            logger.info(f"Pairing URL: {pair_url}")
            if lan_ip:
                logger.info(f"Network Web UI: http://{lan_ip}:5173")
            logger.info(f"\n{qr_ascii}")
            logger.info("Scan QR code or enter pairing code in mobile app to pair.")
            logger.info("============================================================")
        except Exception as exc:
            logger.warning("Failed to render startup pairing QR code", error=str(exc))

    import asyncio
    worker_stop = asyncio.Event()
    worker_task: asyncio.Task[None] | None = None
    if settings.EMBED_WORKER:
        from src.worker import run_worker
        logger.info("Starting embedded job worker in the API process")
        worker_task = asyncio.create_task(
            run_worker(stop_event=worker_stop, install_signal_handlers=False)
        )
    else:
        logger.info("Embedded job worker disabled; run `python -m src.worker` separately")

    yield
    worker_stop.set()
    if worker_task is not None:
        worker_task.cancel()
        await asyncio.gather(worker_task, return_exceptions=True)
    logger.info("Shutting down Vigil application")


def create_app(settings: Settings | None = None) -> FastAPI:
    """
    FastAPI application factory ensuring strict dependency injection and testing isolation.

    Args:
        settings: Optional Settings instance. If None, loaded via get_settings().

    Returns:
        Configured FastAPI application instance.
    """
    if settings is None:
        settings = get_settings()

    # 0. Refuse an unsafe production configuration before any resource is built
    assert_safe_startup_config(settings)

    # 1. Initialize structured logging
    configure_logging(log_level=settings.LOG_LEVEL, log_format=settings.LOG_FORMAT)

    # 2. Instantiate FastAPI
    app = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        description="Vigil: Open-Source Self-Hostable Proactive AI Assistant & Execution Harness",
        docs_url="/docs" if settings.DEBUG else None,
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.settings = settings

    # 3. Attach Middlewares in LIFO reverse order
    # Starlette wraps middleware in reverse: last added runs first inbound.
    # Inbound order: CORS -> RequestId -> Timing -> Idempotency -> Route Handler

    # Innermost: Idempotency middleware (deduplicates mutating operations)
    app.add_middleware(IdempotencyMiddleware)

    # Middle: Timing middleware (records X-Process-Time latency)
    app.add_middleware(TimingMiddleware)

    # Outer: Request ID middleware (generates/propagates X-Request-ID and binds contextvar)
    app.add_middleware(RequestIdMiddleware)

    # Outermost: CORS middleware (handles preflight OPTIONS requests)
    if settings.CORS_ORIGINS:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.CORS_ORIGINS,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    # 4. Attach uniform exception handlers
    register_exception_handlers(app)

    # 5. Mount all 22 domain modules directly onto app in a single pass
    mount_api_routes(app, settings)

    return app


_DEFAULT_APP: FastAPI | None = None


def __getattr__(name: str) -> Any:
    """Lazily build and cache the default ASGI app for legacy ``src.main:app`` callers."""
    global _DEFAULT_APP
    if name == "app":
        if _DEFAULT_APP is None:
            _DEFAULT_APP = create_app()
        return _DEFAULT_APP
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
