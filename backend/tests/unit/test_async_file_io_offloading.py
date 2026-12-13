"""Regression tests verifying blocking file I/O and document parsing run off the event loop."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import threading
import time
from typing import Any
from unittest.mock import patch
from uuid import uuid4

import httpx
from httpx import ASGITransport
import pytest

from src.config.settings import Settings
from src.dependencies import (
    RunToolExecutor,
    _build_artifact_preview,
    get_chat_service,
    get_current_device,
    get_current_user,
    get_projects_service,
)
from src.main import create_app
from src.modules.auth.repository import DeviceDTO, UserDTO
from src.modules.chat.service import ChatService
from src.modules.projects.repository import ProjectCreateDTO
from src.modules.projects.service import ProjectsService
from src.modules.runs.tools import ToolContext, ToolResult
from src.modules.runs.tools.delivery import (
    DeliverFileArgs,
    GenerateDocumentArgs,
    _render_bytes,
    deliver_file,
    generate_document,
)
from src.modules.runs.tools.files import (
    EditArgs,
    ReadArgs,
    ReadDocumentArgs,
    WriteArgs,
    edit,
    read,
    read_document,
    write,
)


class _InMemoryRunner:
    """Minimal SandboxRunnerProtocol stub for testing file tools."""

    def __init__(self, files: dict[str, bytes | str] | None = None) -> None:
        self.files: dict[str, bytes | str] = dict(files or {})

    async def read_file(self, container_id: str, path: str) -> bytes:
        if path not in self.files:
            raise FileNotFoundError(f"No such file: {path}")
        value = self.files[path]
        return value if isinstance(value, bytes) else value.encode("utf-8")

    async def write_file(self, container_id: str, path: str, content: bytes) -> None:
        self.files[path] = content


def _make_large_markdown_body(sections: int = 200) -> str:
    blocks = []
    for idx in range(1, sections + 1):
        blocks.append(
            f"## Section {idx}: Quarterly Performance Review\n\n"
            f"Paragraph {idx} summarizes revenue growth, latency percentiles, and "
            "operational resilience across all active regions. "
            "Key figures: Q1 $1.24M, Q2 $1.48M, Q3 $1.79M, Q4 $2.15M.\n"
        )
    return "\n".join(blocks)


async def _measure_max_heartbeat_lag_ms(coro: Any, interval_s: float = 0.01) -> tuple[Any, float]:
    """Run ``coro`` concurrently with a 10 ms heartbeat and return (result, max_lag_ms)."""
    max_lag_ms = 0.0
    stop = False

    async def heartbeat() -> None:
        nonlocal max_lag_ms
        while not stop:
            start = time.perf_counter()
            await asyncio.sleep(interval_s)
            lag_ms = max(0.0, (time.perf_counter() - start - interval_s) * 1000.0)
            if lag_ms > max_lag_ms:
                max_lag_ms = lag_ms

    task = asyncio.create_task(heartbeat())
    try:
        # Let heartbeat start ticking before the workload begins.
        await asyncio.sleep(interval_s)
        result = await coro
    finally:
        stop = True
        await task
    return result, max_lag_ms


def _build_large_pdf_bytes(sections: int = 200) -> bytes:
    args = GenerateDocumentArgs(
        filename="annual-report",
        title="Annual Performance Report",
        format="pdf",
        content=_make_large_markdown_body(sections=sections),
    )
    return _render_bytes(args)


@pytest.mark.asyncio
async def test_event_loop_heartbeat_stays_responsive_during_pdf_generate_read_and_upload(
    tmp_path: Path,
) -> None:
    """10 ms heartbeat lag stays under 50 ms during PDF generation, extraction, and upload."""
    delivery_dir = tmp_path / "delivery"
    workspace_dir = tmp_path / "workspace"
    workspace_dir.mkdir(parents=True, exist_ok=True)
    runner = _InMemoryRunner()
    ctx = ToolContext(
        run_id=uuid4(),
        container_id="ctr-test",
        runner=runner,
        delivery_dir=delivery_dir,
        workspace_dir=workspace_dir,
    )

    # Warm up one-time module imports (reportlab, pypdf, workspace_volume)
    # so measurements reflect per-request I/O and parsing rather than import lock contention.
    import src.integrations.workspace_volume  # noqa: F401

    warmup_pdf = _render_bytes(
        GenerateDocumentArgs(filename="warmup", title="Warmup", format="pdf", content="ok")
    )
    runner.files["/workspace/warmup.pdf"] = warmup_pdf
    await read_document(ReadDocumentArgs(path="/workspace/warmup.pdf"), ctx)

    # 1. generate_document (200-section PDF)
    gen_args = GenerateDocumentArgs(
        filename="quarterly-report",
        title="Quarterly Performance Review",
        format="pdf",
        content=_make_large_markdown_body(sections=200),
    )
    gen_res, gen_lag_ms = await _measure_max_heartbeat_lag_ms(
        generate_document(gen_args, ctx)
    )
    assert gen_res.ok is True
    assert gen_res.artifact_ref is not None
    pdf_bytes = Path(gen_res.artifact_ref).read_bytes()
    assert len(pdf_bytes) > 20_000
    assert gen_lag_ms < 50.0, f"generate_document stalled event loop by {gen_lag_ms:.1f} ms"

    # 2. read_document (200-section PDF)
    runner.files["/workspace/quarterly-report.pdf"] = pdf_bytes
    read_res, read_lag_ms = await _measure_max_heartbeat_lag_ms(
        read_document(ReadDocumentArgs(path="/workspace/quarterly-report.pdf"), ctx)
    )
    assert read_res.ok is True
    assert "Section 1" in str(read_res.content)
    assert read_lag_ms < 50.0, f"read_document stalled event loop by {read_lag_ms:.1f} ms"

    # 3. POST /api/v1/runs/uploads (200-section PDF)
    settings = Settings(APP_ENV="test", WORKSPACE_BASE_PATH=str(tmp_path / "ws_base"))
    app = create_app(settings)
    now = datetime.now(timezone.utc)
    user = UserDTO(
        id=uuid4(),
        display_name="Bench User",
        settings={},
        created_at=now,
        updated_at=now,
    )
    device = DeviceDTO(
        id=uuid4(),
        user_id=user.id,
        name="Test Device",
        token_hash="test-token-hash",
        push_token=None,
        created_at=now,
        last_seen_at=now,
        revoked_at=None,
    )
    projects_service = ProjectsService(session=None, settings=settings)
    chat_service = ChatService(session=None, settings=settings)
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_current_device] = lambda: device
    app.dependency_overrides[get_projects_service] = lambda: projects_service
    app.dependency_overrides[get_chat_service] = lambda: chat_service

    transport = ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        warmup_res = await client.post(
            "/api/v1/runs/uploads",
            files=[("files", ("warmup.txt", b"ok", "text/plain"))],
        )
        assert warmup_res.status_code == 201
        response, upload_lag_ms = await _measure_max_heartbeat_lag_ms(
            client.post(
                "/api/v1/runs/uploads",
                files=[("files", ("quarterly-report.pdf", pdf_bytes, "application/pdf"))],
            )
        )
    assert response.status_code == 201
    payload = response.json()
    assert len(payload["files"]) == 1
    uploaded = payload["files"][0]
    assert uploaded["sha256"] == hashlib.sha256(pdf_bytes).hexdigest()
    assert uploaded["size_bytes"] == len(pdf_bytes)
    assert uploaded["preview"] is not None
    assert "Quarterly Performance Review" in uploaded["preview"]
    assert upload_lag_ms < 50.0, f"upload_run_files stalled event loop by {upload_lag_ms:.1f} ms"


def test_build_artifact_preview_reuses_preloaded_bytes_without_disk_read(tmp_path: Path) -> None:
    """_build_artifact_preview uses provided raw bytes instead of reading from disk."""
    missing_path = tmp_path / "not-on-disk.txt"
    preview = _build_artifact_preview(missing_path, max_chars=20, raw=b"hello world from memory")
    assert preview == "hello world from mem"

    # Existing callers omitting raw still read from disk.
    on_disk = tmp_path / "on-disk.txt"
    on_disk.write_text("from disk content", encoding="utf-8")
    assert _build_artifact_preview(on_disk, max_chars=50) == "from disk content"


@pytest.mark.asyncio
async def test_register_artifact_offloads_file_inspection_to_worker_thread(
    tmp_path: Path,
) -> None:
    """RunToolExecutor._register_artifact runs hashing and preview extraction off the event loop."""
    event_loop_tid = threading.get_ident()
    observed_tids: list[int] = []

    sample = tmp_path / "summary.txt"
    sample.write_text("quarterly summary preview", encoding="utf-8")

    real_preview = _build_artifact_preview

    def tracked_preview(path: Path, max_chars: int = 500, raw: bytes | None = None) -> str | None:
        observed_tids.append(threading.get_ident())
        return real_preview(path, max_chars=max_chars, raw=raw)

    settings = Settings(APP_ENV="test", WORKSPACE_BASE_PATH=str(tmp_path))
    executor = RunToolExecutor(
        session=None,
        settings=settings,
        run_id=uuid4(),
        sandbox=_InMemoryRunner(),  # type: ignore[arg-type]
        mcp_host=object(),  # type: ignore[arg-type]
        delivery_dir=tmp_path,
    )
    tool_result = ToolResult.success({"path": str(sample)}, artifact_ref=str(sample))

    with patch("src.dependencies._build_artifact_preview", side_effect=tracked_preview):
        artifact_id = await executor._register_artifact("generate_document", tool_result)

    assert artifact_id is not None
    assert observed_tids, "_build_artifact_preview was not called"
    assert all(tid != event_loop_tid for tid in observed_tids)
    assert isinstance(tool_result.content, dict)
    assert tool_result.content["preview"] == "quarterly summary preview"


@pytest.mark.asyncio
async def test_workspace_upload_and_projects_routes_offload_sync_io(tmp_path: Path) -> None:
    """Artifacts workspace upload and project routes offload sync filesystem operations."""
    event_loop_tid = threading.get_ident()
    settings = Settings(APP_ENV="test", WORKSPACE_BASE_PATH=str(tmp_path))
    app = create_app(settings)

    now = datetime.now(timezone.utc)
    user = UserDTO(
        id=uuid4(),
        display_name="Owner",
        settings={},
        created_at=now,
        updated_at=now,
    )
    device = DeviceDTO(
        id=uuid4(),
        user_id=user.id,
        name="Device",
        token_hash="test-token-hash",
        push_token=None,
        created_at=now,
        last_seen_at=now,
        revoked_at=None,
    )
    projects_service = ProjectsService(session=None, settings=settings)
    project = await projects_service.create_project(
        ProjectCreateDTO(user_id=user.id, name="Async IO Project")
    )

    list_tids: list[int] = []
    save_tids: list[int] = []
    real_list = projects_service.list_workspace_files
    real_save = projects_service.save_workspace_file

    def tracked_list(*args: Any, **kwargs: Any) -> Any:
        list_tids.append(threading.get_ident())
        return real_list(*args, **kwargs)

    def tracked_save(*args: Any, **kwargs: Any) -> Any:
        save_tids.append(threading.get_ident())
        return real_save(*args, **kwargs)

    projects_service.list_workspace_files = tracked_list  # type: ignore[method-assign]
    projects_service.save_workspace_file = tracked_save  # type: ignore[method-assign]

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_current_device] = lambda: device
    app.dependency_overrides[get_projects_service] = lambda: projects_service

    transport = ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        ws_res = await client.post(
            "/api/v1/artifacts/workspace/upload",
            data={"relative_path": "nested/data.txt"},
            files={"file": ("data.txt", b"workspace payload", "text/plain")},
        )
        assert ws_res.status_code == 201
        assert ws_res.json() == {
            "status": "uploaded",
            "path": "nested/data.txt",
            "size_bytes": len(b"workspace payload"),
        }

        proj_upload = await client.post(
            f"/api/v1/projects/{project.id}/files",
            files=[("files", ("notes.md", b"# Hello\n", "text/markdown"))],
        )
        assert proj_upload.status_code == 201
        assert [item["path"] for item in proj_upload.json()] == ["notes.md"]

        proj_detail = await client.get(f"/api/v1/projects/{project.id}")
        assert proj_detail.status_code == 200
        assert [item["path"] for item in proj_detail.json()["files"]] == ["notes.md"]

    assert save_tids and all(tid != event_loop_tid for tid in save_tids)
    assert len(list_tids) == 2 and all(tid != event_loop_tid for tid in list_tids)


@pytest.mark.asyncio
async def test_file_and_delivery_tools_offload_host_io_and_preserve_behavior(
    tmp_path: Path,
) -> None:
    """read, write, edit, and deliver_file offload sync I/O and preserve outputs."""
    delivery_dir = tmp_path / "delivery"
    workspace_dir = tmp_path / "workspace"
    workspace_dir.mkdir(parents=True, exist_ok=True)
    runner = _InMemoryRunner()
    ctx = ToolContext(
        run_id=uuid4(),
        container_id="ctr-test",
        runner=runner,
        delivery_dir=delivery_dir,
        workspace_dir=workspace_dir,
    )

    write_res = await write(WriteArgs(path="/workspace/doc.txt", content="alpha beta"), ctx)
    assert write_res.ok is True
    assert (workspace_dir / "doc.txt").read_text(encoding="utf-8") == "alpha beta"

    edit_res = await edit(
        EditArgs(path="/workspace/doc.txt", old_string="beta", new_string="gamma"), ctx
    )
    assert edit_res.ok is True
    assert (workspace_dir / "doc.txt").read_text(encoding="utf-8") == "alpha gamma"

    read_res = await read(ReadArgs(path="/workspace/doc.txt"), ctx)
    assert read_res.ok is True
    assert read_res.content == "alpha gamma"

    deliver_res = await deliver_file(DeliverFileArgs(path="/workspace/doc.txt"), ctx)
    assert deliver_res.ok is True
    assert deliver_res.artifact_ref is not None
    delivered_path = Path(deliver_res.artifact_ref)
    assert delivered_path.read_text(encoding="utf-8") == "alpha gamma"
    assert isinstance(deliver_res.content, dict)
    assert deliver_res.content["sha256"] == hashlib.sha256(b"alpha gamma").hexdigest()
