"""Self-contained database diagnosis inside a Modal container.

This file is used only for diagnosis. It copies no application code, so a
failure here isolates the network and driver from the Vigil application.

  modal run deploy/modal_db_probe.py
"""
import asyncio
import os

import modal

app = modal.App(name="vigil-db-probe")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("asyncpg", "sqlalchemy[asyncio]")
)


def _mask(url: str) -> str:
    """Show the host and query string, never the password."""
    scheme, _, rest = url.partition("://")
    tail = rest.rsplit("@", 1)[-1] if "@" in rest else "(no host)"
    return f"scheme={scheme} target={tail}"


async def _sqlalchemy() -> str:
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    url = os.environ["DATABASE_URL"]
    try:
        engine = create_async_engine(url)
        async with engine.connect() as conn:
            version = await conn.scalar(text("SELECT version()"))
            rev = await conn.scalar(text("SELECT version_num FROM alembic_version"))
            users = await conn.scalar(text("SELECT count(*) FROM users"))
        await engine.dispose()
        return f"sqlalchemy OK engine_ok server={str(version).split(',')[0]} alembic={rev} users={users}"
    except Exception as exc:  # noqa: BLE001 - the error text is the finding
        return f"sqlalchemy FAIL {type(exc).__name__}: {str(exc)[:300]}"


async def _asyncpg() -> str:
    import asyncpg

    url = os.environ["DATABASE_URL"]
    dsn = url.replace("postgresql+asyncpg://", "postgresql://", 1)
    dsn = dsn.replace("?ssl=require", "?sslmode=require")
    try:
        conn = await asyncpg.connect(dsn, timeout=20, statement_cache_size=0)
        value = await conn.fetchval("SELECT 1")
        await conn.close()
        return f"asyncpg OK value={value}"
    except Exception as exc:  # noqa: BLE001
        return f"asyncpg FAIL {type(exc).__name__}: {str(exc)[:300]}"


def _syncpg() -> str:
    """psycopg is absent; this only reports whether the module imports."""
    try:
        import psycopg  # noqa: F401

        return "psycopg present"
    except Exception as exc:  # noqa: BLE001
        return f"psycopg absent ({type(exc).__name__})"


@app.function(
    image=image,
    secrets=[modal.Secret.from_name("vigil-env-pooler")],
    timeout=180,
)
def diagnose() -> str:
    url = os.environ.get("DATABASE_URL", "")
    lines = [_mask(url), _syncpg(), asyncio.run(_sqlalchemy()), asyncio.run(_asyncpg())]
    return "\n".join(lines)


@app.local_entrypoint()
def main() -> None:
    print(diagnose.remote())
