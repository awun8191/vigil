"""Unit tests for multi-provider LLM catalog, live /models fetch, DB seeder, and routing."""
from __future__ import annotations

import json
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest

from scripts.seed_providers_and_models import _parse_args
from src.config.settings import Settings
from src.integrations.llm.client import LLMClient
from src.integrations.llm.providers import (
    PROVIDERS_BY_SLUG,
    SUPPORTED_PROVIDERS,
    ResolvedLLMTarget,
    clear_live_model_cache,
    fetch_provider_models,
    infer_provider_from_config,
    resolve_reasoning_target,
    seed_providers_and_models,
)
from src.integrations.repositories import LLMResponseDTO
from src.modules.runs.service import RunsService
from src.modules.settings.service import SettingsService
from src.modules.settings.validators import validate_api_key
from src.modules.settings.vault import InMemoryVaultStore, KeyVaultService
from src.schemas.providers import LLMModel, ProviderModel
from src.schemas.system import ModelPriceModel


def test_supported_providers_cover_requested_platforms() -> None:
    slugs = {p.slug for p in SUPPORTED_PROVIDERS}
    assert slugs == {"meta", "xiaomi", "google", "openrouter", "opencode"}

    assert PROVIDERS_BY_SLUG["meta"].default_base_url == "https://api.meta.ai/v1"
    assert PROVIDERS_BY_SLUG["xiaomi"].default_base_url == "https://api.xiaomimimo.com/v1"
    assert (
        PROVIDERS_BY_SLUG["google"].default_base_url
        == "https://generativelanguage.googleapis.com/v1beta/openai"
    )
    assert PROVIDERS_BY_SLUG["openrouter"].default_base_url == "https://openrouter.ai/api/v1"
    assert PROVIDERS_BY_SLUG["opencode"].default_base_url == "https://opencode.ai/zen/v1"
    assert PROVIDERS_BY_SLUG["opencode"].supports_public_access is True


def test_resolve_reasoning_target_prefers_vault_then_env_then_public() -> None:
    settings = Settings(
        APP_ENV="development",
        REASONING_LLM_API_KEY="env-meta-key",
        REASONING_LLM_BASE_URL="https://api.meta.ai/v1",
        REASONING_LLM_MODEL="muse-spark-1.3",
        GEMINI_API_KEY="env-gemini-key",
    )

    target = resolve_reasoning_target(
        settings,
        preferred_provider="google",
        preferred_model_id="gemini-4-argon",
        vault_secrets={"GEMINI_API_KEY": "vault-gemini-key"},
    )
    assert target.provider == "google"
    assert target.model == "gemini-4-argon"
    assert target.base_url == "https://generativelanguage.googleapis.com/v1beta/openai"
    assert target.api_key == "vault-gemini-key"

    env_target = resolve_reasoning_target(
        settings,
        preferred_provider="google",
        preferred_model_id="gemini-4-hydrogen",
        vault_secrets={},
    )
    assert env_target.api_key == "env-gemini-key"

    opencode_target = resolve_reasoning_target(
        settings,
        preferred_provider="opencode",
        preferred_model_id="big-pickle",
        vault_secrets={},
    )
    assert opencode_target.provider == "opencode"
    assert opencode_target.base_url == "https://opencode.ai/zen/v1"
    assert opencode_target.api_key == "public"

    assert (
        infer_provider_from_config(
            settings.REASONING_LLM_BASE_URL, settings.REASONING_LLM_MODEL
        )
        == "meta"
    )


async def test_fetch_provider_models_queries_live_endpoints_and_google_fallback() -> None:
    clear_live_model_cache()
    calls: list[tuple[str, str | None, str | None]] = []

    class _FakeAsyncClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        async def __aenter__(self) -> _FakeAsyncClient:
            return self

        async def __aexit__(self, *args: Any) -> None:
            return None

        async def get(self, url: str, headers: dict[str, str] | None = None) -> httpx.Response:
            hdrs = headers or {}
            calls.append((url, hdrs.get("Authorization"), hdrs.get("x-goog-api-key")))
            if "openrouter.ai" in url:
                return httpx.Response(
                    200,
                    json={
                        "data": [
                            {
                                "id": "google/gemini-4-neon",
                                "name": "Google: Gemini 4 Neon",
                                "context_length": 1048576,
                                "pricing": {"prompt": "0.000001", "completion": "0.000005"},
                                "architecture": {"input_modalities": ["text", "image"]},
                            },
                            {
                                "id": "google/gemini-4-neon:batch",
                                "name": "Google: Gemini 4 Neon (batch)",
                                "context_length": 1048576,
                            },
                        ]
                    },
                )
            if url.endswith("/v1beta/openai/models"):
                return httpx.Response(404, json={"error": {"message": "not found"}})
            if url.endswith("/v1beta/models"):
                return httpx.Response(
                    200,
                    json={
                        "models": [
                            {
                                "name": "models/gemini-4-carbon",
                                "displayName": "Gemini 4 Carbon",
                                "inputTokenLimit": 1048576,
                                "supportedGenerationMethods": ["generateContent"],
                            },
                            {
                                "name": "models/gemini-embedding-001",
                                "displayName": "Gemini Embedding 001",
                                "supportedGenerationMethods": ["embedContent"],
                            },
                        ]
                    },
                )
            return httpx.Response(200, json={"data": []})

    with patch("src.integrations.llm.providers.httpx.AsyncClient", _FakeAsyncClient):
        or_models = await fetch_provider_models(PROVIDERS_BY_SLUG["openrouter"], use_cache=False)
        google_models = await fetch_provider_models(
            PROVIDERS_BY_SLUG["google"], api_key="gem-secret", use_cache=False
        )

    assert [m["id"] for m in or_models] == ["google/gemini-4-neon"]
    assert or_models[0]["prompt_micros_per_mtok"] == 1_000_000
    assert or_models[0]["completion_micros_per_mtok"] == 5_000_000
    assert or_models[0]["vision"] is True

    assert [m["id"] for m in google_models] == ["gemini-4-carbon"]
    assert google_models[0]["context_window"] == 1_048_576
    assert any(u.endswith("/v1beta/models") and goog == "gem-secret" for u, _, goog in calls)


