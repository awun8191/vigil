"""Check name resolution inside a Modal container for the configured hosts."""
import socket

import modal

app = modal.App(name="vigil-dns-probe")

image = modal.Image.debian_slim(python_version="3.12").pip_install("asyncpg")


@app.function(image=image, secrets=[modal.Secret.from_name("vigil-env-pooler")], timeout=180)
async def resolve() -> str:
    import os

    url = os.environ["DATABASE_URL"]
    host = url.rsplit("@", 1)[-1].split(":")[0]
    lines = [f"host={host}"]
    try:
        infos = socket.getaddrinfo(host, 6543, proto=socket.IPPROTO_TCP)
        addrs = sorted({(i[0].name, i[4][0]) for i in infos})
        lines.append(f"resolved={addrs}")
    except Exception as exc:  # noqa: BLE001
        lines.append(f"resolve FAIL {type(exc).__name__}: {exc}")

    # Now try the actual connect and report the address it used.
    import asyncio

    import asyncpg
    dsn = url.replace("postgresql+asyncpg://", "postgresql://", 1).replace(
        "?ssl=require", "?sslmode=require"
    )
    try:
        conn = await asyncio.wait_for(asyncpg.connect(dsn, statement_cache_size=0), 25)
        value = await conn.fetchval("SELECT 1")
        await conn.close()
        lines.append(f"connect OK value={value}")
    except Exception as exc:  # noqa: BLE001
        lines.append(f"connect FAIL {type(exc).__name__}: {exc}")
    return "\n".join(lines)


@app.local_entrypoint()
def main() -> None:
    print(resolve.remote())
