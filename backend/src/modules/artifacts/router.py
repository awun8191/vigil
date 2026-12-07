"""Artifacts router factory providing file metadata, registration, and downloads."""
from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import PlainTextResponse, StreamingResponse

from src.config.exceptions import NotFoundError
from src.config.settings import Settings
from src.dependencies import get_artifacts_service, get_current_device
from src.modules.artifacts.data import (
    ArtifactCreateRequest,
    ArtifactResponse,
    ArtifactSignRequest,
    ArtifactSignResponse,
)
from src.modules.artifacts.repository import ArtifactCreateDTO, ArtifactsRepository
from src.modules.artifacts.signing import (
    InvalidArtifactToken,
    issue_artifact_token,
    verify_artifact_token,
)
from src.modules.auth.repository import DeviceDTO


def build_artifacts_router(settings: Settings) -> APIRouter:
    """
    Build and configure artifacts APIRouter instance.
    Endpoints:
      - GET /api/v1/artifacts/{id}
      - GET /api/v1/artifacts/{id}/download
      - GET /api/v1/artifacts/run/{run_id}
      - POST /api/v1/artifacts
    """
    router = APIRouter(prefix="/artifacts", tags=["Artifacts"])

    @router.post(
        "",
        response_model=ArtifactResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Register Artifact",
    )
    async def register_artifact(
        payload: ArtifactCreateRequest,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> ArtifactResponse:
        dto = ArtifactCreateDTO(
            run_id=payload.run_id,
            kind=payload.kind,
            path=payload.path,
            size_bytes=payload.size_bytes,
            preview=payload.preview,
        )
        saved = await service.save_artifact(dto)
        return ArtifactResponse.model_validate(saved)

    @router.get(
        "/{artifact_id}",
        response_model=ArtifactResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Artifact Metadata",
    )
    async def get_artifact(
        artifact_id: UUID,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> ArtifactResponse:
        artifact = await service.get_owned_artifact(artifact_id, device.user_id)  # type: ignore[attr-defined]
        if not artifact:
            raise NotFoundError(f"Artifact {artifact_id} not found")
        return ArtifactResponse.model_validate(artifact)

    @router.get(
        "/{artifact_id}/download",
        summary="Download Binary Artifact File",
    )
    async def download_artifact(
        artifact_id: UUID,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> StreamingResponse:
        if await service.get_owned_artifact(artifact_id, device.user_id) is None:  # type: ignore[attr-defined]
            raise NotFoundError(f"Artifact {artifact_id} not found")
        stream, filename, media_type, _size = await service.get_artifact_stream(artifact_id)  # type: ignore[attr-defined]
        headers = {
            "Content-Disposition": f'attachment; filename="{filename}"',
        }
        return StreamingResponse(stream, media_type=media_type, headers=headers)

    @router.get(
        "/{artifact_id}/stream",
        summary="Stream Artifact File Inline",
    )
    async def stream_artifact(
        artifact_id: UUID,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> StreamingResponse:
        if await service.get_owned_artifact(artifact_id, device.user_id) is None:  # type: ignore[attr-defined]
            raise NotFoundError(f"Artifact {artifact_id} not found")
        stream, filename, media_type, _size = await service.get_artifact_stream(artifact_id)  # type: ignore[attr-defined]
        headers = {
            "Content-Disposition": f'inline; filename="{filename}"',
        }
        return StreamingResponse(stream, media_type=media_type, headers=headers)

    @router.get(
        "/{artifact_id}/text",
        response_class=PlainTextResponse,
        summary="Read Artifact As Text",
    )
    async def read_artifact_text(
        artifact_id: UUID,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> PlainTextResponse:
        if await service.get_owned_artifact(artifact_id, device.user_id) is None:  # type: ignore[attr-defined]
            raise NotFoundError(f"Artifact {artifact_id} not found")
        text = await service.get_artifact_text(artifact_id)  # type: ignore[attr-defined]
        return PlainTextResponse(text)

    @router.get(
        "/run/{run_id}",
        response_model=list[ArtifactResponse],
        status_code=status.HTTP_200_OK,
        summary="List Run Artifacts",
    )
    async def list_run_artifacts(
        run_id: UUID,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> list[ArtifactResponse]:
        artifacts = await service.list_owned_artifacts_by_run(run_id, device.user_id)  # type: ignore[attr-defined]
        return [ArtifactResponse.model_validate(a) for a in artifacts]

    @router.post(
        "/{artifact_id}/sign",
        response_model=ArtifactSignResponse,
        status_code=status.HTTP_200_OK,
        summary="Sign Artifact Content URL",
    )
    async def sign_artifact(
        artifact_id: UUID,
        payload: ArtifactSignRequest,
        service: ArtifactsRepository = Depends(get_artifacts_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> ArtifactSignResponse:
        artifact = await service.get_owned_artifact(artifact_id, device.user_id)  # type: ignore[attr-defined]
        if artifact is None:
            raise NotFoundError(f"Artifact {artifact_id} not found")
        token, expires_at = issue_artifact_token(
            settings.SECRET_KEY,
            artifact_id,
            device.user_id,
            payload.disposition,
            settings.ARTIFACT_URL_TTL_SECONDS,
        )
        url = (
            f"/api/v1/artifacts/{artifact_id}/content"
            f"?token={token}&disposition={payload.disposition}"
        )
        return ArtifactSignResponse(url=url, expires_at=expires_at)

    @router.get(
        "/{artifact_id}/content",
        summary="Read Artifact Content From A Signed URL",
    )
    async def artifact_content(
        artifact_id: UUID,
        token: str = Query(..., description="Signed token from the sign endpoint."),
        disposition: Literal["inline", "attachment"] = Query(default="inline"),
        service: ArtifactsRepository = Depends(get_artifacts_service),
    ) -> StreamingResponse:
        try:
            verify_artifact_token(settings.SECRET_KEY, token, artifact_id, disposition)
        except InvalidArtifactToken as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or expired artifact link",
            ) from exc
        stream, filename, media_type, _size = await service.get_artifact_stream(artifact_id)  # type: ignore[attr-defined]
        headers = {
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        }
        return StreamingResponse(stream, media_type=media_type, headers=headers)

    return router
