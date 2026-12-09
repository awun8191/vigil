"""Unit tests for the Cloudflare Workers AI embedding provider.

All tests use a fake HTTP transport. A live check runs only when a
Cloudflare key is present in the environment.
"""
from __future__ import annotations

import math
import os

import pytest

from src.config.settings import Settings
from src.integrations.embedding import (
    EmbeddingError,
    EmbeddingModel,
    LocalEmbeddingModel,
    WorkersAIEmbeddingModel,
    get_embedder,
)
from src.modules.memory.chunker import Chunker, TokenLimiter

QUERY_PREFIX = "Represent this sentence for searching relevant passages: "


def _settings(**overrides: object) -> Settings:
    """Build isolated settings. The .env file must not leak into a test."""
    return Settings(_env_file=None, **overrides)


def _vector(dimensions: int = 384, fill: float = 0.0) -> list[float]:
    row = [fill] * dimensions
    row[0] = 1.0
    return row


class _FakeTransport:
    """Fake Workers AI transport that records the request and replays rows."""

    def __init__(self, rows: list[list[float]] | None = None) -> None:
        self.rows = rows
        self.calls: list[dict[str, object]] = []

    def __call__(
        self, url: str, token: str, payload: dict[str, object], timeout: float
    ) -> object:
        self.calls.append(
            {"url": url, "token": token, "payload": payload, "timeout": timeout}
        )
        texts = payload["text"]
        assert isinstance(texts, list)
        if self.rows is not None:
            return {"result": {"data": self.rows}}
        return {"result": {"data": [_vector() for _ in texts]}}


def _configured(transport: _FakeTransport) -> WorkersAIEmbeddingModel:
    settings = _settings(
        EMBEDDING_PROVIDER="workers_ai",
        EMBEDDING_WORKERS_AI_ACCOUNT_ID="test-account",
        EMBEDDING_API_KEY="test-token",
    )
    return WorkersAIEmbeddingModel(settings, post_json=transport)


# ------------------------------------------------------------------ contract


def test_model_satisfies_the_contract() -> None:
    """The Workers AI model is a valid encoder and a valid chunk limiter."""
    model = _configured(_FakeTransport())
    assert isinstance(model, EmbeddingModel)
    assert isinstance(model, TokenLimiter)
    assert Chunker(model).max_tokens == 512
    assert model.dimensions == 384


def test_default_provider_stays_local() -> None:
    """No setting change keeps the offline encoder, including the factory."""
    assert _settings().EMBEDDING_PROVIDER == "local"
    assert isinstance(get_embedder(_settings()), LocalEmbeddingModel)


def test_factory_routes_by_provider() -> None:
    """workers_ai selects the remote model, local keeps the offline encoder."""
    transport_settings = _settings(
        EMBEDDING_PROVIDER="workers_ai",
        EMBEDDING_WORKERS_AI_ACCOUNT_ID="test-account",
        EMBEDDING_API_KEY="test-token",
    )
    assert isinstance(get_embedder(transport_settings), WorkersAIEmbeddingModel)
    assert isinstance(get_embedder(_settings()), LocalEmbeddingModel)


# ------------------------------------------------------------------- requests


def test_prefix_contract() -> None:
    """The query prefix reaches the request, the document prefix stays empty."""
    transport = _FakeTransport()
    model = _configured(transport)

    question = "what did I say about the budget?"
    document = "the user discussed the Q3 budget"
    model.embed_query(question)
    model.embed_documents([document])

    assert transport.calls[0]["payload"] == {"text": [QUERY_PREFIX + question]}
    assert transport.calls[1]["payload"] == {"text": [document]}


def test_request_targets_the_account_endpoint() -> None:
    """The URL holds the account and model, and the token travels as bearer."""
    transport = _FakeTransport()
    model = _configured(transport)
    model.embed_query("hello")

    call = transport.calls[0]
    assert call["url"] == (
        "https://api.cloudflare.com/client/v4/accounts/"
        "test-account/ai/run/@cf/baai/bge-small-en-v1.5"
    )
    assert call["token"] == "test-token"


