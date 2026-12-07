"""Pydantic v2 request/response wire schemas for the artifacts module."""
from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class ArtifactCreateRequest(BaseModel):
    """Inbound request to register an artifact produced by a run."""
    run_id: UUID = Field(..., description="Originating run UUID.")
    kind: Literal["document", "diff", "log", "export", "micro_app", "screenshot", "attachment"] = Field(..., description="Artifact category.")
    path: str = Field(..., description="Relative file path within the sandbox or workspace.")
    size_bytes: int = Field(..., ge=0, description="File size in bytes.")
    sha256: str | None = Field(default=None, description="SHA-256 of the file bytes.")
    preview: str | None = Field(default=None, max_length=500, description="First 200-500 characters preview.")


class ArtifactResponse(BaseModel):
    """Outbound representation of an artifact."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(..., description="Artifact UUID.")
    run_id: UUID = Field(..., description="Run UUID.")
    kind: str = Field(..., description="Artifact category.")
    path: str = Field(..., description="File path.")
    size_bytes: int = Field(..., description="File size in bytes.")
    sha256: str | None = Field(default=None, description="SHA-256 of the file bytes.")
    preview: str | None = Field(default=None, description="Text preview.")
    created_at: datetime = Field(..., description="Registration timestamp.")


class ArtifactSignRequest(BaseModel):
    """Inbound request for a short-lived artifact link."""

    disposition: Literal["inline", "attachment"] = Field(
        default="inline", description="How the client should present the file."
    )


class ArtifactSignResponse(BaseModel):
    """A signed, expiring artifact content URL."""

    url: str = Field(..., description="Relative content URL with the signed token.")
    expires_at: int = Field(..., description="Expiry as a Unix timestamp.")
