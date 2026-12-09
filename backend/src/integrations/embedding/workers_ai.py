"""Cloudflare Workers AI embedding provider for bge-small-en-v1.5.

The remote model is the same bge-small-en-v1.5 family as the local int8
encoder, so vectors stay in the same 384 wide space that ``Vector(384)``
stores. Every returned vector is checked against the configured dimension
and rejected when it does not match.

The local encoder in :mod:`src.integrations.embedding.local` stays the
default and the offline fallback. Set ``EMBEDDING_PROVIDER=workers_ai``
to route encodes to Workers AI instead.
"""
from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from typing import Callable, Sequence

from src.config.settings import Settings
from src.integrations.embedding.contract import EmbeddingError, EmbeddingModel

logger = logging.getLogger("virgil.embedding")

#: Approximate characters per token for the bge tokenizer on English text.
#: The remote model truncates server side, so this guard only keeps a
#: request small before it leaves the worker.
_CHARS_PER_TOKEN = 4


def _post_json(url: str, token: str, payload: dict[str, object], timeout: float) -> object:
    """POST a JSON payload and return the decoded response body."""
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, TimeoutError, ValueError) as exc:
        raise EmbeddingError(f"Workers AI embedding request failed: {exc}") from exc


class WorkersAIEmbeddingModel:
    """bge-small-en-v1.5 encoder served by Cloudflare Workers AI."""

    def __init__(
        self,
        settings: Settings,
        *,
        post_json: Callable[[str, str, dict[str, object], float], object] | None = None,
    ) -> None:
        self.settings = settings
        self.model_id = settings.EMBEDDING_WORKERS_AI_MODEL
        self.dimensions = settings.EMBEDDING_DIMENSIONS
        self.max_tokens = settings.EMBEDDING_MAX_TOKENS
        self.document_prefix = settings.EMBEDDING_DOCUMENT_PREFIX
        self.query_prefix = settings.EMBEDDING_QUERY_PREFIX
        self._post_json = post_json or _post_json

    # ------------------------------------------------------------------ setup

    @property
    def endpoint(self) -> str:
        """Workers AI run URL for the configured account and model."""
        account = (
            self.settings.EMBEDDING_WORKERS_AI_ACCOUNT_ID
            or self.settings.CLOUDFLARE_ACCOUNT_ID
            or ""
        ).strip()
        return f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{self.model_id}"

    @property
    def api_token(self) -> str:
        """Cloudflare API token, or empty when not configured."""
        return (
            self.settings.EMBEDDING_API_KEY
            or self.settings.CLOUDFLARE_API_TOKEN
            or ""
        ).strip()

    def _require_config(self) -> tuple[str, str]:
        account = (
            self.settings.EMBEDDING_WORKERS_AI_ACCOUNT_ID
            or self.settings.CLOUDFLARE_ACCOUNT_ID
            or ""
        ).strip()
        token = self.api_token
        if not account or not token:
            raise EmbeddingError(
                "Workers AI embedding needs CLOUDFLARE_ACCOUNT_ID / EMBEDDING_WORKERS_AI_ACCOUNT_ID "
                "and CLOUDFLARE_API_TOKEN / EMBEDDING_API_KEY"
            )
        return account, token

    # ------------------------------------------------------------------ tokens

    def count_tokens(self, text: str) -> int:
        """Estimate the token count. The remote model truncates server side."""
        return max(1, (len(text) + _CHARS_PER_TOKEN - 1) // _CHARS_PER_TOKEN)

    def truncate(self, text: str, max_tokens: int | None = None) -> str:
        """Cut a text to a character budget that approximates the token cap."""
        limit = self.max_tokens if max_tokens is None else max_tokens
        budget = max(1, limit * _CHARS_PER_TOKEN)
        if len(text) <= budget:
            return text
        return text[:budget]

    # ------------------------------------------------------------------ encode

    def _encode_batch(self, texts: Sequence[str]) -> list[list[float]]:
        self._require_config()
        if not texts:
            return []
        prepared = [self.truncate(text, self.max_tokens) for text in texts]
        raw = self._post_json(
            self.endpoint,
            self.api_token,
            {"text": list(prepared)},
            float(self.settings.EMBEDDING_WORKERS_AI_TIMEOUT_SECONDS),
        )
        vectors = _extract_vectors(raw)
        if len(vectors) != len(prepared):
            raise EmbeddingError(
                f"Workers AI returned {len(vectors)} vectors for {len(prepared)} texts"
            )
        checked: list[list[float]] = []
        for vector in vectors:
            values = [float(value) for value in vector]
            if len(values) != self.dimensions:
                raise EmbeddingError(
                    f"Workers AI vector has {len(values)} dimensions, "
                    f"expected {self.dimensions}"
                )
            checked.append(values)
        logger.info(
            "Workers AI embedding finished: model=%s rows=%d dimensions=%d",
            self.model_id,
            len(checked),
            self.dimensions,
        )
        return checked

    def prepare_document(self, text: str) -> str:
        """Apply the document prefix. It is empty for this model."""
        return f"{self.document_prefix}{text}"

    def prepare_query(self, text: str) -> str:
        """Apply the query instruction prefix, which is required for retrieval."""
        return f"{self.query_prefix}{text}"

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        """Encode stored text with no prefix."""
        return self._encode_batch([self.prepare_document(text) for text in texts])

    def embed_query(self, text: str) -> list[float]:
        """Encode a retrieval query with the instruction prefix."""
        return self._encode_batch([self.prepare_query(text)])[0]

    def unload(self) -> None:
        """Release nothing. The remote model holds no local session."""


def _extract_vectors(raw: object) -> list[Sequence[float]]:
    """Pull the vector list out of a Workers AI embedding response."""
    if isinstance(raw, dict):
        result = raw.get("result", raw)
    else:
        result = raw
    if isinstance(result, dict):
        data = result.get("data", result.get("result", result.get("embeddings")))
    elif isinstance(result, list):
        data = result
    else:
        data = None
    if not isinstance(data, list) or not data:
        raise EmbeddingError("Workers AI embedding response held no vectors")
    if isinstance(data[0], (int, float)):
        return [data]
    return [list(vector) for vector in data]


def get_workers_ai_embedder(settings: Settings) -> WorkersAIEmbeddingModel:
    """Return a Workers AI embedder for the configured account and model."""
    return WorkersAIEmbeddingModel(settings)


def get_embedder(settings: Settings) -> EmbeddingModel:
    """Return the configured embedder. Local stays the offline fallback."""
    if settings.EMBEDDING_PROVIDER == "workers_ai":
        return WorkersAIEmbeddingModel(settings)

    from src.integrations.embedding.local import get_local_embedder

    return get_local_embedder(settings)
