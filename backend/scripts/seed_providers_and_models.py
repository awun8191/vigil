#!/usr/bin/env python3
"""Idempotent seed script for ``providers``, ``models``, and ``model_prices``.

Repopulates the database after a wipe or fresh migration with all supported
LLM platforms (Meta AI, Xiaomi MiMo, Google Gemini, OpenRouter, OpenCode Zen).
By default queries each provider's live ``/models`` API for OpenRouter,
OpenCode, and any platform with an API key configured in ``.env``, falling back
to built-in platform defaults when offline or unauthenticated.

Usage:
    cd backend && uv run python scripts/seed_providers_and_models.py
    cd backend && uv run python scripts/seed_providers_and_models.py --offline
"""
from __future__ import annotations

import argparse
import asyncio
from pathlib import Path
import sys
from typing import Any

# Ensure `src` is importable when invoked as `uv run python scripts/seed_providers_and_models.py`
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.config.settings import Settings, get_settings
from src.integrations.llm.providers import (
    SUPPORTED_PROVIDERS,
    seed_providers_and_models,
)


def _collect_env_api_keys(settings: Settings) -> dict[str, str]:
    keys: dict[str, str] = {}
    for spec in SUPPORTED_PROVIDERS:
        for key_name in spec.all_key_names:
            val = getattr(settings, key_name, "")
            if isinstance(val, str) and val.strip():
                keys[key_name] = val.strip()
    return keys


async def seed_database(
    settings: Settings,
    *,
    live_fetch: bool = True,
    include_pricing: bool = True,
) -> dict[str, Any]:
    """Connect to ``settings.DATABASE_URL`` and idempotently seed provider/model tables."""
    engine = create_async_engine(settings.DATABASE_URL, future=True)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    api_keys = _collect_env_api_keys(settings)
    try:
        async with session_factory() as session:
            return await seed_providers_and_models(
                session,
                include_pricing=include_pricing,
                live_fetch=live_fetch,
                api_keys=api_keys,
            )
    finally:
        await engine.dispose()


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Seed the providers, models, and model_prices tables for Meta AI, "
            "Xiaomi MiMo, Google Gemini, OpenRouter, and OpenCode Zen."
        )
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Skip querying live /models endpoints and seed only built-in defaults.",
    )
    parser.add_argument(
        "--no-pricing",
        action="store_true",
        help="Skip seeding the model_prices lookup table.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    settings = get_settings()
    counts = asyncio.run(
        seed_database(
            settings,
            live_fetch=not bool(args.offline),
            include_pricing=not bool(args.no_pricing),
        )
    )
    print(
        "Seeded LLM catalog:"
        f" providers(+{counts['providers_created']} / ~{counts['providers_updated']}),"
        f" models(+{counts['models_created']} / ~{counts['models_updated']}),"
        f" prices(~{counts['prices_upserted']})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
