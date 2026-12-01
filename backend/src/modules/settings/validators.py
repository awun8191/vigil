"""Provider credential validators used by the vault test endpoints.

A validator proves a key works against the provider that owns it. It never
stores the value and never returns it. The response always reports what
happened: ``valid`` is the provider's verdict, not an exception.
"""
from __future__ import annotations

from typing import Any

import httpx
from pydantic import BaseModel, Field

from src.config.settings import Settings
from src.integrations.llm.providers import VAULT_KEY_TO_PROVIDER
from src.modules.settings.vault import normalize_key_name, normalize_secret_value

GROQ_API_KEY = "GROQ_API_KEY"
META_API_KEY = "META_API_KEY"
XIAOMI_API_KEY = "XIAOMI_API_KEY"
GEMINI_API_KEY = "GEMINI_API_KEY"
GOOGLE_API_KEY = "GOOGLE_API_KEY"
OPENROUTER_API_KEY = "OPENROUTER_API_KEY"
OPENCODE_API_KEY = "OPENCODE_API_KEY"


class ValidateSecretRequest(BaseModel):
    """Request payload to validate a key before storing it."""

    key: str = Field(..., min_length=1, description="Secret name/identifier")
    value: str = Field(..., min_length=1, description="Plaintext value to validate")


class VaultValidationResponse(BaseModel):
    """Result of one provider check. A bad key is a report, not a server error."""

    key_name: str
    provider: str
    valid: bool
    status_code: int | None = None
    message: str


async def validate_api_key(
    key: str,
    value: str,
    settings: Settings,
) -> VaultValidationResponse:
    """Validate one key against its provider, if a validator exists."""
    try:
        key_name = normalize_key_name(key)
    except ValueError as exc:
        return VaultValidationResponse(
            key_name=key.strip(),
            provider="unknown",
            valid=False,
            message=str(exc),
        )
    normalized_value = normalize_secret_value(key_name, value)

    if key_name.upper() == GROQ_API_KEY:
        return await _validate_bearer_endpoint(
            key_name=key_name,
            value=normalized_value,
            provider_slug="groq",
            provider_label="Groq",
            url=f"{settings.GROQ_BASE_URL.rstrip('/')}/models",
        )

    provider_spec = VAULT_KEY_TO_PROVIDER.get(key_name.upper())
    if provider_spec is not None:
        if provider_spec.slug == "google":
            return await _validate_google_key(key_name=key_name, value=normalized_value)
        check_path = "/auth/key" if provider_spec.slug == "openrouter" else "/models"
        return await _validate_bearer_endpoint(
            key_name=key_name,
            value=normalized_value,
            provider_slug=provider_spec.slug,
            provider_label=provider_spec.display_name,
            url=f"{provider_spec.default_base_url.rstrip('/')}{check_path}",
        )

    return VaultValidationResponse(
        key_name=key_name,
        provider="unknown",
        valid=False,
        message=f"No key validator is configured for {key_name!r} yet.",
    )


async def _validate_bearer_endpoint(
    *,
    key_name: str,
    value: str,
    provider_slug: str,
    provider_label: str,
    url: str,
) -> VaultValidationResponse:
    """Check one Bearer API key against a provider HTTP validation endpoint."""
    if not value:
        return VaultValidationResponse(
            key_name=key_name,
            provider=provider_slug,
            valid=False,
            message=f"The {provider_label} key is empty.",
        )

    headers = {"Authorization": f"Bearer {value}", "User-Agent": "vigil-agent/1.0"}

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        return VaultValidationResponse(
            key_name=key_name,
            provider=provider_slug,
            valid=False,
            message=f"Could not reach {provider_label}: {exc}",
        )

    if response.status_code == 200:
        return VaultValidationResponse(
            key_name=key_name,
            provider=provider_slug,
            valid=True,
            status_code=200,
            message=f"{provider_label} accepted the key.",
        )

    if response.status_code in (401, 403):
        return VaultValidationResponse(
            key_name=key_name,
            provider=provider_slug,
            valid=False,
            status_code=response.status_code,
            message=(
                f"{provider_label} rejected the key "
                f"(HTTP {response.status_code}). Check that it is a {provider_label} API key."
            ),
        )

    detail = _short_detail(response)
    return VaultValidationResponse(
        key_name=key_name,
        provider=provider_slug,
        valid=False,
        status_code=response.status_code,
        message=f"{provider_label} returned HTTP {response.status_code}.{detail}",
    )


async def _validate_google_key(
    *,
    key_name: str,
    value: str,
) -> VaultValidationResponse:
    """Validate a Google Gemini key via OpenAI-compat /models with /v1beta/models fallback."""
    if not value:
        return VaultValidationResponse(
            key_name=key_name,
            provider="google",
            valid=False,
            message="The Google Gemini key is empty.",
        )

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(
                "https://generativelanguage.googleapis.com/v1beta/openai/models",
                headers={"Authorization": f"Bearer {value}", "User-Agent": "vigil-agent/1.0"},
            )
            if res.status_code == 404:
                res = await client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    headers={"x-goog-api-key": value, "User-Agent": "vigil-agent/1.0"},
                )
    except httpx.HTTPError as exc:
        return VaultValidationResponse(
            key_name=key_name,
            provider="google",
            valid=False,
            message=f"Could not reach Google Gemini: {exc}",
        )

    if res.status_code == 200:
        return VaultValidationResponse(
            key_name=key_name,
            provider="google",
            valid=True,
            status_code=200,
            message="Google Gemini accepted the key.",
        )
    if res.status_code in (400, 401, 403):
        detail = _short_detail(res)
        return VaultValidationResponse(
            key_name=key_name,
            provider="google",
            valid=False,
            status_code=res.status_code,
            message=f"Google Gemini rejected the key (HTTP {res.status_code}).{detail}",
        )
    detail = _short_detail(res)
    return VaultValidationResponse(
        key_name=key_name,
        provider="google",
        valid=False,
        status_code=res.status_code,
        message=f"Google Gemini returned HTTP {res.status_code}.{detail}",
    )


def _short_detail(response: httpx.Response) -> str:
    """Return a short, non-secret error detail from a provider response."""
    try:
        payload: Any = response.json()
    except ValueError:
        return ""
    if isinstance(payload, dict):
        error = payload.get("error")
        if isinstance(error, dict):
            message = error.get("message")
            if isinstance(message, str) and message:
                return f" {message[:200]}"
        if isinstance(error, str) and error:
            return f" {error[:200]}"
    return ""
