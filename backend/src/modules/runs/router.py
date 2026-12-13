"""Runs router factory providing agent execution harness endpoints and SSE streams."""
import asyncio
import hashlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse

from src.config.exceptions import NotFoundError
from src.config.settings import Settings
from src.dependencies import (
    _build_artifact_preview,
    get_chat_service,
    get_current_device,
    get_current_user,
    get_projects_service,
    get_runs_service,
)
from src.modules.artifacts.service import resolve_media_type
from src.modules.auth.repository import DeviceDTO, UserDTO
from src.modules.chat.service import ChatService
from src.modules.projects.service import MAX_UPLOAD_FILE_BYTES, ProjectsService
from src.modules.projects.state import (
    resolve_session_workspace_dir,
    sanitize_workspace_filename,
)
from src.modules.runs.data import (
    AgentConfigResponse,
    ContextUsageResponse,
    RunAttachmentItem,
    RunCancelResponse,
    RunCreateRequest,
    RunMessageResponse,
    RunResponse,
    RunSteerRequest,
    RunSteerResponse,
    RunStepResponse,
    RunUploadResponse,
    SubagentDocumentRef,
    SubagentRunResponse,
)
from src.modules.runs.service import RunsService
from src.modules.runs.stream import (
    SSE_HEADERS,
    parse_last_event_id,
    stream_run_events,
    stream_session_subagent_events,
)


