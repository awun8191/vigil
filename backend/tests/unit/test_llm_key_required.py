"""A missing model key must raise, not answer with a placeholder.

The deployed API once answered every prompt with "Acknowledged: <prompt>"
because the container had no provider key and the client quietly fell back to
an offline stub. The install looked healthy and said nothing useful.
"""
from __future__ import annotations

import pytest

from src.config.settings import Settings
from src.integrations.llm.client import LLMClient, LLMProviderError

MESSAGES = [{"role": "user", "content": "hello"}]


def _client(**overrides: object) -> LLMClient:
    settings = Settings(
        APP_ENV="production",
        # Production refuses the public default, so give it a throwaway value.
        SECRET_KEY="unit-test-only-not-a-real-key",
        REASONING_LLM_API_KEY="",
        FAST_LLM_API_KEY="",
        **overrides,
    )
    return LLMClient(settings=settings)


@pytest.mark.asyncio
async def test_complete_raises_when_the_reasoning_key_is_missing() -> None:
    with pytest.raises(LLMProviderError) as caught:
        await _client().complete(MESSAGES, tier="reasoning")
    assert caught.value.code == "LLM_KEY_MISSING"
    assert "REASONING_LLM_API_KEY" in str(caught.value)


@pytest.mark.asyncio
async def test_complete_raises_when_the_fast_key_is_missing() -> None:
    with pytest.raises(LLMProviderError) as caught:
        await _client().complete(MESSAGES, tier="fast")
    assert "FAST_LLM_API_KEY" in str(caught.value)


@pytest.mark.asyncio
async def test_stream_raises_when_the_key_is_missing() -> None:
    client = _client()
    with pytest.raises(LLMProviderError):
        async for _chunk in client.stream_complete(MESSAGES):
            pass


@pytest.mark.asyncio
async def test_the_message_says_where_to_put_the_key() -> None:
    with pytest.raises(LLMProviderError) as caught:
        await _client().complete(MESSAGES)
    text = str(caught.value)
    assert "vigil-llm" in text
    assert "REASONING_LLM_BASE_URL" in text
    assert "REASONING_LLM_LLM_MODEL" not in text


@pytest.mark.asyncio
async def test_the_test_environment_still_uses_the_stub() -> None:
    # The suite itself depends on the deterministic stub.
    settings = Settings(APP_ENV="test", REASONING_LLM_API_KEY="")
    response = await LLMClient(settings=settings).complete(MESSAGES)
    assert (response.content or "").startswith("Acknowledged:")
