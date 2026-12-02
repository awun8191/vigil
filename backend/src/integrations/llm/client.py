"""Tiered LLM client implementation supporting Fast LLM (Tier 2), Reasoning LLM (Tier 3), and Embeddings."""
from __future__ import annotations

import base64
import json
from typing import Any, AsyncIterator
from urllib.parse import urlsplit
import httpx

from src.config.settings import Settings
from src.integrations.llm.providers import ResolvedLLMTarget
from src.integrations.repositories import (
    LLMClientProtocol,
    LLMResponseDTO,
    LLMStreamChunkDTO,
    LLMToolCallDTO,
)


class LLMProviderError(RuntimeError):
    """Structured upstream LLM error with retryability and machine-readable code."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        retryable: bool = False,
        code: str = "LLM_PROVIDER_ERROR",
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable
        self.code = code


def _provider_host(base_url: str) -> str:
    return urlsplit(base_url).netloc or base_url


def _extract_error_detail(res: httpx.Response) -> str | None:
    """Pull a concise provider error message from JSON or text bodies without leaking huge payloads."""
    try:
        raw = res.text.strip()
    except Exception:
        return None
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            err = parsed.get("error")
            if isinstance(err, dict) and isinstance(err.get("message"), str):
                return err["message"].strip()[:240]
            if isinstance(err, str) and err.strip():
                return err.strip()[:240]
            for key in ("message", "detail"):
                val = parsed.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()[:240]
    except Exception:
        pass
    return raw.splitlines()[0].strip()[:240]


def _translate_http_status_error(res: httpx.Response, base_url: str) -> LLMProviderError:
    """Map an upstream LLM HTTP error into a clear, retry-aware LLMProviderError."""
    status = res.status_code
    host = _provider_host(base_url)
    detail = _extract_error_detail(res)
    suffix = f" ({detail})" if detail else ""

    if status == 402:
        return LLMProviderError(
            f"Model provider billing or credit limit reached (HTTP 402) for {host}.{suffix}",
            status_code=status,
            retryable=False,
            code="LLM_PAYMENT_REQUIRED",
        )
    if status in (401, 403):
        return LLMProviderError(
            f"Model provider rejected credentials (HTTP {status}) for {host}.{suffix}",
            status_code=status,
            retryable=False,
            code="LLM_AUTH_ERROR",
        )
    if status == 404:
        return LLMProviderError(
            f"Configured model or endpoint was not found at {host} (HTTP 404).{suffix}",
            status_code=status,
            retryable=False,
            code="LLM_MODEL_NOT_FOUND",
        )
    if status in (400, 422):
        return LLMProviderError(
            f"Model provider rejected the request (HTTP {status}).{suffix}",
            status_code=status,
            retryable=False,
            code="LLM_BAD_REQUEST",
        )
    if status == 429:
        return LLMProviderError(
            f"Model provider rate limit exceeded (HTTP 429) for {host}. Please retry shortly.",
            status_code=status,
            retryable=True,
            code="LLM_RATE_LIMITED",
        )
    if status >= 500:
        return LLMProviderError(
            f"Model provider {host} is temporarily unavailable (HTTP {status}).",
            status_code=status,
            retryable=True,
            code="LLM_UPSTREAM_UNAVAILABLE",
        )
    return LLMProviderError(
        f"Model provider {host} returned HTTP {status}.{suffix}",
        status_code=status,
        retryable=False,
        code="LLM_PROVIDER_ERROR",
    )


def _translate_request_error(exc: httpx.RequestError, base_url: str) -> LLMProviderError:
    """Map transport/timeout failures into retryable LLMProviderError instances."""
    host = _provider_host(base_url)
    if isinstance(exc, httpx.TimeoutException):
        return LLMProviderError(
            f"Model provider {host} timed out while responding.",
            retryable=True,
            code="LLM_TIMEOUT",
        )
    return LLMProviderError(
        f"Could not reach model provider {host}: {exc}",
        retryable=True,
        code="LLM_NETWORK_ERROR",
    )


class LLMClient:
    """Client for tiered LLM APIs implementing LLMClientProtocol."""

    def __init__(
        self,
        settings: Settings,
        client: httpx.AsyncClient | None = None,
        *,
        reasoning_override: ResolvedLLMTarget | None = None,
    ) -> None:
        self.settings = settings
        self._client = client
        self._reasoning_override = reasoning_override

    def with_reasoning_override(self, target: ResolvedLLMTarget) -> LLMClient:
        """Return a scoped client using ``target`` for reasoning calls without mutating shared state."""
        return LLMClient(
            settings=self.settings,
            client=self._client,
            reasoning_override=target,
        )

    def _resolve_tier_target(self, tier: str) -> tuple[str, str, str, str, str]:
        """Return ``(api_key, base_url, model, effort, provider)`` for ``tier``."""
        if tier == "fast":
            return (
                self.settings.FAST_LLM_API_KEY,
                self.settings.FAST_LLM_BASE_URL.rstrip("/"),
                self.settings.FAST_LLM_MODEL,
                self.settings.FAST_LLM_EFFORT.strip(),
                "fast",
            )
        if self._reasoning_override is not None:
            return (
                self._reasoning_override.api_key,
                self._reasoning_override.base_url.rstrip("/"),
                self._reasoning_override.model,
                self._reasoning_override.effort.strip(),
                self._reasoning_override.provider,
            )
        return (
            self.settings.REASONING_LLM_API_KEY,
            self.settings.REASONING_LLM_BASE_URL.rstrip("/"),
            self.settings.REASONING_LLM_MODEL,
            self.settings.REASONING_LLM_EFFORT.strip(),
            "default",
        )

    @staticmethod
    def _build_headers(api_key: str, base_url: str) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "vigil-agent/1.0",
        }
        if "openrouter.ai" in base_url.lower():
            headers["X-Title"] = "Vigil"
        return headers

    def _apply_model_params(
        self,
        payload: dict[str, Any],
        model: str,
        tier: str,
        max_tokens: int | None,
        *,
        configured_effort: str = "",
        provider: str = "default",
    ) -> None:
        """Apply model-specific token floor and reasoning_effort overrides."""
        if max_tokens:
            # Reasoning models (e.g., muse-spark) count reasoning tokens toward max_tokens.
            # Ensure a floor so reasoning tokens do not truncate the final response to null.
            effective_max_tokens = max(max_tokens, 1024) if "muse-spark" in model else max_tokens
            payload["max_tokens"] = effective_max_tokens

        effort = configured_effort.strip()
        if effort:
            payload["reasoning_effort"] = effort
        elif "muse-spark" in model.lower():
            # muse-spark defaults to heavy silent thinking (5-20s+ with no streamed tokens).
            # Default to low/minimal so responses and tool calls start streaming within ~1-3s.
            payload["reasoning_effort"] = "minimal" if tier == "fast" else "low"

    async def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.7,
        tier: str = "reasoning",
        max_tokens: int | None = None,
    ) -> LLMResponseDTO:
        """Execute non-streaming completion."""
        api_key, base_url, model, effort, provider = self._resolve_tier_target(tier)
        if self.settings.APP_ENV == "test":
            return self._fallback_complete(messages, tools, tier)
        self._require_key(tier, api_key)

        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
        }
        if tools:
            payload["tools"] = tools
        self._apply_model_params(
            payload,
            model,
            tier,
            max_tokens,
            configured_effort=effort,
            provider=provider,
        )

        client = self._client or httpx.AsyncClient(timeout=60.0)
        should_close = self._client is None
        try:
            res = await client.post(
                f"{base_url}/chat/completions",
                headers=self._build_headers(api_key, base_url),
                json=payload,
            )
            try:
                res.raise_for_status()
            except httpx.HTTPStatusError as exc:
                raise _translate_http_status_error(exc.response, base_url) from exc
            data = res.json()
            choice = data["choices"][0]["message"]
            tool_calls = []
            for tc in choice.get("tool_calls") or []:
                args = {}
                if "function" in tc and "arguments" in tc["function"]:
                    raw_args = tc["function"]["arguments"]
                    if isinstance(raw_args, dict):
                        args = raw_args
                    elif isinstance(raw_args, str):
                        try:
                            args = json.loads(raw_args)
                        except Exception:
                            pass
                tool_calls.append(
                    LLMToolCallDTO(
                        id=tc.get("id", "call_default"),
                        name=tc.get("function", {}).get("name", ""),
                        arguments=args,
                    )
                )

            usage = data.get("usage", {})
            return LLMResponseDTO(
                content=choice.get("content"),
                tool_calls=tool_calls,
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
                model=data.get("model", model),
            )
        except httpx.RequestError as exc:
            raise _translate_request_error(exc, base_url) from exc
        finally:
            if should_close:
                await client.aclose()

    async def stream_complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.7,
        tier: str = "reasoning",
        max_tokens: int | None = None,
    ) -> AsyncIterator[LLMStreamChunkDTO]:
        """Stream assistant response tokens incrementally.

        Calls the provider with ``stream=true`` and yields one chunk per
        ``delta.content`` fragment. Tool call fragments accumulate internally and
        are emitted once, complete, on the final chunk. Usage rides the last
        chunk when the provider sends ``stream_options.include_usage``.
        """
        api_key, base_url, model, effort, provider = self._resolve_tier_target(tier)
        if self.settings.APP_ENV == "test":
            resp = self._fallback_complete(messages, tools, tier)
            text = resp.content or ""
            for word in text.split(" "):
                yield LLMStreamChunkDTO(delta_content=f"{word} ", tool_call_chunks=None, done=False, finish_reason=None, usage=None)
            yield LLMStreamChunkDTO(delta_content="", tool_call_chunks=None, done=True, finish_reason="stop", usage=None)
            return
        self._require_key(tier, api_key)

        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if tools:
            payload["tools"] = tools
        self._apply_model_params(
            payload,
            model,
            tier,
            max_tokens,
            configured_effort=effort,
            provider=provider,
        )

        client = self._client or httpx.AsyncClient(timeout=120.0)
        own_client = self._client is None
        call_fragments: dict[int, dict[str, Any]] = {}
        usage: dict[str, Any] = {}
        finish_reason = None
        try:
            async with client.stream(
                "POST",
                f"{base_url}/chat/completions",
                headers=self._build_headers(api_key, base_url),
                json=payload,
            ) as res:
                try:
                    res.raise_for_status()
                except httpx.HTTPStatusError as exc:
                    await res.aread()
                    raise _translate_http_status_error(exc.response, base_url) from exc
                async for line in res.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[len("data:"):].strip()
                    if not data or data == "[DONE]":
                        continue
                    event = json.loads(data)
                    if event.get("usage"):
                        usage = event["usage"]
                    choice = (event.get("choices") or [{}])[0]
                    if choice.get("finish_reason"):
                        finish_reason = choice["finish_reason"]
                    delta = choice.get("delta") or {}
                    reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                    if isinstance(reasoning, str) and reasoning:
                        yield LLMStreamChunkDTO(
                            delta_content=None,
                            delta_reasoning=reasoning,
                            tool_call_chunks=None,
                            done=False,
                            finish_reason=None,
                            usage=None,
                        )
                    text = delta.get("content")
                    if isinstance(text, str) and text:
                        yield LLMStreamChunkDTO(delta_content=text, tool_call_chunks=None, done=False, finish_reason=None, usage=None)
                    for fragment in delta.get("tool_calls") or []:
                        index = int(fragment.get("index", 0))
                        slot = call_fragments.setdefault(
                            index, {"id": "", "name": "", "arguments": ""}
                        )
                        if fragment.get("id"):
                            slot["id"] = fragment["id"]
                        fn = fragment.get("function") or {}
                        if fn.get("name"):
                            slot["name"] = fn["name"]
                        if "arguments" in fn:
                            slot["arguments"] += str(fn["arguments"])
            for try_tool_call in sorted(call_fragments):
                slot = call_fragments[try_tool_call]
                raw_args = slot["arguments"]
                args: dict[str, Any]
                if isinstance(raw_args, dict):
                    args = raw_args
                else:
                    try:
                        args = json.loads(raw_args)
                    except Exception:
                        args = {}
                parsed = LLMToolCallDTO(
                    id=slot["id"] or f"call_{try_tool_call}",
                    name=slot["name"],
                    arguments=args,
                )
                yield LLMStreamChunkDTO(delta_content="", done=False, finish_reason=finish_reason, tool_call_chunks=[parsed.model_dump(mode='json')])
            yield LLMStreamChunkDTO(
                delta_content="",
                done=True,
                finish_reason=finish_reason,
                tool_call_chunks=None,
                usage=usage,
            )
        except httpx.RequestError as exc:
            raise _translate_request_error(exc, base_url) from exc
        finally:
            if own_client:
                await client.aclose()

    async def describe_image(
        self,
        image_bytes: bytes,
        media_type: str,
        question: str | None = None,
        max_tokens: int = 1024,
    ) -> str:
        """Answer a question about one image through a vision capable model.

        Args:
            image_bytes: Raw image bytes.
            media_type: The image MIME type, such as ``image/png``.
            question: What to extract or answer. Defaults to a full description.
            max_tokens: Generation cap for the answer.

        Returns:
            The assistant text. An empty provider answer returns an empty string.

        Raises:
            RuntimeError: The vision tier has no key, or the provider call fails.
        """
        if self.settings.VISION_LLM_API_KEY:
            api_key = self.settings.VISION_LLM_API_KEY
            base_url = (
                self.settings.VISION_LLM_BASE_URL or self.settings.FAST_LLM_BASE_URL
            ).rstrip("/")
            model = self.settings.VISION_LLM_MODEL or self.settings.FAST_LLM_MODEL
        elif self.settings.FAST_LLM_API_KEY:
            api_key = self.settings.FAST_LLM_API_KEY
            base_url = (
                self.settings.VISION_LLM_BASE_URL or self.settings.FAST_LLM_BASE_URL
            ).rstrip("/")
            model = self.settings.VISION_LLM_MODEL or self.settings.FAST_LLM_MODEL
        elif self._reasoning_override is not None and self._reasoning_override.api_key:
            api_key = self._reasoning_override.api_key
            base_url = self._reasoning_override.base_url.rstrip("/")
            model = self.settings.VISION_LLM_MODEL or self._reasoning_override.model
        else:
            api_key = self.settings.REASONING_LLM_API_KEY
            base_url = (
                self.settings.VISION_LLM_BASE_URL or self.settings.FAST_LLM_BASE_URL
            ).rstrip("/")
            model = self.settings.VISION_LLM_MODEL or self.settings.FAST_LLM_MODEL
        if not api_key or self.settings.APP_ENV == "test":
            raise RuntimeError(
                "the vision model is not configured; set VISION_LLM_API_KEY, "
                "FAST_LLM_API_KEY, or a provider API key to view images"
            )

        prompt = question or (
            "Describe this image in detail. Cover the visible content, any text, "
            "the layout, and anything a user would need to act on it."
        )
        data_url = (
            f"data:{media_type};base64,{base64.b64encode(image_bytes).decode('ascii')}"
        )
        payload: dict[str, Any] = {
            "model": model,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ],
                }
            ],
            "temperature": 0.2,
            "max_tokens": max_tokens,
        }

        client = self._client or httpx.AsyncClient(timeout=120.0)
        should_close = self._client is None
        try:
            res = await client.post(
                f"{base_url}/chat/completions",
                headers=self._build_headers(api_key, base_url),
                json=payload,
            )
            try:
                res.raise_for_status()
            except httpx.HTTPStatusError as exc:
                translated = _translate_http_status_error(exc.response, base_url)
                raise LLMProviderError(
                    f"the vision request failed: {translated}",
                    status_code=translated.status_code,
                    retryable=translated.retryable,
                    code=translated.code,
                ) from exc
            choice = res.json()["choices"][0]["message"]
            content = choice.get("content")
            return content if isinstance(content, str) else ""
        except LLMProviderError:
            raise
        except httpx.RequestError as exc:
            translated = _translate_request_error(exc, base_url)
            raise LLMProviderError(
                f"the vision request failed: {translated}",
                status_code=translated.status_code,
                retryable=translated.retryable,
                code=translated.code,
            ) from exc
        except (KeyError, IndexError, ValueError) as exc:
            raise RuntimeError(f"the vision request failed: {exc}") from exc
        finally:
            if should_close:
                await client.aclose()

    async def embed_texts(
        self,
        texts: list[str],
        model: str | None = None,
    ) -> list[list[float]]:
        """Generate deterministic 384-dimensional vectors for offline tests.

        The production embedding path is the local ONNX model in
        src.integrations.embedding. This stub exists for tests only.
        """
        # Offline / test deterministic embedding: unit vector with hash seed
        embeddings: list[list[float]] = []
        for t in texts:
            # Return deterministic 384 float array to match memory_chunks.embedding
            val = float(abs(hash(t)) % 1000) / 1000.0
            vec = [0.0] * self.settings.EMBEDDING_DIMENSIONS
            vec[0] = val
            vec[1] = 1.0 - val
            embeddings.append(vec)
        return embeddings

    async def is_healthy(self) -> bool:
        return True

    def _require_key(self, tier: str, api_key: str) -> None:
        """Stop with a clear message when a tier has no API key.

        Answering "Acknowledged: ..." when the key is absent hides a broken
        install: the app looks alive and says nothing useful. Fail instead, and
        name the setting, the tier, and where to put the key.
        """
        if api_key:
            return
        prefix = "FAST_LLM" if tier == "fast" else "REASONING_LLM"
        model = (
            self.settings.FAST_LLM_MODEL
            if tier == "fast"
            else self.settings.REASONING_LLM_MODEL
        )
        raise LLMProviderError(
            f"The model provider key is not configured: {prefix}_API_KEY is "
            f"empty, so the '{tier}' tier cannot call {model or 'a model'}. "
            f"Set {prefix}_API_KEY (and {prefix}_BASE_URL, {prefix}_MODEL) "
            f"in the environment or in the Modal secret named vigil-llm.",
            code="LLM_KEY_MISSING",
        )

    def _fallback_complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tier: str = "reasoning",
    ) -> LLMResponseDTO:
        """Deterministic completion for offline tests and metadata extraction."""
        last_msg = messages[-1]["content"] if messages else ""
        content = f"Acknowledged: {last_msg[:60]}"
        return LLMResponseDTO(
            content=content,
            tool_calls=[],
            prompt_tokens=10,
            completion_tokens=15,
            model="vigil-local-engine",
        )
