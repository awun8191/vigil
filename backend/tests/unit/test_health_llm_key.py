"""Health must report a missing model key, not claim everything is fine.

An install with no provider key answered every prompt with
"Acknowledged: <prompt>" while /health said "ok".
"""
from __future__ import annotations

import pytest

from src.config.settings import Settings
from src.modules.health.service import HealthService

SECRET = "unit-test-only-not-a-real-key"


def _service(env: str = "production", **overrides: object) -> HealthService:
    values: dict[str, object] = {
        "APP_ENV": env,
        "SECRET_KEY": SECRET,
        "REASONING_LLM_API_KEY": "",
        "FAST_LLM_API_KEY": "",
    }
    values.update(overrides)
    settings = Settings(**values)  # type: ignore[arg-type]
    return HealthService(session=None, settings=settings)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_missing_key_degrades_health(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service()

    async def db_ok() -> bool:
        return True

    monkeypatch.setattr(service, "check_database", db_ok)
    dto = await service.get_system_status()

    details = dto.details or {}
    assert dto.status == "degraded"
    assert details["llm"] == "key_missing"
    assert "REASONING_LLM_API_KEY" in str(details["llm_error"])


@pytest.mark.asyncio
async def test_a_present_key_reports_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service(REASONING_LLM_API_KEY="sk-configured")

    async def db_ok() -> bool:
        return True

    monkeypatch.setattr(service, "check_database", db_ok)
    dto = await service.get_system_status()

    details = dto.details or {}
    assert dto.status == "ok"
    assert details["llm"] == "configured"
    assert "llm_error" not in details


@pytest.mark.asyncio
async def test_a_broken_database_still_degrades(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service(REASONING_LLM_API_KEY="sk-configured")

    async def db_down() -> bool:
        return False

    monkeypatch.setattr(service, "check_database", db_down)
    dto = await service.get_system_status()

    assert dto.status == "degraded"
    assert dto.database_connected is False