def build_runs_router(settings: Settings) -> APIRouter:
    """
    Build and configure runs APIRouter instance.
    Endpoints:
      - POST /api/v1/runs
      - GET /api/v1/runs/configs/default
      - GET /api/v1/runs/{id}
      - GET /api/v1/runs/{id}/steps
      - GET /api/v1/runs/{id}/messages
      - GET /api/v1/runs/{id}/events
      - POST /api/v1/runs/{id}/cancel
    """
    router = APIRouter(prefix="/runs", tags=["Runs"])

    @router.get(
        "/configs/default",
        response_model=AgentConfigResponse,
        status_code=status.HTTP_200_OK,
        summary="Get or Create the Default Agent Config",
    )
    async def default_config(
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> AgentConfigResponse:
        """Return the pinned ``vigil-default`` config, creating it on first call.

        A GET has no write side effect: the row is inserted only when it is
        absent, and an existing row (including a ``approval_policy`` or
        ``system_prompt`` a client saved) comes back unchanged.

        Declared before the ``/{run_id}`` route so URL parsing never sends
        ``configs`` to the UUID path handler.
        """
        config = await service.get_or_create_default_agent_config()
        return AgentConfigResponse.model_validate(config)

    @router.get(
        "/latest",
        response_model=RunResponse,
        status_code=status.HTTP_200_OK,
        summary="Get the Newest Run of a Chat Session",
    )
    async def latest_run(
        session_id: UUID = Query(...),
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        user: UserDTO = Depends(get_current_user),
    ) -> RunResponse:
        """Client rehydration: after a reload the chat re-subscribes to the newest run."""
        thread = await chat.get_session(session_id)
        if thread is None or thread.user_id != user.id:
            raise NotFoundError(f"Chat session {session_id} not found")
        run = await service.latest_run_for_session(session_id)
        if run is None:
            raise NotFoundError(f"Chat session {session_id} has no runs")
        return RunResponse.model_validate(run)

    @router.get(
        "/subagents",
        response_model=list[SubagentRunResponse],
        status_code=status.HTTP_200_OK,
        summary="List Durable Subagent Runs for a Chat Session",
    )
    async def list_session_subagents(
        session_id: UUID = Query(...),
        status_filter: str | None = Query(default=None, alias="status"),
        since_hours: int | None = Query(default=None, ge=1, le=720),
        limit: int = Query(default=25, ge=1, le=100),
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> list[SubagentRunResponse]:
        thread = await chat.get_session(session_id)
        if thread is None or thread.user_id != user.id:
            raise NotFoundError(f"Chat session {session_id} not found")
        since = (
            datetime.now(timezone.utc) - timedelta(hours=since_hours)
            if since_hours is not None
            else None
        )
        rows = await service.list_session_subagent_records(
            session_id,
            status=status_filter,
            since=since,
            limit=limit,
        )
        out: list[SubagentRunResponse] = []
        for row in rows:
            resp = SubagentRunResponse.model_validate(row)
            docs = await service.get_subagent_documents(row.run_id)
            resp.documents = [SubagentDocumentRef.model_validate(d) for d in docs]
            out.append(resp)
        return out

    @router.get(
        "/subagents/events",
        summary="Stream Subagent Lifecycle Events via SSE",
    )
    async def stream_subagent_events(
        session_id: UUID = Query(...),
        last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> StreamingResponse:
        thread = await chat.get_session(session_id)
        if thread is None or thread.user_id != user.id:
            raise NotFoundError(f"Chat session {session_id} not found")
        # Bound legacy subagent SSE lifetime so idle tabs cannot hold Cloud Run instances open.
        return StreamingResponse(
            stream_session_subagent_events(
                service,
                session_id,
                last_event_id=last_event_id,
                max_duration_seconds=60.0,
            ),
            media_type="text/event-stream",
            headers=SSE_HEADERS,
        )

    @router.post(
        "/subagents/{run_id}/view",
        response_model=SubagentRunResponse,
        status_code=status.HTTP_200_OK,
        summary="View Subagent Output and Queue Provenance Summary",
    )
    async def view_subagent_run(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> SubagentRunResponse:
        existing = await service.journal.get_subagent_run(run_id)
        if existing is None:
            raise NotFoundError(f"Subagent run {run_id} not found")
        if existing.session_id is not None:
            thread = await chat.get_session(existing.session_id)
            if thread is None or thread.user_id != user.id:
                raise NotFoundError(f"Subagent run {run_id} not found")
        elif existing.user_id is not None and existing.user_id != user.id:
            raise NotFoundError(f"Subagent run {run_id} not found")
        updated = await service.view_subagent_run(run_id)
        resp = SubagentRunResponse.model_validate(updated)
        docs = await service.get_subagent_documents(run_id)
        resp.documents = [SubagentDocumentRef.model_validate(d) for d in docs]
        return resp

    @router.get(
        "/context",
        response_model=ContextUsageResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Live Context Window Size Sent To Model Provider",
    )
    async def get_context_usage(
        session_id: UUID | None = Query(default=None),
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> ContextUsageResponse:
        """Return token breakdown of the active session context sent to the model provider."""
        if session_id is not None:
            thread = await chat.get_session(session_id)
            if thread is None or thread.user_id != user.id:
                raise NotFoundError(f"Chat session {session_id} not found")
            target_session_id = session_id
        else:
            getter = getattr(chat, "get_or_create_primary_session", None)
            if callable(getter):
                session = await getter(user.id)
            else:
                existing = await chat.list_user_sessions(user.id, limit=1)
                session = (
                    existing[0]
                    if existing
                    else await chat.create_session(user.id, title="Primary Stream")
                )
            target_session_id = session.session_id

        return await service.get_session_context_usage(
            target_session_id,
            user_id=user.id,
        )

    @router.post(
        "/uploads",
        response_model=RunUploadResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Upload Files For Agent Run Workspace",
    )
    async def upload_run_files(
        files: list[UploadFile] = File(...),
        session_id: UUID | None = Form(default=None),
        project_id: UUID | None = Form(default=None),
        chat: ChatService = Depends(get_chat_service),
        projects: ProjectsService = Depends(get_projects_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunUploadResponse:
        """Stage user-uploaded files into the session or project workspace for agent access in /workspace."""
        if session_id is not None:
            thread = await chat.get_session(session_id)
            if thread is None or thread.user_id != user.id:
                raise NotFoundError(f"Chat session {session_id} not found")
        project = None
        if project_id is not None:
            project = await projects.get_owned_project(project_id, user.id)

        def _prepare_target_dirs() -> list[Path]:
            dirs: list[Path] = []
            if project is not None:
                proj_dir = Path(project.workspace_path)
                proj_dir.mkdir(parents=True, exist_ok=True)
                dirs.append(proj_dir.resolve())
            if session_id is not None:
                dirs.append(resolve_session_workspace_dir(settings, session_id))
            if not dirs:
                dirs.append(resolve_session_workspace_dir(settings, f"user-{user.id}"))
            return dirs

        def _persist_run_upload(
            dirs: list[Path],
            primary_path: Path,
            safe_filename: str,
            data: bytes,
        ) -> tuple[str, str | None]:
            for tdir in dirs:
                dest = (tdir / safe_filename).resolve()
                if dest.parent == tdir:
                    dest.write_bytes(data)
            digest = hashlib.sha256(data).hexdigest()
            preview_text = _build_artifact_preview(
                primary_path, max_chars=500, raw=data
            )
            return digest, preview_text

        target_dirs = await asyncio.to_thread(_prepare_target_dirs)
        primary_dir = target_dirs[0]
        uploaded_items: list[RunAttachmentItem] = []

        for upload in files:
            content = await upload.read()
            if len(content) > MAX_UPLOAD_FILE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"File {upload.filename!r} exceeds maximum upload size of 50 MB.",
                )
            safe_name = sanitize_workspace_filename(upload.filename)
            primary_target = (primary_dir / safe_name).resolve()
            if primary_target.parent != primary_dir:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid upload filename {upload.filename!r}",
                )
            sha256_hex, preview = await asyncio.to_thread(
                _persist_run_upload, target_dirs, primary_target, safe_name, content
            )
            resolved_type = resolve_media_type(safe_name)
            if resolved_type == "application/octet-stream" and upload.content_type:
                resolved_type = upload.content_type

            uploaded_items.append(
                RunAttachmentItem(
                    name=safe_name,
                    workspace_path=f"/workspace/{safe_name}",
                    host_path=str(primary_target),
                    content_type=resolved_type,
                    size_bytes=len(content),
                    sha256=sha256_hex,
                    preview=preview,
                )
            )

        if uploaded_items:
            from src.integrations.workspace_volume import commit_workspace_volume

            await commit_workspace_volume()

        return RunUploadResponse(files=uploaded_items)

    @router.post(
        "",
        response_model=RunResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Start Agent Execution Run",
    )
    async def create_run(
        payload: RunCreateRequest,
        service: RunsService = Depends(get_runs_service),
        chat: ChatService = Depends(get_chat_service),
        projects: ProjectsService = Depends(get_projects_service),
        user: UserDTO = Depends(get_current_user),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunResponse:
        """Queue a run, and only into a thread and project the caller owns.

        The read routes (``GET /runs/latest``, ``GET /chat/sessions/{id}/messages``)
        already treat another user's session as 404. The write route matches
        them, so a run cannot be attached to a stranger's thread or project.
        """
        if payload.session_id is not None:
            thread = await chat.get_session(payload.session_id)
            if thread is None or thread.user_id != user.id:
                raise NotFoundError(f"Chat session {payload.session_id} not found")
        if payload.project_id is not None:
            await projects.get_owned_project(payload.project_id, user.id)
        run = await service.start_run(
            config_id=payload.config_id,
            card_id=payload.card_id,
            initial_prompt=payload.initial_prompt,
            session_id=payload.session_id,
            project_id=payload.project_id,
            attachments=payload.attachments,
            user_id=user.id,
        )
        return RunResponse.model_validate(run)

    @router.get(
        "/{run_id}",
        response_model=RunResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Run Status",
    )
    async def get_run(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunResponse:
        run = await service.get_run_by_id(run_id)
        if not run:
            raise NotFoundError(f"Run {run_id} not found")
        return RunResponse.model_validate(run)

    @router.get(
        "/{run_id}/children",
        response_model=list[RunResponse],
        status_code=status.HTTP_200_OK,
        summary="List Subagent Child Runs",
    )
    async def list_child_runs(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> list[RunResponse]:
        run = await service.get_run_by_id(run_id)
        if not run:
            raise NotFoundError(f"Run {run_id} not found")
        children = await service.list_child_runs(run_id)
        return [RunResponse.model_validate(child) for child in children]

    @router.get(
        "/{run_id}/steps",
        response_model=list[RunStepResponse],
        status_code=status.HTTP_200_OK,
        summary="Get Run Step History",
    )
    async def get_steps(
        run_id: UUID,
        since_step: int = Query(default=0, ge=0),
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> list[RunStepResponse]:
        steps = await service.get_steps_since(run_id, since_step)
        return [RunStepResponse.model_validate(s) for s in steps]

    @router.get(
        "/{run_id}/messages",
        response_model=list[RunMessageResponse],
        status_code=status.HTTP_200_OK,
        summary="Get Run Transcript",
    )
    async def get_messages(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> list[RunMessageResponse]:
        run = await service.get_run_by_id(run_id)
        if not run:
            raise NotFoundError(f"Run {run_id} not found")
        messages = await service.get_messages_for_run(run_id)
        return [RunMessageResponse.model_validate(m) for m in messages]

    @router.get(
        "/{run_id}/events",
        summary="Stream Run Step Events via SSE",
    )
    async def stream_events(
        run_id: UUID,
        since_step: int = Query(default=0, ge=0),
        last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> StreamingResponse:
        """
        Stream run steps after the client cursor.

        The `Last-Event-ID` header from a reconnect wins over the `since_step`
        query parameter. The stream closes after the run completes or fails.
        """
        run = await service.get_run_by_id(run_id)
        if not run:
            raise NotFoundError(f"Run {run_id} not found")

        cursor = parse_last_event_id(last_event_id, fallback=since_step)
        return StreamingResponse(
            stream_run_events(service, run_id, cursor),
            media_type="text/event-stream",
            headers=SSE_HEADERS,
        )

    @router.post(
        "/{run_id}/steer",
        response_model=RunSteerResponse,
        status_code=status.HTTP_200_OK,
        summary="Steer Active Run",
    )
    async def steer_run(
        run_id: UUID,
        body: RunSteerRequest,
        service: RunsService = Depends(get_runs_service),
        device: DeviceDTO = Depends(get_current_device),
    ) -> RunSteerResponse:
        event = await service.steer_run(
            run_id,
            body.instruction,
            priority=body.priority,
            source="user",
            user_id=getattr(device, "user_id", None),
        )
        return RunSteerResponse(
            id=event.id,
            run_id=event.run_id,
            source=event.source,  # type: ignore[arg-type]
            priority=event.priority,  # type: ignore[arg-type]
            instruction=event.instruction,
            created_at=event.created_at,
        )

    @router.post(
        "/{run_id}/pause",
        response_model=RunResponse,
        status_code=status.HTTP_200_OK,
        summary="Pause Run",
    )
    async def pause_run(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunResponse:
        run = await service.pause_run(run_id)
        return RunResponse.model_validate(run)

    @router.post(
        "/{run_id}/resume",
        response_model=RunResponse,
        status_code=status.HTTP_200_OK,
        summary="Resume Paused Run",
    )
    async def resume_run(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunResponse:
        run = await service.resume_user_run(run_id)
        return RunResponse.model_validate(run)

    @router.post(
        "/{run_id}/cancel",
        response_model=RunCancelResponse,
        status_code=status.HTTP_200_OK,
        summary="Cancel Run",
    )
    async def cancel_run(
        run_id: UUID,
        service: RunsService = Depends(get_runs_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RunCancelResponse:
        run = await service.cancel_run(run_id)
        return RunCancelResponse(
            run_id=run.id,
            status=run.status,
            cancelled_at=run.ended_at or run.started_at,
        )

    return router
