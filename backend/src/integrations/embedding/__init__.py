"""Embedding integrations: pinned local encoder plus Workers AI provider."""
from src.integrations.embedding.contract import (
    EmbeddingArtifactError,
    EmbeddingError,
    EmbeddingModel,
)
from src.integrations.embedding.local import LocalEmbeddingModel, get_local_embedder
from src.integrations.embedding.workers_ai import (
    WorkersAIEmbeddingModel,
    get_embedder,
    get_workers_ai_embedder,
)

__all__ = [
    "EmbeddingArtifactError",
    "EmbeddingError",
    "EmbeddingModel",
    "LocalEmbeddingModel",
    "WorkersAIEmbeddingModel",
    "get_embedder",
    "get_local_embedder",
    "get_workers_ai_embedder",
]