def test_batch_returns_one_vector_per_text() -> None:
    """One request carries the batch and returns rows in input order."""
    rows = [_vector(fill=float(index)) for index in range(3)]
    rows[1][0], rows[1][1] = 0.0, 1.0
    transport = _FakeTransport(rows=rows)
    model = _configured(transport)

    vectors = model.embed_documents(["one", "two", "three"])

    assert len(transport.calls) == 1
    assert transport.calls[0]["payload"] == {"text": ["one", "two", "three"]}
    assert len(vectors) == 3
    assert vectors[1][1] == 1.0


def test_missing_config_raises_before_http() -> None:
    """No account or key raises without sending a request."""
    transport = _FakeTransport()
    model = WorkersAIEmbeddingModel(
        _settings(
            EMBEDDING_WORKERS_AI_ACCOUNT_ID="",
            EMBEDDING_API_KEY="",
            CLOUDFLARE_ACCOUNT_ID="",
            CLOUDFLARE_API_TOKEN="",
        ),
        post_json=transport,
    )

    with pytest.raises(EmbeddingError):
        model.embed_query("hello")

    assert transport.calls == []


def test_dimension_mismatch_raises() -> None:
    """A vector that is not 384 wide is rejected to protect Vector(384)."""
    transport = _FakeTransport(rows=[_vector(dimensions=385)])
    model = _configured(transport)

    with pytest.raises(EmbeddingError, match="dimensions"):
        model.embed_documents(["hello"])


def test_row_count_mismatch_raises() -> None:
    """A short response raises instead of misaligning vectors and texts."""
    transport = _FakeTransport(rows=[_vector()])
    model = _configured(transport)

    with pytest.raises(EmbeddingError, match="1 vectors for 2 texts"):
        model.embed_documents(["one", "two"])


def test_empty_response_raises() -> None:
    """A response with no vectors raises instead of returning silence."""
    transport = _FakeTransport(rows=[])
    model = _configured(transport)

    with pytest.raises(EmbeddingError, match="no vectors"):
        model.embed_query("hello")


def test_cloudflare_standard_env_fallbacks() -> None:
    """CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN work directly without EMBEDDING_* aliases."""
    transport = _FakeTransport()
    settings = _settings(
        EMBEDDING_PROVIDER="workers_ai",
        CLOUDFLARE_ACCOUNT_ID="cf-acct-99",
        CLOUDFLARE_API_TOKEN="cf-secret-token",
    )
    model = WorkersAIEmbeddingModel(settings, post_json=transport)
    vec = model.embed_query("hello cloudflare")
    assert len(vec) == 384
    assert transport.calls[0]["url"] == (
        "https://api.cloudflare.com/client/v4/accounts/"
        "cf-acct-99/ai/run/@cf/baai/bge-small-en-v1.5"
    )
    assert transport.calls[0]["token"] == "cf-secret-token"


def test_unload_is_a_safe_noop() -> None:
    """Unload releases nothing and stays safe to repeat."""
    model = _configured(_FakeTransport())
    model.unload()
    model.unload()


# ----------------------------------------------------------------------- live


def _live_credentials() -> tuple[str, str] | None:
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID") or os.environ.get(
        "EMBEDDING_WORKERS_AI_ACCOUNT_ID", ""
    )
    token = os.environ.get("CLOUDFLARE_API_TOKEN") or os.environ.get(
        "EMBEDDING_API_KEY", ""
    )
    if account.strip() and token.strip():
        return account.strip(), token.strip()
    return None


def test_live_workers_ai_embedding() -> None:
    """Live check: one query encodes to a 384 wide unit vector."""
    credentials = _live_credentials()
    if credentials is None:
        pytest.skip("no Cloudflare key in the environment")
    account, token = credentials

    model = WorkersAIEmbeddingModel(
        _settings(
            EMBEDDING_PROVIDER="workers_ai",
            EMBEDDING_WORKERS_AI_ACCOUNT_ID=account,
            EMBEDDING_API_KEY=token,
        )
    )
    vector = model.embed_query("What did I say about the budget?")

    assert len(vector) == 384
    assert abs(math.dist(vector, [0.0] * 384) - 1.0) < 1e-3
