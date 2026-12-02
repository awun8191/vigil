"""Issue a durable device token straight against the managed database.

Device tokens do not expire; only revocation stops one. Run this when a client
cannot pair, for example because no fresh pairing code is reachable.

  python3 issue_device_token.py <device-name>
"""
from __future__ import annotations

import asyncio
import secrets
import sys
import uuid
from datetime import datetime, timezone

sys.path.insert(0, "/root/.hermes/cache/scratch")
from supabase_migrate import load_env  # noqa: E402

DEFAULT_USER_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")


async def main(name: str) -> None:
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    from src.modules.auth.service import DEVICE_TOKEN_PREFIX, hash_token

    env = load_env()
    ref = env["SUPABASE_PROJECT_REF"]
    pw = env["SUPABASE_DB_PASSWORD"]
    url = (
        f"postgresql+asyncpg://postgres:{pw}@db.{ref}.supabase.co:5432/postgres"
        "?ssl=require"
    )

    raw = f"{DEVICE_TOKEN_PREFIX}{secrets.token_urlsafe(32)}"
    token_hash = hash_token(raw)

    engine = create_async_engine(url)
    async with engine.begin() as conn:
        # Revoke older tokens of the same name so one device means one token.
        existing = (
            await conn.execute(
                text(
                    "SELECT count(*) FROM devices "
                    "WHERE name = :n AND revoked_at IS NULL"
                ),
                {"n": name},
            )
        ).scalar()
        await conn.execute(
            text(
                "UPDATE devices SET revoked_at = now() "
                "WHERE name = :n AND revoked_at IS NULL"
            ),
            {"n": name},
        )
        await conn.execute(
            text(
                "INSERT INTO devices (id, user_id, name, token_hash, created_at) "
                "VALUES (:id, :uid, :name, :hash, :now)"
            ),
            {
                "id": uuid.uuid4(),
                "uid": DEFAULT_USER_ID,
                "name": name,
                "hash": token_hash,
                "now": datetime.now(timezone.utc),
            },
        )
    await engine.dispose()

    print(f"revoked_previous={existing}")
    print(f"DEVICE_TOKEN={raw}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "device"))
