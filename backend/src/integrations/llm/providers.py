"""Catalog, runtime routing, live API discovery, and DB seeding for LLM providers."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import time
from typing import Any, Mapping
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


_LIVE_CACHE_TTL_SECONDS = 300.0
_LIVE_MODEL_CACHE: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}

_NON_CHAT_KEYWORDS = (
    "embedding",
    "embed-",
    "-embed",
    "transcribe",
    "tts",
    "whisper",
    "imagine-video",
    "imagine-image",
    "gpt-image",
    "nano-banana",
    "bge-",
    "voyage-",
)


@dataclass(frozen=True)
class ProviderModelSpec:
    """Built-in fallback/seed definition for one platform model."""

    id: str
    display_name: str
    tier: str = "reasoning"  # "reasoning" | "fast"
    vision: bool = False
    free: bool = False
    context_window: int | None = None
    prompt_micros_per_mtok: int | None = None
    completion_micros_per_mtok: int | None = None
    notes: str = ""

    def to_model_info(self) -> dict[str, Any]:
        """Serialize capability metadata into the ``models.model_info`` JSONB shape."""
        info: dict[str, Any] = {
            "tier": self.tier,
            "vision": self.vision,
            "free": self.free,
            "tool_use": True,
            "source": "catalog",
        }
        if self.context_window is not None:
            info["context_window"] = self.context_window
        if self.notes:
            info["notes"] = self.notes
        return info


@dataclass(frozen=True)
class ProviderSpec:
    """Platform provider specification and OpenAI-compatible connection details."""

    slug: str
    display_name: str
    default_base_url: str
    vault_key: str
    key_aliases: tuple[str, ...] = ()
    api_format: str = "openai_compatible"
    supports_public_access: bool = False
    public_catalog_endpoint: bool = False
    default_model_id: str = ""
    hint: str = ""
    models: tuple[ProviderModelSpec, ...] = field(default_factory=tuple)

    @property
    def all_key_names(self) -> tuple[str, ...]:
        """Return primary vault key name followed by supported legacy/env aliases."""
        return (self.vault_key, *self.key_aliases)


# Verified current 2026 platform defaults & fallbacks (supplemented at runtime by GET /models)
SUPPORTED_PROVIDERS: tuple[ProviderSpec, ...] = (
    ProviderSpec(
        slug="meta",
        display_name="Meta AI",
        default_base_url="https://api.meta.ai/v1",
        vault_key="META_API_KEY",
        default_model_id="muse-spark-1.3",
        hint="API key from api.meta.ai (live /v1/models loads once connected)",
        models=(
            ProviderModelSpec(
                id="muse-wonder-1.0",
                display_name="Muse Wonder 1.0",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Meta flagship frontier model for complex SWE & agentic work",
            ),
            ProviderModelSpec(
                id="muse-spark-1.3",
                display_name="Muse Spark 1.3",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Multimodal reasoning & tool-calling agent model",
            ),
            ProviderModelSpec(
                id="muse-spark-1.3-contributor",
                display_name="Muse Spark 1.3 (Contributor)",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Discounted contributor tier for Muse Spark 1.3",
            ),
            ProviderModelSpec(
                id="muse-spark-1.2",
                display_name="Muse Spark 1.2",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Prior Muse Spark release",
            ),
            ProviderModelSpec(
                id="muse-ember-1.0",
                display_name="Muse Ember 1.0",
                tier="fast",
                vision=True,
                context_window=1_048_576,
                notes="Fast model for sub-agents & high-volume tool calls",
            ),
            ProviderModelSpec(
                id="muse-spark-open",
                display_name="Muse Spark Open",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Open-weight Muse Spark release",
            ),
        ),
    ),
    ProviderSpec(
        slug="xiaomi",
        display_name="Xiaomi MiMo",
        default_base_url="https://api.xiaomimimo.com/v1",
        vault_key="XIAOMI_API_KEY",
        default_model_id="mimo-v2.6-pro",
        hint="API key from platform.xiaomimimo.com (live /v1/models loads once connected)",
        models=(
            ProviderModelSpec(
                id="mimo-v2.6-pro",
                display_name="MiMo v2.6 Pro",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                prompt_micros_per_mtok=435_000,
                completion_micros_per_mtok=870_000,
                notes="Full-modal understanding, deep thinking & function calling",
            ),
            ProviderModelSpec(
                id="mimo-v2.6-flash",
                display_name="MiMo v2.6 Flash",
                tier="fast",
                vision=True,
                context_window=1_048_576,
                prompt_micros_per_mtok=140_000,
                completion_micros_per_mtok=280_000,
                notes="Fast full-modal Xiaomi MiMo 2.6 Flash model",
            ),
            ProviderModelSpec(
                id="mimo-v2.6-pro-ultraspeed",
                display_name="MiMo v2.6 Pro UltraSpeed",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                prompt_micros_per_mtok=4_350_000,
                completion_micros_per_mtok=8_700_000,
                notes="High-speed flagship MiMo 2.6 Pro variant",
            ),
        ),
    ),
    ProviderSpec(
        slug="google",
        display_name="Google Gemini",
        default_base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        vault_key="GEMINI_API_KEY",
        key_aliases=("GOOGLE_API_KEY",),
        default_model_id="gemini-4-argon",
        hint="Gemini API key from aistudio.google.com/apikey (live /models loads once connected)",
        models=(
            ProviderModelSpec(
                id="gemini-4-carbon",
                display_name="Gemini 4 Carbon",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Google highest-capability frontier reasoning & SWE model",
            ),
            ProviderModelSpec(
                id="gemini-4-argon",
                display_name="Gemini 4 Argon",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Generally available deep multi-step reasoning model",
            ),
            ProviderModelSpec(
                id="gemini-4-neon",
                display_name="Gemini 4 Neon",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Balanced frontier speed and reasoning",
            ),
            ProviderModelSpec(
                id="gemini-4-hydrogen",
                display_name="Gemini 4 Hydrogen",
                tier="fast",
                vision=True,
                context_window=1_048_576,
                notes="Efficient fast coding and agentic execution",
            ),
            ProviderModelSpec(
                id="gemini-3.8-flash",
                display_name="Gemini 3.8 Flash",
                tier="fast",
                vision=True,
                context_window=1_048_576,
                notes="High-speed GA reasoning and multimodal model",
            ),
            ProviderModelSpec(
                id="gemini-3.6-flash",
                display_name="Gemini 3.6 Flash",
                tier="fast",
                vision=True,
                context_window=1_048_576,
                notes="Stable multimodal Flash workflow model",
            ),
        ),
    ),
    ProviderSpec(
        slug="openrouter",
        display_name="OpenRouter",
        default_base_url="https://openrouter.ai/api/v1",
        vault_key="OPENROUTER_API_KEY",
        public_catalog_endpoint=True,
        default_model_id="anthropic/claude-sonnet-5.5",
        hint="Create a key at openrouter.ai/keys",
        models=(
            ProviderModelSpec(
                id="anthropic/claude-sonnet-5.5",
                display_name="Anthropic: Claude Sonnet 5.5",
                tier="reasoning",
                vision=True,
                context_window=1_000_000,
                notes="Fallback entry when offline (live list loads automatically)",
            ),
            ProviderModelSpec(
                id="anthropic/claude-opus-5.5",
                display_name="Anthropic: Claude Opus 5.5",
                tier="reasoning",
                vision=True,
                context_window=1_000_000,
                notes="Fallback entry when offline",
            ),
            ProviderModelSpec(
                id="openai/gpt-6.2-astra-pro",
                display_name="OpenAI: GPT-6.2 Astra Pro",
                tier="reasoning",
                vision=True,
                context_window=1_050_000,
                notes="Fallback entry when offline",
            ),
            ProviderModelSpec(
                id="google/gemini-4-neon",
                display_name="Google: Gemini 4 Neon",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Fallback entry when offline",
            ),
            ProviderModelSpec(
                id="meta/muse-spark-1.3",
                display_name="Meta: Muse Spark 1.3",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Fallback entry when offline",
            ),
            ProviderModelSpec(
                id="xiaomi/mimo-v2.6-pro",
                display_name="Xiaomi: MiMo-V2.6-Pro",
                tier="reasoning",
                vision=True,
                context_window=1_048_576,
                notes="Fallback entry when offline",
            ),
        ),
    ),
    ProviderSpec(
        slug="opencode",
        display_name="OpenCode Zen",
        default_base_url="https://opencode.ai/zen/v1",
        vault_key="OPENCODE_API_KEY",
        supports_public_access=True,
        public_catalog_endpoint=True,
        default_model_id="big-pickle",
        hint="API key from opencode.ai/auth (free models also work via public access)",
        models=(
            ProviderModelSpec(
                id="big-pickle",
                display_name="Big Pickle",
                tier="reasoning",
                vision=False,
                free=True,
                notes="OpenCode Zen agentic coding model",
            ),
            ProviderModelSpec(
                id="mimo-v2.6-flash-free",
                display_name="MiMo-V2.6-Flash Free",
                tier="fast",
                vision=False,
                free=True,
                notes="Free OpenCode Zen tier",
            ),
            ProviderModelSpec(
                id="deepseek-v4.1-flash-free",
                display_name="DeepSeek V4.1 Flash Free",
                tier="fast",
                vision=False,
                free=True,
                notes="Free OpenCode Zen tier",
            ),
            ProviderModelSpec(
                id="nemotron-3.5-super-vl-free",
                display_name="Nemotron 3.5 Super VL Free",
                tier="reasoning",
                vision=True,
                free=True,
                notes="Free OpenCode Zen vision-language tier",
            ),
            ProviderModelSpec(
                id="claude-sonnet-5-5",
                display_name="Claude Sonnet 5.5",
                tier="reasoning",
                vision=True,
                free=False,
                notes="OpenCode Zen hosted Claude Sonnet 5.5",
            ),
            ProviderModelSpec(
                id="gemini-4-argon",
                display_name="Gemini 4 Argon",
                tier="reasoning",
                vision=True,
                free=False,
                notes="OpenCode Zen hosted Gemini 4 Argon",
            ),
        ),
    ),
)

PROVIDERS_BY_SLUG: dict[str, ProviderSpec] = {p.slug: p for p in SUPPORTED_PROVIDERS}

VAULT_KEY_TO_PROVIDER: dict[str, ProviderSpec] = {
    key_name: provider
    for provider in SUPPORTED_PROVIDERS
    for key_name in provider.all_key_names
}


@dataclass(frozen=True)
class ResolvedLLMTarget:
    """Resolved runtime connection & model for one LLM execution."""

    provider: str
    model: str
    base_url: str
    api_key: str
    effort: str = ""


def get_provider_spec(slug: str | None) -> ProviderSpec | None:
    """Return the provider specification matching ``slug``, if supported."""
    if not slug:
        return None
    return PROVIDERS_BY_SLUG.get(slug.strip().lower())


def infer_provider_from_config(base_url: str, model: str) -> str:
    """Infer the platform slug from configured base URL or model identifier."""
    low_url = (base_url or "").strip().lower()
    low_model = (model or "").strip().lower()
    if "api.meta.ai" in low_url or "muse-" in low_model:
        return "meta"
    if "xiaomimimo" in low_url or (
        low_model.startswith("mimo-") and not low_model.endswith("-free")
    ):
        return "xiaomi"
    if "generativelanguage.googleapis.com" in low_url or (
        low_model.startswith("gemini-") and "/" not in low_model
    ):
        return "google"
    if "openrouter.ai" in low_url or "/" in low_model:
        return "openrouter"
    if "opencode.ai" in low_url or low_model.endswith("-free") or low_model == "big-pickle":
        return "opencode"
    return "default"


def resolve_provider_api_key(
    provider: ProviderSpec,
    *,
    settings: Any = None,
    vault_secrets: Mapping[str, str] | None = None,
    allow_public: bool = True,
) -> tuple[str, str]:
    """Resolve ``(api_key, key_source)`` for a provider."""
    secrets_map = vault_secrets or {}
    for key_name in provider.all_key_names:
        val = secrets_map.get(key_name)
        if isinstance(val, str) and val.strip():
            return val.strip(), "vault"

    if settings is not None:
        for key_name in provider.all_key_names:
            env_val = getattr(settings, key_name, "")
            if isinstance(env_val, str) and env_val.strip():
                return env_val.strip(), "env"

        reasoning_key = getattr(settings, "REASONING_LLM_API_KEY", "") or ""
        reasoning_url = getattr(settings, "REASONING_LLM_BASE_URL", "") or ""
        reasoning_model = getattr(settings, "REASONING_LLM_MODEL", "") or ""
        if (
            reasoning_key.strip()
            and infer_provider_from_config(reasoning_url, reasoning_model) == provider.slug
        ):
            return reasoning_key.strip(), "env"

    if allow_public and provider.supports_public_access:
        return "public", "public"

    return "", "missing"


def resolve_reasoning_target(
    settings: Any,
    *,
    preferred_provider: str | None = None,
    preferred_model_id: str | None = None,
    reasoning_effort: str | None = None,
    vault_secrets: Mapping[str, str] | None = None,
) -> ResolvedLLMTarget:
    """Resolve the active reasoning ``ResolvedLLMTarget`` for a user or deployment."""
    req_provider = (preferred_provider or "").strip().lower()
    req_model = (preferred_model_id or "").strip()
    env_url = (getattr(settings, "REASONING_LLM_BASE_URL", "") or "").rstrip("/")
    env_key = (getattr(settings, "REASONING_LLM_API_KEY", "") or "").strip()
    env_model = (getattr(settings, "REASONING_LLM_MODEL", "") or "").strip()
    env_effort = (getattr(settings, "REASONING_LLM_EFFORT", "") or "").strip()
    effective_effort = (
        reasoning_effort.strip().lower()
        if isinstance(reasoning_effort, str) and reasoning_effort.strip()
        else env_effort
    )

    spec = get_provider_spec(req_provider)
    if spec is None and not req_provider:
        inferred = infer_provider_from_config(env_url, req_model or env_model)
        spec = get_provider_spec(inferred)

    if spec is not None:
        api_key, _ = resolve_provider_api_key(
            spec,
            settings=settings,
            vault_secrets=vault_secrets,
            allow_public=True,
        )
        use_env_url = (
            not req_provider
            and env_url
            and infer_provider_from_config(env_url, env_model) == spec.slug
        )
        base_url = env_url if use_env_url else spec.default_base_url.rstrip("/")
        model = req_model or env_model or spec.default_model_id
        if not api_key and env_key and not req_provider:
            api_key = env_key
            base_url = env_url or base_url
        return ResolvedLLMTarget(
            provider=spec.slug,
            model=model,
            base_url=base_url,
            api_key=api_key,
            effort=effective_effort,
        )

    return ResolvedLLMTarget(
        provider=req_provider or "default",
        model=req_model or env_model,
        base_url=env_url,
        api_key=env_key,
        effort=effective_effort,
    )


def _usd_per_token_to_micros_per_mtok(raw: Any) -> int | None:
    """Convert a USD-per-token string (e.g. '0.000003') into micros per 1M tokens."""
    if raw is None or raw == "":
        return None
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return None
    if val < 0:
        return None
    return max(0, int(round(val * 1_000_000 * 1_000_000)))


def _is_chat_model(model_id: str) -> bool:
    """Exclude batch-only suffixes, embeddings, TTS, and pure image/video models from chat selection."""
    low = model_id.lower()
    if low.endswith(":batch"):
        return False
    return not any(tok in low for tok in _NON_CHAT_KEYWORDS)


def _normalize_openai_models_payload(raw_items: list[Any]) -> list[dict[str, Any]]:
    discovered: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        raw_id = item.get("id")
        if not isinstance(raw_id, str) or not raw_id.strip():
            continue
        model_id = raw_id.strip()
        if model_id in seen or not _is_chat_model(model_id):
            continue
        seen.add(model_id)
        name = item.get("name") or item.get("display_name") or model_id
        context_len = item.get("context_length") or item.get("context_window")
        pricing = item.get("pricing") if isinstance(item.get("pricing"), dict) else {}
        prompt_micros = _usd_per_token_to_micros_per_mtok(pricing.get("prompt"))
        completion_micros = _usd_per_token_to_micros_per_mtok(pricing.get("completion"))
        is_free = (
            model_id.endswith(":free")
            or model_id.endswith("-free")
            or (prompt_micros == 0 and completion_micros == 0)
        )
        arch = item.get("architecture") if isinstance(item.get("architecture"), dict) else {}
        input_modalities = arch.get("input_modalities") or []
        vision = (
            (isinstance(input_modalities, list) and "image" in input_modalities)
            or "vision" in model_id.lower()
            or "-vl" in model_id.lower()
            or "omni" in model_id.lower()
            or "gemini" in model_id.lower()
            or "muse-" in model_id.lower()
            or "claude-" in model_id.lower()
        )
        discovered.append(
            {
                "id": model_id,
                "display_name": str(name).strip()[:255],
                "context_window": (
                    int(context_len) if isinstance(context_len, (int, float)) else None
                ),
                "vision": bool(vision),
                "free": bool(is_free),
                "prompt_micros_per_mtok": prompt_micros,
                "completion_micros_per_mtok": completion_micros,
                "source": "live",
            }
        )
    return discovered


def _normalize_google_models_payload(raw_items: list[Any]) -> list[dict[str, Any]]:
    discovered: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        methods = item.get("supportedGenerationMethods") or []
        if methods and "generateContent" not in methods:
            continue
        raw_name = str(item.get("name") or "").strip()
        model_id = raw_name.removeprefix("models/").strip()
        if not model_id or model_id in seen or not _is_chat_model(model_id):
            continue
        seen.add(model_id)
        display_name = str(item.get("displayName") or model_id).strip()[:255]
        ctx = item.get("inputTokenLimit")
        discovered.append(
            {
                "id": model_id,
                "display_name": display_name,
                "context_window": int(ctx) if isinstance(ctx, (int, float)) else None,
                "vision": True,
                "free": False,
                "prompt_micros_per_mtok": None,
                "completion_micros_per_mtok": None,
                "source": "live",
            }
        )
    return discovered


def clear_live_model_cache(provider_slug: str | None = None) -> None:
    """Clear cached live model listings (e.g. after updating a key or on manual refresh)."""
    if provider_slug is None:
        _LIVE_MODEL_CACHE.clear()
        return
    for key in [k for k in _LIVE_MODEL_CACHE if k[0] == provider_slug]:
        _LIVE_MODEL_CACHE.pop(key, None)


async def fetch_provider_models(
    provider: ProviderSpec,
    *,
    api_key: str | None = None,
    base_url: str | None = None,
    timeout: float = 6.0,
    use_cache: bool = True,
) -> list[dict[str, Any]]:
    """Query a provider's live models API and return normalized model entries.

    Supports standard OpenAI-compatible ``GET /models`` endpoints as well as
    Google's native ``GET /v1beta/models`` fallback when ``x-goog-api-key`` is
    used. Caches successful non-empty responses for ``_LIVE_CACHE_TTL_SECONDS``.
    """
    token = (api_key or "").strip()
    cache_key = (provider.slug, "keyed" if token else "public")
    now = time.monotonic()
    if use_cache and cache_key in _LIVE_CACHE_STATE():
        cached_at, cached_items = _LIVE_MODEL_CACHE[cache_key]
        if now - cached_at < _LIVE_CACHE_TTL_SECONDS:
            return list(cached_items)

    root_url = (base_url or provider.default_base_url).rstrip("/")
    headers: dict[str, str] = {"User-Agent": "vigil-agent/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    elif provider.supports_public_access:
        headers["Authorization"] = "Bearer public"
    elif not provider.public_catalog_endpoint:
        return []

    discovered: list[dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.get(f"{root_url}/models", headers=headers)
            if res.status_code == 200:
                payload = res.json()
                raw_items = payload.get("data") if isinstance(payload, dict) else None
                if isinstance(raw_items, list):
                    discovered = _normalize_openai_models_payload(raw_items)
            elif provider.slug == "google" and token:
                google_res = await client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    headers={"x-goog-api-key": token, "User-Agent": "vigil-agent/1.0"},
                )
                if google_res.status_code == 200:
                    google_payload = google_res.json()
                    raw_models = (
                        google_payload.get("models")
                        if isinstance(google_payload, dict)
                        else None
                    )
                    if isinstance(raw_models, list):
                        discovered = _normalize_google_models_payload(raw_models)
    except (httpx.HTTPError, ValueError):
        return []

    if discovered:
        _LIVE_MODEL_CACHE[cache_key] = (now, list(discovered))
    return discovered


def _LIVE_CACHE_STATE() -> dict[tuple[str, str], tuple[float, list[dict[str, Any]]]]:
    return _LIVE_MODEL_CACHE


async def fetch_all_reachable_models(
    keys_by_provider: Mapping[str, str] | None = None,
    *,
    use_cache: bool = True,
) -> dict[str, list[dict[str, Any]]]:
    """Concurrently fetch live model catalogs for all public or keyed providers."""
    keys = keys_by_provider or {}

    async def _one(spec: ProviderSpec) -> tuple[str, list[dict[str, Any]]]:
        token = keys.get(spec.slug)
        if not token and not spec.public_catalog_endpoint and not spec.supports_public_access:
            return spec.slug, []
        items = await fetch_provider_models(
            spec,
            api_key=token,
            use_cache=use_cache,
        )
        return spec.slug, items

    pairs = await asyncio.gather(*(_one(spec) for spec in SUPPORTED_PROVIDERS))
    return dict(pairs)


async def seed_providers_and_models(
    session: AsyncSession,
    *,
    include_pricing: bool = True,
    live_fetch: bool = True,
    api_keys: Mapping[str, str] | None = None,
) -> dict[str, int]:
    """Idempotently seed ``providers``, global ``models``, and ``model_prices``.

    By default queries live ``/models`` APIs (OpenRouter, OpenCode, and any
    keyed provider) so freshly seeded catalogs mirror actual live platform models,
    falling back gracefully to ``SUPPORTED_PROVIDERS`` specs when offline or
    unauthenticated.
    """
    from src.schemas.providers import LLMModel, ProviderModel
    from src.schemas.system import ModelPriceModel

    providers_created = 0
    providers_updated = 0
    models_created = 0
    models_updated = 0
    prices_upserted = 0
    keys = api_keys or {}

    existing_providers = (
        await session.execute(select(ProviderModel))
    ).scalars().all()
    provider_by_slug: dict[str, ProviderModel] = {
        p.slug: p for p in existing_providers
    }

    for spec in SUPPORTED_PROVIDERS:
        prov = provider_by_slug.get(spec.slug)
        if prov is None:
            prov = ProviderModel(
                slug=spec.slug,
                display_name=spec.display_name,
                default_base_url=spec.default_base_url,
                api_format=spec.api_format,
                enabled=True,
            )
            session.add(prov)
            await session.flush()
            provider_by_slug[spec.slug] = prov
            providers_created += 1
        else:
            changed = False
            if prov.display_name != spec.display_name:
                prov.display_name = spec.display_name
                changed = True
            if prov.default_base_url != spec.default_base_url:
                prov.default_base_url = spec.default_base_url
                changed = True
            if prov.api_format != spec.api_format:
                prov.api_format = spec.api_format
                changed = True
            if not prov.enabled:
                prov.enabled = True
                changed = True
            if changed:
                providers_updated += 1

    existing_global_models = (
        await session.execute(
            select(LLMModel).where(LLMModel.user_id.is_(None))
        )
    ).scalars().all()
    model_by_key: dict[tuple[UUID, str], LLMModel] = {
        (m.provider_id, m.model_tag): m for m in existing_global_models
    }

    existing_prices: dict[str, ModelPriceModel] = {}
    if include_pricing:
        price_rows = (await session.execute(select(ModelPriceModel))).scalars().all()
        existing_prices = {p.model: p for p in price_rows}

    def _upsert_price(
        model_tag: str,
        prompt_micros: int | None,
        completion_micros: int | None,
    ) -> None:
        nonlocal prices_upserted
        if not include_pricing or prompt_micros is None or completion_micros is None:
            return
        price_row = existing_prices.get(model_tag)
        if price_row is None:
            price_row = ModelPriceModel(
                model=model_tag,
                prompt_micros_per_mtok=prompt_micros,
                completion_micros_per_mtok=completion_micros,
                currency="USD",
            )
            session.add(price_row)
            existing_prices[model_tag] = price_row
            prices_upserted += 1
        elif (
            price_row.prompt_micros_per_mtok != prompt_micros
            or price_row.completion_micros_per_mtok != completion_micros
        ):
            price_row.prompt_micros_per_mtok = prompt_micros
            price_row.completion_micros_per_mtok = completion_micros
            prices_upserted += 1

    def _upsert_global_model(
        *,
        prov_id: UUID,
        tag: str,
        display_name: str,
        info: dict[str, Any],
        prompt_micros: int | None,
        completion_micros: int | None,
    ) -> None:
        nonlocal models_created, models_updated
        key = (prov_id, tag)
        row = model_by_key.get(key)
        if row is None:
            row = LLMModel(
                user_id=None,
                provider_id=prov_id,
                configured_provider_id=None,
                model_tag=tag,
                display_name=display_name,
                model_info=info,
                prompt_micros_per_mtok=prompt_micros,
                completion_micros_per_mtok=completion_micros,
                currency="USD",
            )
            session.add(row)
            model_by_key[key] = row
            models_created += 1
        else:
            changed = False
            if row.display_name != display_name:
                row.display_name = display_name
                changed = True
            if row.model_info != info:
                row.model_info = info
                changed = True
            if prompt_micros is not None and row.prompt_micros_per_mtok != prompt_micros:
                row.prompt_micros_per_mtok = prompt_micros
                changed = True
            if (
                completion_micros is not None
                and row.completion_micros_per_mtok != completion_micros
            ):
                row.completion_micros_per_mtok = completion_micros
                changed = True
            if changed:
                models_updated += 1
        _upsert_price(tag, prompt_micros, completion_micros)

    live_by_slug: dict[str, list[dict[str, Any]]] = {}
    if live_fetch:
        keys_by_slug = {
            spec.slug: next(
                (keys[k].strip() for k in spec.all_key_names if keys.get(k, "").strip()),
                "",
            )
            for spec in SUPPORTED_PROVIDERS
        }
        live_by_slug = await fetch_all_reachable_models(keys_by_slug, use_cache=False)

    for spec in SUPPORTED_PROVIDERS:
        prov = provider_by_slug[spec.slug]
        live_items = live_by_slug.get(spec.slug) or []
        if live_items:
            for item in live_items:
                tag = item["id"]
                live_info: dict[str, Any] = {
                    "tier": (
                        "fast"
                        if any(w in tag.lower() for w in ("flash", "mini", "nano", "hydrogen", "ember", "lite"))
                        else "reasoning"
                    ),
                    "vision": bool(item.get("vision")),
                    "free": bool(item.get("free")),
                    "tool_use": True,
                    "source": "live",
                }
                if item.get("context_window") is not None:
                    live_info["context_window"] = item["context_window"]
                _upsert_global_model(
                    prov_id=prov.id,
                    tag=tag,
                    display_name=item.get("display_name") or tag,
                    info=live_info,
                    prompt_micros=item.get("prompt_micros_per_mtok"),
                    completion_micros=item.get("completion_micros_per_mtok"),
                )
        else:
            for m in spec.models:
                _upsert_global_model(
                    prov_id=prov.id,
                    tag=m.id,
                    display_name=m.display_name,
                    info=m.to_model_info(),
                    prompt_micros=m.prompt_micros_per_mtok,
                    completion_micros=m.completion_micros_per_mtok,
                )

    await session.commit()
    return {
        "providers_created": providers_created,
        "providers_updated": providers_updated,
        "models_created": models_created,
        "models_updated": models_updated,
        "prices_upserted": prices_upserted,
    }


async def sync_user_configured_provider(
    session: AsyncSession,
    user_id: UUID,
    provider_slug: str,
    *,
    vault_secret_id: UUID | None = None,
    base_url: str | None = None,
    enabled: bool = True,
) -> UUID | None:
    """Ensure a ``configured_providers`` row exists for ``(user_id, provider_slug)``."""
    from src.schemas.providers import ConfiguredProviderModel, ProviderModel

    spec = get_provider_spec(provider_slug)
    if spec is None:
        return None
    prov = (
        await session.execute(
            select(ProviderModel).where(ProviderModel.slug == spec.slug)
        )
    ).scalar_one_or_none()
    if prov is None:
        await seed_providers_and_models(session, include_pricing=True, live_fetch=False)
        prov = (
            await session.execute(
                select(ProviderModel).where(ProviderModel.slug == spec.slug)
            )
        ).scalar_one_or_none()
    if prov is None:
        return None

    cfg = (
        await session.execute(
            select(ConfiguredProviderModel).where(
                ConfiguredProviderModel.user_id == user_id,
                ConfiguredProviderModel.provider_id == prov.id,
            )
        )
    ).scalar_one_or_none()

    if cfg is None:
        cfg = ConfiguredProviderModel(
            user_id=user_id,
            provider_id=prov.id,
            display_name=spec.display_name,
            base_url=base_url,
            vault_secret_id=vault_secret_id,
            enabled=enabled,
        )
        session.add(cfg)
    else:
        if vault_secret_id is not None:
            cfg.vault_secret_id = vault_secret_id
        if base_url is not None:
            cfg.base_url = base_url
        cfg.enabled = enabled
    await session.flush()
    return cfg.id


async def sync_user_selected_model(
    session: AsyncSession,
    user_id: UUID,
    provider_slug: str,
    model_tag: str,
) -> UUID | None:
    """Resolve or create the ``models`` row for ``(provider_slug, model_tag)`` and point ``users.selected_model_id`` at it."""
    from src.schemas.identity import UserModel
    from src.schemas.providers import LLMModel, ProviderModel
    from src.schemas.vault import VaultSecretModel

    spec = get_provider_spec(provider_slug)
    if spec is None or not model_tag.strip():
        return None
    tag = model_tag.strip()

    prov = (
        await session.execute(
            select(ProviderModel).where(ProviderModel.slug == spec.slug)
        )
    ).scalar_one_or_none()
    if prov is None:
        await seed_providers_and_models(session, include_pricing=True, live_fetch=False)
        prov = (
            await session.execute(
                select(ProviderModel).where(ProviderModel.slug == spec.slug)
            )
        ).scalar_one_or_none()
    if prov is None:
        return None

    vault_row = (
        await session.execute(
            select(VaultSecretModel).where(
                VaultSecretModel.user_id == user_id,
                VaultSecretModel.key_name.in_(list(spec.all_key_names)),
            )
        )
    ).scalar_one_or_none()
    cfg_id = await sync_user_configured_provider(
        session,
        user_id,
        spec.slug,
        vault_secret_id=vault_row.id if vault_row is not None else None,
        enabled=True,
    )

    model_row = (
        await session.execute(
            select(LLMModel).where(
                LLMModel.provider_id == prov.id,
                LLMModel.model_tag == tag,
                LLMModel.user_id.is_(None),
            )
        )
    ).scalar_one_or_none()

    if model_row is None:
        model_row = (
            await session.execute(
                select(LLMModel).where(
                    LLMModel.provider_id == prov.id,
                    LLMModel.model_tag == tag,
                    LLMModel.user_id == user_id,
                )
            )
        ).scalar_one_or_none()

    if model_row is None:
        model_row = LLMModel(
            user_id=user_id,
            provider_id=prov.id,
            configured_provider_id=cfg_id,
            model_tag=tag,
            display_name=tag,
            model_info={
                "tier": "fast" if "flash" in tag.lower() or "mini" in tag.lower() else "reasoning",
                "vision": "vision" in tag.lower() or "omni" in tag.lower() or "gemini" in tag.lower(),
                "free": tag.endswith("-free") or tag.endswith(":free"),
                "tool_use": True,
                "source": "custom",
            },
            currency="USD",
        )
        session.add(model_row)
        await session.flush()

    user_row = (
        await session.execute(select(UserModel).where(UserModel.id == user_id))
    ).scalar_one_or_none()
    if user_row is not None:
        user_row.selected_model_id = model_row.id

    await session.commit()
    return model_row.id
