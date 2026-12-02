"""Artifact storage on Cloudflare R2.

The API and the worker run in different containers, so a file written to the
worker's disk is invisible to the API that serves the download. Files are
written to R2 instead, and the artifact row keeps an ``r2://`` reference.

R2 speaks the S3 protocol, so boto3 is enough. Calls are synchronous, so every
one of them runs in a worker thread to keep the event loop free.
"""
from __future__ import annotations

import asyncio
import io
import logging
from typing import AsyncIterator, Protocol, runtime_checkable

from src.config.settings import Settings

logger = logging.getLogger("vigil.storage")

SCHEME = "r2://"


class StorageNotConfigured(RuntimeError):
    """Raised when an artifact needs storage that has no credentials."""

    def __init__(self) -> None:
        super().__init__(
            "Artifact storage is not configured: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID "
            "and R2_SECRET_ACCESS_KEY are empty. Documents cannot be stored or "
            "served until an R2 API token is set."
        )


@runtime_checkable
class ArtifactStore(Protocol):
    """Minimal object store for run artifacts."""

    @property
    def configured(self) -> bool: ...

    async def put(self, key: str, data: bytes, content_type: str) -> str: ...

    async def stream(self, key: str) -> AsyncIterator[bytes]: ...

    async def delete(self, key: str) -> None: ...


class R2ArtifactStore:
    """Cloudflare R2 store, addressed with an S3 client."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client = None

    @property
    def configured(self) -> bool:
        s = self._settings
        return bool(
            getattr(s, "R2_ACCOUNT_ID", "")
            and getattr(s, "R2_ACCESS_KEY_ID", "")
            and getattr(s, "R2_SECRET_ACCESS_KEY", "")
            and getattr(s, "R2_BUCKET", "")
        )

    @property
    def bucket(self) -> str:
        return getattr(self._settings, "R2_BUCKET", "") or "vigil-artifacts"

    def _endpoint(self) -> str:
        return f"https://{self._settings.R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

    def _make_client(self):
        import boto3
        from botocore.config import Config

        return boto3.client(
            "s3",
            endpoint_url=self._endpoint(),
            aws_access_key_id=self._settings.R2_ACCESS_KEY_ID,
            aws_secret_access_key=self._settings.R2_SECRET_ACCESS_KEY,
            region_name="auto",
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
        )

    def _get_client(self):
        if self._client is None:
            self._client = self._make_client()
        return self._client

    def _put_sync(self, key: str, data: bytes, content_type: str) -> str:
        client = self._get_client()
        client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type or "application/octet-stream",
        )
        return f"{SCHEME}{self.bucket}/{key}"

    async def put(self, key: str, data: bytes, content_type: str) -> str:
        """Upload bytes and return the reference to store on the artifact row."""
        if not self.configured:
            raise StorageNotConfigured()
        ref = await asyncio.to_thread(self._put_sync, key, data, content_type)
        logger.info("stored artifact key=%s size=%d", key, len(data))
        return ref

    async def stream(self, key: str) -> AsyncIterator[bytes]:
        """Yield the object body in chunks.

        The whole body is fetched in a thread, then yielded. Artifacts here are
        documents of a few hundred kilobytes, so buffering is cheaper than
        holding a socket open across an await boundary.
        """
        if not self.configured:
            raise StorageNotConfigured()

        def fetch() -> bytes:
            client = self._get_client()
            obj = client.get_object(Bucket=self.bucket, Key=key)
            body = obj["Body"]
            try:
                return body.read()
            finally:
                body.close()

        payload = await asyncio.to_thread(fetch)
        buffer = io.BytesIO(payload)
        while True:
            chunk = buffer.read(65536)
            if not chunk:
                return
            yield chunk

    async def delete(self, key: str) -> None:
        if not self.configured:
            raise StorageNotConfigured()

        def remove() -> None:
            self._get_client().delete_object(Bucket=self.bucket, Key=key)

        await asyncio.to_thread(remove)


def parse_ref(ref: str) -> tuple[str, str] | None:
    """Split an ``r2://bucket/key`` reference into (bucket, key)."""
    if not ref.startswith(SCHEME):
        return None
    rest = ref[len(SCHEME):]
    if "/" not in rest:
        return None
    bucket, key = rest.split("/", 1)
    return bucket, key