async def test_llm_client_with_reasoning_override_routes_complete_and_stream() -> None:
    captured: list[dict[str, Any]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        captured.append(
            {
                "url": str(request.url),
                "auth": request.headers.get("Authorization"),
                "x_title": request.headers.get("X-Title"),
                "payload": json.loads(request.content),
            }
        )
        if json.loads(request.content).get("stream"):
            sse = (
                'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'
                'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return httpx.Response(
            200,
            json={
                "model": "anthropic/claude-sonnet-5.5",
                "choices": [{"message": {"content": "Hello from OpenRouter"}}],
                "usage": {"prompt_tokens": 5, "completion_tokens": 4},
            },
        )

    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    base_settings = Settings(APP_ENV="development", REASONING_LLM_API_KEY="base-key")
    base_client = LLMClient(base_settings, client=http)
    scoped_client = base_client.with_reasoning_override(
        ResolvedLLMTarget(
            provider="openrouter",
            model="anthropic/claude-sonnet-5.5",
            base_url="https://openrouter.ai/api/v1",
            api_key="or-secret-123",
        )
    )
    try:
        res: LLMResponseDTO = await scoped_client.complete(
            [{"role": "user", "content": "hi"}],
            tier="reasoning",
        )
        assert res.content == "Hello from OpenRouter"
        assert res.model == "anthropic/claude-sonnet-5.5"

        chunks = []
        async for chunk in scoped_client.stream_complete(
            [{"role": "user", "content": "hi"}],
            tier="reasoning",
        ):
            chunks.append(chunk)
        assert any(c.delta_content == "Hi" for c in chunks)
        assert base_client._reasoning_override is None
    finally:
        await http.aclose()

    assert len(captured) == 2
    assert captured[0]["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert captured[0]["auth"] == "Bearer or-secret-123"
    assert captured[0]["x_title"] == "Vigil"
    assert captured[0]["payload"]["model"] == "anthropic/claude-sonnet-5.5"
    assert "reasoning_effort" not in captured[0]["payload"]


async def test_validate_api_key_supports_all_five_platforms() -> None:
    calls: list[tuple[str, str | None, str | None]] = []

    class _FakeAsyncClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        async def __aenter__(self) -> _FakeAsyncClient:
            return self

        async def __aexit__(self, *args: Any) -> None:
            return None

        async def get(self, url: str, headers: dict[str, str] | None = None) -> httpx.Response:
            hdrs = headers or {}
            calls.append((url, hdrs.get("Authorization"), hdrs.get("x-goog-api-key")))
            if "openrouter" in url:
                return httpx.Response(200, json={"data": {"label": "ok"}})
            if url.endswith("/v1beta/openai/models"):
                return httpx.Response(404, json={"error": {"message": "not found"}})
            if url.endswith("/v1beta/models"):
                return httpx.Response(200, json={"models": []})
            if "xiaomimimo" in url and hdrs.get("Authorization") == "Bearer bad":
                return httpx.Response(401, json={"error": {"message": "invalid key"}})
            return httpx.Response(200, json={"data": [{"id": "model-1"}]})

    settings = Settings(APP_ENV="test")
    with patch("src.modules.settings.validators.httpx.AsyncClient", _FakeAsyncClient):
        r_meta = await validate_api_key("META_API_KEY", "Bearer meta-tok", settings)
        r_google = await validate_api_key("GEMINI_API_KEY", "gem-tok", settings)
        r_or = await validate_api_key("OPENROUTER_API_KEY", "or-tok", settings)
        r_oc = await validate_api_key("OPENCODE_API_KEY", "oc-tok", settings)
        r_bad = await validate_api_key("XIAOMI_API_KEY", "bad", settings)

    assert r_meta.valid and r_meta.provider == "meta"
    assert r_google.valid and r_google.provider == "google"
    assert r_or.valid and r_or.provider == "openrouter"
    assert r_oc.valid and r_oc.provider == "opencode"
    assert not r_bad.valid and r_bad.status_code == 401
    assert ("https://openrouter.ai/api/v1/auth/key", "Bearer or-tok", None) in calls
    assert ("https://api.meta.ai/v1/models", "Bearer meta-tok", None) in calls
    assert ("https://generativelanguage.googleapis.com/v1beta/models", None, "gem-tok") in calls


class _FakeResult:
    def __init__(self, rows: list[Any]) -> None:
        self._rows = rows

    def scalars(self) -> _FakeResult:
        return self

    def all(self) -> list[Any]:
        return list(self._rows)


class _InMemoryCatalogSession:
    """Minimal async session double for testing ``seed_providers_and_models``."""

    def __init__(self) -> None:
        self.providers: list[ProviderModel] = []
        self.models: list[LLMModel] = []
        self.prices: list[ModelPriceModel] = []
        self.commits = 0

    def add(self, obj: Any) -> None:
        if getattr(obj, "id", None) is None:
            obj.id = uuid4()
        if isinstance(obj, ProviderModel):
            self.providers.append(obj)
        elif isinstance(obj, LLMModel):
            self.models.append(obj)
        elif isinstance(obj, ModelPriceModel):
            self.prices.append(obj)

    async def flush(self) -> None:
        return None

    async def commit(self) -> None:
        self.commits += 1

    async def execute(self, stmt: Any) -> _FakeResult:
        sql = str(stmt)
        if "FROM providers" in sql:
            return _FakeResult(self.providers)
        if "FROM models" in sql:
            return _FakeResult([m for m in self.models if m.user_id is None])
        if "FROM model_prices" in sql:
            return _FakeResult(self.prices)
        return _FakeResult([])


async def test_seed_providers_and_models_is_idempotent_and_repairs_wiped_tables() -> None:
    db = _InMemoryCatalogSession()
    first = await seed_providers_and_models(db, live_fetch=False)  # type: ignore[arg-type]
    expected_models = sum(len(p.models) for p in SUPPORTED_PROVIDERS)
    assert first["providers_created"] == 5
    assert first["models_created"] == expected_models
    assert len(db.providers) == 5
    assert len(db.models) == expected_models
    assert first["prices_upserted"] > 0

    prov_ids_before: dict[str, UUID] = {p.slug: p.id for p in db.providers}
    second = await seed_providers_and_models(db, live_fetch=False)  # type: ignore[arg-type]
    assert second["providers_created"] == 0
    assert second["models_created"] == 0
    assert {p.slug: p.id for p in db.providers} == prov_ids_before

    db.providers.clear()
    db.models.clear()
    db.prices.clear()
    reseeded = await seed_providers_and_models(db, live_fetch=False)  # type: ignore[arg-type]
    assert reseeded["providers_created"] == 5
    assert reseeded["models_created"] == expected_models


async def test_settings_catalog_and_runs_service_honor_selected_provider_and_model() -> None:
    SettingsService._user_settings.clear()
    settings = Settings(APP_ENV="development", SECRET_KEY="0" * 64)
    uid = uuid4()

    svc = SettingsService(session=None, settings=settings)  # type: ignore[arg-type]
    vault = KeyVaultService(session=None, settings=settings, store=InMemoryVaultStore())  # type: ignore[arg-type]
    await vault.set_secret(uid, "XIAOMI_API_KEY", "mimo-secret-xyz")
    await svc.update_user_settings(
        uid,
        {
            "preferred_model_provider": "xiaomi",
            "preferred_model_id": "mimo-v2.6-pro",
        },
    )

    with patch(
        "src.integrations.llm.providers.fetch_all_reachable_models",
        return_value={
            "xiaomi": [{"id": "mimo-v2.6-pro", "display_name": "MiMo v2.6 Pro", "vision": True, "free": False}],
            "openrouter": [{"id": "google/gemini-4-neon", "display_name": "Google: Gemini 4 Neon", "vision": True, "free": False}],
            "opencode": [{"id": "big-pickle", "display_name": "Big Pickle", "vision": False, "free": True}],
        },
    ):
        catalog = await svc.get_model_catalog(uid, vault=vault, refresh=False)

    assert catalog.active_provider == "xiaomi"
    assert catalog.active_model_id == "mimo-v2.6-pro"
    xiaomi = next(p for p in catalog.providers if p.slug == "xiaomi")
    assert xiaomi.has_key is True
    assert xiaomi.key_source == "vault"
    assert xiaomi.models[0].source == "live"

    updated = await svc.update_user_settings(uid, {"preferred_model_provider": "google"})
    assert updated.preferred_model_provider == "google"
    assert updated.preferred_model_id == "gemini-4-argon"

    runs = RunsService(session=None, settings=settings)
    ctx_target = await runs._resolve_user_model_target(None)
    assert ctx_target.model == settings.REASONING_LLM_MODEL


def test_seed_script_cli_arg_parser() -> None:
    args_default = _parse_args([])
    assert args_default.offline is False
    assert args_default.no_pricing is False

    args_offline = _parse_args(["--offline", "--no-pricing"])
    assert args_offline.offline is True
    assert args_offline.no_pricing is True
