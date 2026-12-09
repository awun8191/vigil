"""Background worker process executing asynchronous jobs from the Postgres queue.

The worker claims one job at a time, runs the registered handler for the job
type, and refreshes the job heartbeat while the handler runs. A handler that
cannot do its work raises. The worker then records a failure. The worker never
reports a success that did not happen.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import os
import signal
import sys
import time
from typing import Any, Awaitable, Callable, Mapping
from uuid import UUID, uuid4

from src.config.logging import configure_logging, get_logger
from src.config.settings import Settings, get_settings
from src.dependencies import (
    build_runs_service,
    build_tool_executor,
    get_db_session,
    get_llm_client,
    get_memory_service,
)
from src.modules.jobs.repository import (
    JobCreateDTO,
    JobDTO,
    is_job_expired,
    parse_job_ttl,
)
from src.modules.jobs.service import (
    HEARTBEAT_INTERVAL_SECONDS,
    REAP_INTERVAL_SECONDS,
    STALE_LOCK_THRESHOLD_SECONDS,
    JobsService,
)
from src.modules.runs.state import SqlRunJournal


JOB_RETRY_DELAY_SECONDS = 30
"""Delay before the queue retries a job that raised a transient error."""

IDLE_SWEEP_INTERVAL_SECONDS = 300
"""The worker runs the idle session index sweep on this fixed interval."""

WIDGET_SWEEP_INTERVAL_SECONDS = 60
"""The worker sweeps due widget refreshes on this fixed interval."""

CONNECTOR_SWEEP_INTERVAL_SECONDS = 120
"""The worker sweeps active connector accounts for polling on this fixed interval."""

AMBIENT_PROACTIVITY_INTERVAL_SECONDS = 900
"""The worker runs the scheduled ambient proactivity sweep on this fixed interval."""


class UnknownJobTypeError(RuntimeError):
    """Raised when the queue holds a job type with no registered handler."""

    def __init__(self, job_type: str) -> None:
        self.job_type = job_type
        super().__init__(f"Unknown job type: {job_type!r}")


class JobHandlerUnavailableError(RuntimeError):
    """Raised when a job handler has no executor in this worker build."""

    def __init__(self, job_type: str, reason: str) -> None:
        self.job_type = job_type
        super().__init__(f"Handler for job type {job_type!r} cannot run: {reason}")


class PermanentJobError(RuntimeError):
    """Raised when a job must fail at once instead of retrying.

    A handler raises this for a poison payload: a missing row, a validation
    error, or an unknown refresh kind. The worker records the job as failed
    without another attempt.
    """


@dataclass(frozen=True)
class JobContext:
    """Dependencies that a job handler receives.

    ``llm``, ``sandbox`` and ``mcp_host`` are optional. The worker leaves them
    empty and takes the real adapters from the composition root. A test passes
    a fake model or a fake connector here.
    """

    settings: Settings
    session: Any | None = None
    llm: Any | None = None
    sandbox: Any | None = None
    mcp_host: Any | None = None
    observer: Any | None = None


JobHandler = Callable[[JobDTO, JobContext], Awaitable[None]]


# ---------------------------------------------------------------------------
# Job handlers, one per known type.
#
# A handler runs the real work of its job type or it raises. The Phase 4 run
# handlers drive the stateless loop. A subsystem that is not built yet has no
# executor, so its handler raises JobHandlerUnavailableError and the failure
# path records the job as failed. Phase 5 replaces the remaining entries when
# its subsystems land.
# ---------------------------------------------------------------------------

def _payload(job: JobDTO) -> dict[str, Any]:
    """Return the job payload as a dictionary."""
    payload = job.payload
    return dict(payload) if isinstance(payload, Mapping) else {}


def _payload_run_id(job: JobDTO) -> UUID:
    """Return the run id of a job payload.

    Raises:
        JobHandlerUnavailableError: The payload has no run id.
    """
    raw = _payload(job).get("run_id")
    if not raw:
        raise JobHandlerUnavailableError(job.type, "the job payload has no run_id")
    return UUID(str(raw))


async def _drive_run(job: JobDTO, context: JobContext, run_id: UUID) -> None:
    """Drive one run through the loop with the real tools of that run."""
    from src.integrations.workspace_volume import (
        commit_workspace_volume,
        reload_workspace_volume,
    )
    from src.modules.runs.state import AWAITING_RUN_STATUSES

    await reload_workspace_volume()

    executor = build_tool_executor(
        context.session,
        context.settings,
        run_id,
        sandbox=context.sandbox,
        mcp_host=context.mcp_host,
    )
    service = build_runs_service(
        context.session,
        context.settings,
        run_id=run_id,
        llm=context.llm,
        sandbox=context.sandbox,
        mcp_host=context.mcp_host,
        tools=executor,
    )
    run_result = None
    try:
        run_result = await service.process(run_id, observer=context.observer)
    except Exception as exc:
        # RunsService.process() transitions the run to terminal 'failed' and checkpoints
        # the run_failed step before re-raising; do not wastefully retry a terminal run.
        raise PermanentJobError(str(exc)) from exc
    finally:
        keep_browser = (
            run_result is not None and run_result.status in AWAITING_RUN_STATUSES
        )
        await executor.close(close_browser=not keep_browser)
        await commit_workspace_volume()


async def _run_background_tool(
    job: JobDTO, context: JobContext, run_id: UUID
) -> None:
    """Run one background tool call, store its result, and wake the run."""
    payload = _payload(job)
    tool_name = str(payload.get("tool_name") or "")
    tool_call_id = str(payload.get("tool_call_id") or "")
    arguments = payload.get("arguments")
    if not tool_name or not tool_call_id:
        raise JobHandlerUnavailableError(
            job.type, "the tool_call payload has no tool_name or tool_call_id"
        )
    executor = build_tool_executor(
        context.session,
        context.settings,
        run_id,
        sandbox=context.sandbox,
        mcp_host=context.mcp_host,
    )
    try:
        result = await executor.execute(
            tool_name, arguments if isinstance(arguments, Mapping) else {}
        )
    finally:
        await executor.close()
    await SqlRunJournal(context.session).complete_job(job.id, result)
    # The resume payload holds the run id only. A tool_call_id here would
    # collide with the completed tool job in the loop job index.
    await JobsService(session=context.session, settings=context.settings).enqueue(
        JobCreateDTO(
            type="resume_run",
            payload={"run_id": str(run_id), "kind": "run"},
        )
    )


async def handle_resume_run(job: JobDTO, context: JobContext) -> None:
    """Resume a run that waited for an approval or a background tool."""
    await _drive_run(job, context, _payload_run_id(job))


async def handle_execute_run(job: JobDTO, context: JobContext) -> None:
    """Execute a queued run, or run one background tool call of a run."""
    run_id = _payload_run_id(job)
    if _payload(job).get("kind") == "tool_call":
        await _run_background_tool(job, context, run_id)
        return
    await _drive_run(job, context, run_id)


async def handle_triage_item(job: JobDTO, context: JobContext) -> None:
    """Run the two-stage triage pipeline on one connector item."""
    from src.dependencies import get_jev_client
    from src.modules.cards.service import CardsService
    from src.modules.connectors.service import ConnectorsService
    from src.modules.triage.service import TriageService

    payload = _payload(job)
    raw_item_id = payload.get("item_id")
    if not raw_item_id:
        raise PermanentJobError("triage_item payload has no item_id")
    try:
        item_id = UUID(str(raw_item_id))
    except ValueError as exc:
        raise PermanentJobError(f"invalid item_id {raw_item_id!r}: {exc}") from exc

    connectors = ConnectorsService(session=context.session, settings=context.settings)
    item = await connectors.get_item_by_id(item_id)
    if item is None:
        raise PermanentJobError(f"connector item {item_id} not found")

    raw_user_id = payload.get("user_id")
    user_id: UUID | None = None
    if raw_user_id:
        user_id = UUID(str(raw_user_id))
    else:
        account = await connectors.get_account(item.connector_account_id)
        if account is not None:
            user_id = account.user_id

    cards = CardsService(session=context.session, settings=context.settings)
    triage = TriageService(
        session=context.session,
        settings=context.settings,
        jev_client=get_jev_client(context.settings),
        llm_client=context.llm or get_llm_client(context.settings),
        cards_service=cards,
    )
    item_data = {
        "external_id": item.external_id,
        "thread_id": item.thread_id,
        "sender": item.sender,
        "recipients": item.recipients,
        "subject": item.subject,
        "body": item.body_text,
        "snippet": item.body_text[:200],
        "labels": item.labels,
        "type": "email",
    }
    from src.integrations.llm.client import LLMProviderError

    try:
        await triage.triage_item(item_id=item.id, item_data=item_data, user_id=user_id)
    except LLMProviderError as exc:
        if not exc.retryable:
            raise PermanentJobError(str(exc)) from exc
        raise


async def handle_index_memory(job: JobDTO, context: JobContext) -> None:
    """Index unindexed messages into long-term memory chunks.

    The Phase 5 memory service does the work. The handler puts no embedding on
    the request path, because the queue runs it in this worker.
    """
    memory_service = get_memory_service(
        session=context.session, settings=context.settings
    )
    await memory_service.run_index_job(_payload(job))


async def handle_poll_connector(job: JobDTO, context: JobContext) -> None:
    """Poll one connector account for new items and enqueue triage jobs."""
    from email.utils import parsedate_to_datetime
    import httpx

    from connectors.gmail.auth import GmailAuthManager
    from connectors.gmail.sync import GmailSyncEngine
    from src.modules.connectors.repository import ItemCreateDTO, SyncStateDTO
    from src.modules.connectors.service import ConnectorsService
    from src.modules.triage.service import TriageService

    payload = _payload(job)
    raw_account_id = payload.get("account_id")
    if not raw_account_id:
        raise PermanentJobError("poll_connector payload has no account_id")
    try:
        account_id = UUID(str(raw_account_id))
    except ValueError as exc:
        raise PermanentJobError(f"invalid account_id {raw_account_id!r}: {exc}") from exc

    connectors = ConnectorsService(session=context.session, settings=context.settings)
    account = await connectors.get_account(account_id)
    if account is None:
        raise PermanentJobError(f"connector account {account_id} not found")
    if account.status != "active":
        return
    if account.connector_id != "gmail":
        raise PermanentJobError(f"unsupported connector_id {account.connector_id!r}")

    auth_mgr = GmailAuthManager(context.settings.SECRET_KEY)
    creds = auth_mgr.decrypt_credentials(
        account.encrypted_credentials,
        default_client_id=context.settings.GOOGLE_CLIENT_ID,
        default_client_secret=context.settings.GOOGLE_CLIENT_SECRET,
    )
    old_access = creds.access_token
    sync_state = await connectors.get_sync_state(account.id)
    last_cursor = sync_state.cursor if sync_state else None
    engine = GmailSyncEngine(auth_mgr)

    try:
        raw_items, new_cursor = await engine.sync_incremental(creds, last_cursor)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (400, 401):
            await connectors.update_account_status(account.id, "needs_reauth")
            raise PermanentJobError(
                f"connector {account.id} authorization expired ({exc.response.status_code})"
            ) from exc
        raise

    if creds.access_token != old_access:
        await connectors.update_account_credentials(
            account.id, auth_mgr.encrypt_credentials(creds)
        )

    now = datetime.now(timezone.utc)
    to_save: list[ItemCreateDTO] = []
    for m in raw_items:
        received_at = now
        raw_date = m.get("date")
        if isinstance(raw_date, str) and raw_date:
            try:
                parsed = parsedate_to_datetime(raw_date)
                received_at = parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
            except Exception:
                received_at = now
        to_field = m.get("to") or ""
        recipients = [addr.strip() for addr in str(to_field).split(",") if addr.strip()]
        to_save.append(
            ItemCreateDTO(
                connector_account_id=account.id,
                external_id=str(m["id"]),
                thread_id=str(m.get("thread_id") or m["id"]),
                sender=str(m.get("sender") or "Unknown"),
                recipients=recipients,
                subject=str(m.get("subject") or "No Subject"),
                body_text=str(m.get("body") or m.get("snippet") or ""),
                received_at=received_at,
                labels=list(m.get("labels") or []),
            )
        )

    saved_items = await connectors.save_items(to_save) if to_save else []
    await connectors.save_sync_state(
        SyncStateDTO(
            connector_account_id=account.id,
            cursor=new_cursor,
            last_success_at=now,
            last_error=None,
        )
    )

    triage_svc = TriageService(session=context.session, settings=context.settings)
    jobs_svc = JobsService(session=context.session, settings=context.settings)
    for item in saved_items:
        # Skip outbound/sent messages so we don't raise cards on our own replies
        if "SENT" in (item.labels or []):
            continue
        existing = await triage_svc.get_triage_result_by_item(item.id)
        if existing is None:
            await jobs_svc.enqueue(
                JobCreateDTO(
                    type="triage_item",
                    payload={
                        "item_id": str(item.id),
                        "user_id": str(account.user_id),
                        "account_id": str(account.id),
                    },
                )
            )


async def handle_background_task(job: JobDTO, context: JobContext) -> None:
    """Execute a queued non-blocking sandbox command and record its output on the job."""
    payload = _payload(job)
    command = str(payload.get("command") or "").strip()
    if not command:
        raise PermanentJobError("background_task payload has no command")

    raw_run_id = payload.get("run_id")
    try:
        run_id = UUID(str(raw_run_id)) if raw_run_id else uuid4()
    except ValueError:
        run_id = uuid4()

    _, exp = parse_job_ttl(payload)
    requested_timeout = int(payload.get("timeout_seconds") or 120)
    if exp is not None:
        rem = max(1, int((exp - datetime.now(timezone.utc)).total_seconds()))
        effective_timeout = min(requested_timeout, rem)
    else:
        effective_timeout = requested_timeout

    executor = build_tool_executor(
        context.session,
        context.settings,
        run_id,
        sandbox=context.sandbox,
        mcp_host=context.mcp_host,
    )
    try:
        result = await executor.execute(
            "bash",
            {"command": command, "timeout_seconds": max(1, min(effective_timeout, 3600))},
        )
    finally:
        await executor.close()

    if context.session is not None:
        await SqlRunJournal(context.session).complete_job(job.id, result)
    else:
        from dataclasses import replace as dc_replace

        stored = JobsService._jobs.get(job.id)
        if stored is not None:
            JobsService._jobs[job.id] = dc_replace(
                stored,
                payload={**dict(stored.payload), "result": dict(result)},
            )


async def _handle_expired_job(job: JobDTO, context: JobContext) -> None:
    """Transition dependent runs when a job expires after its configured TTL."""
    payload = _payload(job)
    raw_run_id = payload.get("run_id")
    if not raw_run_id:
        return
    try:
        run_id = UUID(str(raw_run_id))
    except ValueError:
        return

    if context.session is None:
        return

    ttl_s = job.ttl_seconds or parse_job_ttl(payload)[0]
    ttl_msg = f"Expired after TTL ({ttl_s}s)" if ttl_s is not None else "Expired after TTL"

    if job.type == "execute_run" and payload.get("kind") == "tool_call":
        await JobsService(session=context.session, settings=context.settings).enqueue(
            JobCreateDTO(
                type="resume_run",
                payload={"run_id": str(run_id), "kind": "run"},
            )
        )
        return

    if job.type == "execute_run":
        service = build_runs_service(
            context.session,
            context.settings,
            run_id=run_id,
            llm=context.llm,
            sandbox=context.sandbox,
            mcp_host=context.mcp_host,
        )
        await service._fail_run(run_id, TimeoutError(ttl_msg))


async def handle_cleanup_sandbox(job: JobDTO, context: JobContext) -> None:
    """Stop and remove a sandbox container after its run ends."""
    raise JobHandlerUnavailableError(
        job.type, "the sandbox runner is not wired to the worker"
    )


async def handle_reindex_memory(job: JobDTO, context: JobContext) -> None:
    """Re-embed memory chunks after an embedding model change."""
    raise JobHandlerUnavailableError(
        job.type, "the memory indexer is not wired to the worker"
    )


async def handle_discover_mcp_tools(job: JobDTO, context: JobContext) -> None:
    """Run MCP handshake and tool discovery for a third party MCP server."""
    from src.integrations.mcp.factory import MCP_PRESETS
    from src.modules.connectors.service import ConnectorsService

    payload = _payload(job)
    name = str(payload.get("name") or "")
    transport = str(payload.get("transport") or "")
    command = payload.get("command")
    url = payload.get("url")
    raw_user_id = payload.get("user_id")

    env: dict[str, str] = {}
    headers: dict[str, str] = {}
    if raw_user_id and context.session is not None:
        try:
            from src.modules.settings.vault import KeyVaultService

            user_id = UUID(str(raw_user_id))
            vault = KeyVaultService(session=context.session, settings=context.settings)
            entries = await vault.list_secrets(user_id)
            secrets: dict[str, str] = {}
            for entry in entries:
                val = await vault.get_secret(user_id, entry.key_name)
                if val:
                    secrets[entry.key_name] = val
            preset = MCP_PRESETS.get(name)
            if preset is not None:
                for vault_key, env_var in preset.env_mappings.items():
                    if vault_key in secrets:
                        env[env_var] = secrets[vault_key]
                for vault_key, header_spec in preset.header_mappings.items():
                    if vault_key in secrets:
                        if ":" in header_spec:
                            h_name, h_pat = header_spec.split(":", 1)
                            headers[h_name.strip()] = h_pat.strip().format(value=secrets[vault_key])
                        else:
                            headers[header_spec] = secrets[vault_key]
            else:
                env.update(secrets)
        except Exception:  # noqa: BLE001
            pass

    service = ConnectorsService(session=context.session, settings=context.settings)  # type: ignore[arg-type]
    if await service.get_mcp_server(name) is not None:
        await service.refresh_mcp_tools(name, env=env or None, headers=headers or None)
    else:
        from src.modules.connectors.errors import MCPRegistrationError

        if transport == "stdio" or (str(command) if command is not None else "").strip():
            raise MCPRegistrationError(
                "stdio servers are not accepted for user servers: "
                "register an https:// MCP server URL instead"
            )
        await service.register_mcp_server(
            name=name,
            transport=transport,
            command=str(command) if command is not None else None,
            url=str(url) if url is not None else None,
            env=env or None,
            headers=headers or None,
        )


#: Cap of table rows kept from one connector refresh.
WIDGET_TABLE_MAX_ROWS = 50

#: Cap of feed entries kept from one connector refresh.
WIDGET_FEED_MAX_ENTRIES = 30

#: Cap of task items kept from one connector refresh.
WIDGET_TASK_MAX_ITEMS = 50

#: Connector query executor for widget refreshes, or None in this build.
#:
#: The signature is ``(connector_id, query, user_id) -> raw payload dict``.
#: A test installs a fake here. Production has no connector query executor
#: yet, so a connector_query refresh fails permanently with that message
#: instead of retrying a call that cannot succeed.
WIDGET_CONNECTOR_QUERY: (
    Callable[[str, str, UUID], Awaitable[dict[str, Any]]] | None
) = None


def _widget_next_refresh_at(interval_minutes: int | None) -> datetime | None:
    """Compute the next refresh time of one widget row."""
    if interval_minutes is None:
        return None
    return datetime.now(timezone.utc) + timedelta(minutes=interval_minutes)


def _truncate_refresh_payload(
    widget_type: str, payload: dict[str, Any]
) -> dict[str, Any]:
    """Cap one refreshed payload at the schema limits."""
    trimmed = dict(payload)
    if widget_type == "data_table" and isinstance(trimmed.get("rows"), list):
        trimmed["rows"] = trimmed["rows"][:WIDGET_TABLE_MAX_ROWS]
    elif widget_type == "status_feed" and isinstance(trimmed.get("entries"), list):
        trimmed["entries"] = trimmed["entries"][:WIDGET_FEED_MAX_ENTRIES]
    elif widget_type == "task_list" and isinstance(trimmed.get("items"), list):
        trimmed["items"] = trimmed["items"][:WIDGET_TASK_MAX_ITEMS]
    return trimmed


async def handle_refresh_widget(job: JobDTO, context: JobContext) -> None:
    """Refresh one dashboard widget row and reschedule its next run.

    The handler only commits the row plus the version bump. There is no event
    bus to publish on: the dashboard sees the change on the next cursor poll
    of ``GET /api/v1/widgets/stream``.
    """
    from pydantic import ValidationError as PydanticValidationError

    from src.modules.widgets.data import merge_a2ui_payload_update
    from src.modules.widgets.service import WidgetsService

    payload = _payload(job)
    raw_widget_id = payload.get("widget_id")
    raw_user_id = payload.get("user_id")
    if not raw_widget_id or not raw_user_id:
        raise JobHandlerUnavailableError(
            job.type, "the refresh_widget payload has no widget_id or user_id"
        )
    try:
        widget_id = UUID(str(raw_widget_id))
        user_id = UUID(str(raw_user_id))
    except ValueError as exc:
        raise JobHandlerUnavailableError(
            job.type, f"the refresh_widget payload ids are not UUIDs: {exc}"
        ) from exc

    service = WidgetsService(session=context.session, settings=context.settings)
    row = await service.get_widget(widget_id, user_id)
    if row is None:
        raise PermanentJobError(f"widget {widget_id} not found")
    config = row.refresh_config or {}
    kind = config.get("kind", "static")
    next_at = _widget_next_refresh_at(row.refresh_interval_minutes)

    if kind == "static" or row.refresh_config is None:
        await service.touch_refresh(widget_id, user_id, next_at)
        return
    if kind != "connector_query":
        await service.touch_refresh(widget_id, user_id, next_at)
        raise PermanentJobError(f"unknown widget refresh kind: {kind!r}")
    if WIDGET_CONNECTOR_QUERY is None:
        await service.touch_refresh(widget_id, user_id, next_at)
        raise PermanentJobError("no connector query executor in this build")
    connector_id = str(config.get("connector_id") or "")
    query = str(config.get("query") or "")
    try:
        raw_payload = await WIDGET_CONNECTOR_QUERY(connector_id, query, user_id)
    except PermanentJobError:
        raise
    except Exception as exc:  # noqa: BLE001 - a connector failure retries
        raise RuntimeError(f"connector query failed: {exc}") from exc
    try:
        parsed = merge_a2ui_payload_update(
            row.data_payload,
            raw_payload,
            truncate=True,
        )
    except (ValueError, PydanticValidationError) as exc:
        await service.touch_refresh(widget_id, user_id, next_at)
        raise PermanentJobError(f"refreshed payload is invalid: {exc}") from exc
    await service.apply_refresh(
        widget_id, user_id, parsed.model_dump(), _widget_next_refresh_at(
            row.refresh_interval_minutes
        ),
    )


async def _has_pending_widget_refresh(
    jobs_service: Any, widget_id: UUID
) -> bool:
    """Return True when a pending refresh_widget job already covers this row."""
    seen: list[Any] = []
    is_db_active = False
    is_active = getattr(jobs_service, "_is_db_session_active", None)
    if callable(is_active):
        try:
            is_db_active = bool(is_active())
        except Exception:  # noqa: BLE001 - a failed probe means memory store
            is_db_active = False
    if not is_db_active:
        store = getattr(jobs_service, "_jobs", None)
        if isinstance(store, dict):
            seen = list(store.values())
    else:
        session = getattr(jobs_service, "session", None)
        if session is None:
            return False
        try:
            from sqlalchemy import select

            from src.schemas.system import JobModel

            rows = (
                await session.execute(
                    select(JobModel).where(
                        JobModel.type == "refresh_widget",
                        JobModel.status == "pending",
                    )
                )
            ).scalars().all()
            seen = list(rows)
        except Exception:  # noqa: BLE001 - a failed probe must not stop the sweep
            return False
    for job in seen:
        payload = job.payload if isinstance(job.payload, dict) else {}
        if job.type == "refresh_widget" and payload.get("widget_id") == str(widget_id):
            status = getattr(job, "status", None)
            if status == "pending":
                return True
    return False


async def sweep_due_widget_refreshes(
    session: Any,
    settings: Any,
    limit: int = 50,
) -> int:
    """Enqueue one refresh_widget job per due widget row.

    Rows that already have a pending refresh job are skipped. Returns the
    number of jobs enqueued.
    """
    from src.modules.jobs.repository import JobCreateDTO
    from src.modules.jobs.service import JobsService
    from src.modules.widgets.service import WidgetsService

    jobs_service = JobsService(session=session, settings=settings)
    widgets_service = WidgetsService(session=session, settings=settings)
    due = await widgets_service.claim_due_refresh(limit=limit)
    enqueued = 0
    for row in due:
        if await _has_pending_widget_refresh(jobs_service, row.id):
            continue
        await jobs_service.enqueue(
            JobCreateDTO(
                type="refresh_widget",
                payload={"widget_id": str(row.id), "user_id": str(row.user_id)},
                run_at=row.next_refresh_at,
            )
        )
        enqueued += 1
    return enqueued


async def handle_ambient_proactivity(job: JobDTO, context: JobContext) -> None:
    """Run one scheduled ambient proactivity pass for a user (Home cards only)."""
    from src.modules.jobs.proactivity import run_ambient_proactivity_pass

    payload = _payload(job)
    raw_user_id = payload.get("user_id")
    if not raw_user_id:
        raise PermanentJobError("ambient_proactivity payload has no user_id")
    try:
        user_id = UUID(str(raw_user_id))
    except ValueError as exc:
        raise PermanentJobError(f"invalid user_id {raw_user_id!r}: {exc}") from exc

    llm = context.llm
    if llm is None:
        try:
            llm = get_llm_client(context.settings)
        except Exception:
            llm = None

    from src.integrations.llm.client import LLMProviderError

    try:
        await run_ambient_proactivity_pass(
            user_id=user_id,
            session=context.session,
            settings=context.settings,
            llm=llm,
            force=bool(payload.get("force")),
        )
    except LLMProviderError as exc:
        if not exc.retryable:
            raise PermanentJobError(str(exc)) from exc
        raise

    if getattr(context.settings, "RECOMMENDER_ENABLED", True) and llm is not None:
        try:
            from src.modules.tasks.recommender import TaskRecommenderService

            recommender = TaskRecommenderService(
                session=context.session,
                settings=context.settings,
                llm_client=llm,
            )
            await recommender.generate_recommendations(user_id)
        except Exception as rec_exc:  # noqa: BLE001 - recommender failure must not fail heartbeat
            logger.warning(
                "Scheduled task recommender pass skipped",
                user_id=str(user_id),
                error=str(rec_exc),
            )


async def handle_execute_vigil_task(job: JobDTO, context: JobContext) -> None:
    """Execute one autonomous For Vigil task by creating and driving an isolated run."""
    from src.modules.runs.repository import MessageCreateDTO, RunCreateDTO
    from src.modules.runs.service import RunsService
    from src.modules.tasks.repository import TaskUpdateDTO
    from src.modules.tasks.service import TasksService, compute_next_run_at

    payload = _payload(job)
    raw_task_id = payload.get("task_id")
    raw_user_id = payload.get("user_id")
    if not raw_task_id or not raw_user_id:
        raise PermanentJobError("execute_vigil_task payload requires task_id and user_id")
    try:
        task_id = UUID(str(raw_task_id))
        user_id = UUID(str(raw_user_id))
    except ValueError as exc:
        raise PermanentJobError(f"invalid task/user UUID: {exc}") from exc

    tasks_service = TasksService(session=context.session, settings=context.settings)
    task = await tasks_service.get_owned_task(task_id, user_id)
    if task is None:
        raise PermanentJobError(f"task {task_id} not found")
    if task.assignee != "vigil":
        raise PermanentJobError(f"task {task_id} is not assigned to vigil")

    runs_service = build_runs_service(
        context.session,
        context.settings,
        llm=context.llm,
        sandbox=context.sandbox,
        mcp_host=context.mcp_host,
    )
    prompt = task.instruction or task.title
    if task.done_criteria:
        prompt = f"{prompt}\n\nDone criteria:\n{task.done_criteria}"

    config = await runs_service.get_or_create_default_agent_config()
    run = await runs_service.journal.create_run(RunCreateDTO(config_id=config.id))
    if context.session is not None:
        from src.schemas.runtime import RunModel

        run_row = await context.session.get(RunModel, run.id)
        if run_row is not None:
            run_row.user_id = user_id
            await context.session.flush()

    await runs_service.journal.append_message(
        MessageCreateDTO(run_id=run.id, role="user", content=prompt)
    )
    await tasks_service.update_task(
        task.id,
        user_id,
        TaskUpdateDTO(status="in_progress", last_run_id=run.id),
    )
    if context.session is not None:
        await context.session.commit()

    try:
        await _drive_run(job, context, run.id)
    except Exception:
        await tasks_service.update_task(
            task.id,
            user_id,
            TaskUpdateDTO(status="failed", last_run_id=run.id),
        )
        if context.session is not None:
            await context.session.commit()
        raise

    latest_run = await runs_service.journal.get_run(run.id)
    if latest_run is not None and latest_run.status == "awaiting_approval":
        next_status = "awaiting_approval"
        next_run_at = task.next_run_at
    elif latest_run is not None and latest_run.status == "paused_by_user":
        next_status = "paused"
        next_run_at = task.next_run_at
    elif latest_run is not None and latest_run.status == "failed":
        next_status = "failed"
        next_run_at = task.next_run_at
    elif task.recurrence_rule:
        next_status = "pending"
        next_run_at = compute_next_run_at(task.recurrence_rule)
    else:
        next_status = "completed"
        next_run_at = None

    await tasks_service.update_task(
        task.id,
        user_id,
        TaskUpdateDTO(
            status=next_status,
            last_run_id=run.id,
            next_run_at=next_run_at,
            clear_next_run_at=next_run_at is None,
        ),
    )


async def sweep_due_vigil_tasks(
    session: Any,
    settings: Any,
    limit: int = 25,
) -> int:
    """Enqueue execute_vigil_task jobs for due scheduled For Vigil tasks."""
    if session is None:
        return 0
    from sqlalchemy import select
    from src.modules.jobs.repository import JobCreateDTO
    from src.modules.jobs.service import JobsService
    from src.schemas.system import JobModel
    from src.schemas.tasks import TaskModel

    now = datetime.now(timezone.utc)
    due_rows = (
        await session.execute(
            select(TaskModel)
            .where(
                TaskModel.assignee == "vigil",
                TaskModel.status == "pending",
                TaskModel.next_run_at.is_not(None),
                TaskModel.next_run_at <= now,
            )
            .order_by(TaskModel.next_run_at.asc())
            .limit(limit)
        )
    ).scalars().all()
    if not due_rows:
        return 0

    pending_jobs = (
        await session.execute(
            select(JobModel).where(
                JobModel.type == "execute_vigil_task",
                JobModel.status.in_(("pending", "running")),
            )
        )
    ).scalars().all()
    active_task_ids = {
        str(j.payload.get("task_id"))
        for j in pending_jobs
        if isinstance(j.payload, dict) and j.payload.get("task_id")
    }

    jobs_service = JobsService(session=session, settings=settings)
    enqueued = 0
    for row in due_rows:
        if str(row.id) in active_task_ids:
            continue
        row.status = "in_progress"
        row.updated_at = now
        await jobs_service.enqueue(
            JobCreateDTO(
                type="execute_vigil_task",
                payload={"task_id": str(row.id), "user_id": str(row.user_id)},
            )
        )
        enqueued += 1
    return enqueued


async def _has_pending_ambient_proactivity(
    jobs_service: Any, user_id: UUID
) -> bool:
    """Return True when a pending ambient_proactivity job already exists for this user."""
    seen: list[Any] = []
    is_db_active = False
    is_active = getattr(jobs_service, "_is_db_session_active", None)
    if callable(is_active):
        try:
            is_db_active = bool(is_active())
        except Exception:
            is_db_active = False
    if not is_db_active:
        store = getattr(jobs_service, "_jobs", None)
        if isinstance(store, dict):
            seen = list(store.values())
    else:
        session = getattr(jobs_service, "session", None)
        if session is None:
            return False
        try:
            from sqlalchemy import select
            from src.schemas.system import JobModel

            rows = (
                await session.execute(
                    select(JobModel).where(
                        JobModel.type == "ambient_proactivity",
                        JobModel.status == "pending",
                    )
                )
            ).scalars().all()
            seen = list(rows)
        except Exception:
            return False
    for job in seen:
        payload = job.payload if isinstance(job.payload, dict) else {}
        if (
            job.type == "ambient_proactivity"
            and payload.get("user_id") == str(user_id)
            and getattr(job, "status", None) == "pending"
        ):
            return True
    return False


async def sweep_ambient_proactivity(
    session: Any,
    settings: Any,
    *,
    now: datetime | None = None,
    limit: int = 20,
) -> int:
    """Enqueue one ambient_proactivity job per user outside quiet hours."""
    if not getattr(settings, "AMBIENT_PROACTIVITY_ENABLED", True):
        return 0
    if session is None:
        return 0

    from sqlalchemy import select
    from src.modules.jobs.proactivity import (
        is_within_quiet_hours,
        resolve_user_quiet_hours,
    )
    from src.schemas.identity import UserModel

    try:
        users = (
            await session.execute(select(UserModel).limit(limit))
        ).scalars().all()
    except Exception:
        return 0

    jobs_service = JobsService(session=session, settings=settings)
    enqueued = 0
    for user in users:
        enabled, start_hour, end_hour, tz_name = resolve_user_quiet_hours(
            getattr(user, "settings", None), settings
        )
        if enabled and is_within_quiet_hours(
            now, start_hour=start_hour, end_hour=end_hour, tz_name=tz_name
        ):
            continue
        if await _has_pending_ambient_proactivity(jobs_service, user.id):
            continue
        await jobs_service.enqueue(
            JobCreateDTO(
                type="ambient_proactivity",
                payload={"user_id": str(user.id)},
            )
        )
        enqueued += 1
    return enqueued


JOB_HANDLERS: dict[str, JobHandler] = {
    "resume_run": handle_resume_run,
    "execute_run": handle_execute_run,
    "triage_item": handle_triage_item,
    "index_memory": handle_index_memory,
    "poll_connector": handle_poll_connector,
    "cleanup_sandbox": handle_cleanup_sandbox,
    "reindex_memory": handle_reindex_memory,
    "refresh_widget": handle_refresh_widget,
}
"""The dispatch table. It holds one handler for every type in JOB_TYPE_PRIORITIES."""

EXTRA_JOB_HANDLERS: dict[str, JobHandler] = {
    "discover_mcp_tools": handle_discover_mcp_tools,
    "ambient_proactivity": handle_ambient_proactivity,
    "background_task": handle_background_task,
    "execute_vigil_task": handle_execute_vigil_task,
}

UNWIRED_JOB_TYPES: frozenset[str] = frozenset(
    {"cleanup_sandbox", "reindex_memory"}
)
"""Job types whose handler has no executor in this worker build.

Each handler here raises JobHandlerUnavailableError, so the queue records a
failure and never a success. Remove a type from this set when its executor
lands. The test suite reads this set, so the two cannot drift apart.
"""


def resolve_handler(
    job_type: str, handlers: Mapping[str, JobHandler] | None = None
) -> JobHandler:
    """
    Return the handler for a job type.

    Args:
        job_type: Job type string from the claimed job.
        handlers: Optional table override. Defaults to JOB_HANDLERS.

    Returns:
        The registered handler.

    Raises:
        UnknownJobTypeError: The type has no handler.
    """
    table = JOB_HANDLERS if handlers is None else handlers
    try:
        return table[job_type]
    except KeyError:
        if handlers is None and job_type in EXTRA_JOB_HANDLERS:
            return EXTRA_JOB_HANDLERS[job_type]
        raise UnknownJobTypeError(job_type) from None


async def dispatch_job(
    job: JobDTO,
    context: JobContext,
    handlers: Mapping[str, JobHandler] | None = None,
) -> None:
    """
    Run the handler that the job type selects.

    Args:
        job: The claimed job.
        context: Dependencies for the handler.
        handlers: Optional table override.

    Raises:
        UnknownJobTypeError: The job type has no handler.
    """
    handler = resolve_handler(job.type, handlers)
    await handler(job, context)


async def run_with_heartbeat(
    job: JobDTO,
    handler: JobHandler,
    context: JobContext,
    heartbeat: Callable[[], Awaitable[None]],
    interval_seconds: float = HEARTBEAT_INTERVAL_SECONDS,
) -> None:
    """
    Run one job handler and refresh the job heartbeat while it runs.

    A short handler sends no heartbeat. A handler that runs longer than the
    interval sends one heartbeat per interval, so the reaper never steals the
    job.

    Args:
        job: The claimed job.
        handler: The handler to run.
        context: Dependencies for the handler.
        heartbeat: Coroutine function that refreshes the job heartbeat.
        interval_seconds: Heartbeat interval in seconds.

    Raises:
        Exception: Any error that the handler raises.
    """
    task = asyncio.ensure_future(handler(job, context))
    try:
        while True:
            done, _ = await asyncio.wait({task}, timeout=interval_seconds)
            if done:
                task.result()
                return
            await heartbeat()
    finally:
        if not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


def reap_is_due(
    now_monotonic: float,
    last_reap: float,
    interval_seconds: float = REAP_INTERVAL_SECONDS,
) -> bool:
    """
    Return True when the fixed reaper interval has elapsed.

    The first poll always reaps because last_reap starts at zero, even on a
    freshly booted container whose monotonic uptime is smaller than
    ``interval_seconds``.
    """
    if last_reap <= 0.0:
        return True
    return (now_monotonic - last_reap) >= interval_seconds


async def commit_job_outcome(session: Any | None, log: Any) -> None:
    """Commit the outcome of one job on the session that owns its transaction.

    The stores flush instead of committing, so this is the only commit that
    makes the rows a handler wrote, and the outcome the queue recorded, durable.
    A sessionless context (the dispatch unit tests) has no transaction to commit.

    Raises:
        Exception: The commit failed, so the outcome is not durable and the
            caller must not report the job as done.
    """
    if session is None:
        return
    try:
        await session.commit()
    except Exception as exc:  # noqa: BLE001 - the outcome is not durable; report it
        log.error("Cannot commit the job outcome", error=str(exc))
        raise


async def rollback_failed_job(session: Any | None, log: Any) -> None:
    """Discard the uncommitted writes of a job that raised.

    The stores flush and never commit, so a failed job leaves its writes in the
    open transaction. A retry must start from the last durable checkpoint, not
    from a half-applied run. The steps the loop checkpointed are already
    committed and survive this rollback by design.

    Raises nothing: the job already failed, and a rollback error must not mask
    the error that caused it.
    """
    if session is None:
        return
    try:
        await session.rollback()
    except Exception as exc:  # noqa: BLE001 - must not mask the handler error
        log.error("Cannot roll back the failed job transaction", error=str(exc))


async def process_job(
    job: JobDTO,
    jobs_service: JobsService,
    context: JobContext,
    heartbeat: Callable[[], Awaitable[None]] | None = None,
    handlers: Mapping[str, JobHandler] | None = None,
    logger: Any | None = None,
) -> None:
    """
    Dispatch one claimed job, record the outcome, and commit it.

    An unknown job type and a handler error both go to the failure path. Only a
    handler that returns without an error marks the job completed. A failed job
    rolls back its uncommitted writes before the queue records the outcome, and
    each path ends with exactly one commit on the session that owns the job, so
    a job outcome survives the process that ran it.

    Args:
        job: The claimed job.
        jobs_service: Queue service for the session that holds the lock.
        context: Dependencies for the handler.
        heartbeat: Optional heartbeat coroutine function.
        handlers: Optional table override.
        logger: Optional logger.
    """
    log = logger if logger is not None else get_logger("virgil.worker")

    async def _no_heartbeat() -> None:
        return None

    now = datetime.now(timezone.utc)
    if is_job_expired(job, now):
        ttl_s = job.ttl_seconds or parse_job_ttl(job.payload)[0]
        msg = f"Expired after TTL ({ttl_s}s)" if ttl_s is not None else "Expired after TTL"
        log.warning("Skipping expired job", job_id=str(job.id), job_type=job.type, error=msg)
        await _handle_expired_job(job, context)
        await jobs_service.mark_failed(job.id, error=msg, permanent=True)
        await commit_job_outcome(context.session, log)
        return

    _, expires_at = parse_job_ttl(job.payload)
    expires_at = job.expires_at or expires_at

    try:
        coro = run_with_heartbeat(
            job,
            resolve_handler(job.type, handlers),
            context,
            heartbeat or _no_heartbeat,
        )
        if expires_at is not None:
            remaining = max(0.01, (expires_at - now).total_seconds())
            await asyncio.wait_for(coro, timeout=remaining)
        else:
            await coro
    except TimeoutError:
        ttl_s = job.ttl_seconds or parse_job_ttl(job.payload)[0]
        msg = f"Expired after TTL ({ttl_s}s)" if ttl_s is not None else "Expired after TTL"
        log.warning("Job exceeded TTL", job_id=str(job.id), job_type=job.type, error=msg)
        await rollback_failed_job(context.session, log)
        await _handle_expired_job(job, context)
        await jobs_service.mark_failed(job.id, error=msg, permanent=True)
        await commit_job_outcome(context.session, log)
        return
    except UnknownJobTypeError as err:
        log.error("Unknown job type", job_id=str(job.id), job_type=job.type)
        await rollback_failed_job(context.session, log)
        await jobs_service.mark_failed(job.id, error=str(err), permanent=True)
        await commit_job_outcome(context.session, log)
        return
    except PermanentJobError as err:
        log.error(
            "Job failed permanently",
            job_id=str(job.id),
            job_type=job.type,
            error=str(err),
        )
        # No rollback: writes before a PermanentJobError are deliberate,
        # such as rescheduling the next widget refresh after a poison payload.
        await jobs_service.mark_failed(job.id, error=str(err), permanent=True)
        await commit_job_outcome(context.session, log)
        return
    except Exception as err:
        log.error(
            "Job execution failed",
            job_id=str(job.id),
            job_type=job.type,
            error=str(err),
        )
        await rollback_failed_job(context.session, log)
        await jobs_service.mark_failed(
            job.id, error=str(err), retry_delay_seconds=JOB_RETRY_DELAY_SECONDS
        )
        await commit_job_outcome(context.session, log)
        return

    await jobs_service.mark_completed(job.id)
    await commit_job_outcome(context.session, log)
    log.info("Completed job", job_id=str(job.id), job_type=job.type)


async def sweep_due_connector_polls(
    session: Any,
    settings: Any,
    limit: int = 50,
) -> int:
    """Enqueue one poll_connector job per active Gmail connector account."""
    from src.modules.connectors.service import ConnectorsService

    connectors = ConnectorsService(session=session, settings=settings)
    jobs_service = JobsService(session=session, settings=settings)
    accounts = await connectors.list_active_accounts(connector_id="gmail")
    enqueued = 0
    for account in accounts[:limit]:
        await jobs_service.enqueue(
            JobCreateDTO(
                type="poll_connector",
                payload={"account_id": str(account.id)},
            )
        )
        enqueued += 1
    return enqueued


async def _worker_slot(
    slot_index: int,
    *,
    settings: Settings,
    stop_event: asyncio.Event,
    logger: Any,
) -> None:
    """Single concurrent worker slot claiming and processing jobs safely via SKIP LOCKED."""
    worker_id = f"worker-{os.getpid()}-s{slot_index}-{uuid4().hex[:5]}"
    is_leader = slot_index == 0
    last_reap = 0.0
    last_idle_sweep = 0.0
    last_widget_sweep = 0.0
    last_connector_sweep = 0.0
    last_proactivity_sweep = 0.0
    heartbeats_registered = False

    while not stop_event.is_set():
        now_monotonic = time.monotonic()
        should_reap = is_leader and reap_is_due(now_monotonic, last_reap)
        if should_reap:
            last_reap = now_monotonic
        should_sweep_idle = is_leader and reap_is_due(
            now_monotonic, last_idle_sweep, IDLE_SWEEP_INTERVAL_SECONDS
        )
        if should_sweep_idle:
            last_idle_sweep = now_monotonic
        should_sweep_widgets = is_leader and reap_is_due(
            now_monotonic, last_widget_sweep, WIDGET_SWEEP_INTERVAL_SECONDS
        )
        if should_sweep_widgets:
            last_widget_sweep = now_monotonic
        should_sweep_connectors = is_leader and reap_is_due(
            now_monotonic,
            last_connector_sweep,
            float(getattr(settings, "CONNECTOR_POLL_INTERVAL_SECONDS", CONNECTOR_SWEEP_INTERVAL_SECONDS)),
        )
        if should_sweep_connectors:
            last_connector_sweep = now_monotonic
        should_sweep_proactivity = is_leader and reap_is_due(
            now_monotonic,
            last_proactivity_sweep,
            float(getattr(settings, "AMBIENT_PROACTIVITY_INTERVAL_SECONDS", AMBIENT_PROACTIVITY_INTERVAL_SECONDS)),
        )
        if should_sweep_proactivity:
            last_proactivity_sweep = now_monotonic

        try:
            async for session in get_db_session(settings):
                jobs_service = JobsService(session=session, settings=settings)
                context = JobContext(
                    settings=settings,
                    session=session,
                    llm=get_llm_client(settings=settings),
                )

                # 1. Reap stale locks and expired TTL jobs on the fixed interval.
                if is_leader and not heartbeats_registered:
                    from src.modules.jobs.heartbeat_tick import register_expected_heartbeats

                    await register_expected_heartbeats(session)
                    await commit_job_outcome(session, logger)
                    heartbeats_registered = True

                if should_reap:
                    reaped = await jobs_service.reap_stale(
                        stale_threshold_seconds=STALE_LOCK_THRESHOLD_SECONDS
                    )
                    if reaped > 0:
                        logger.info("Reaped stale job locks", count=reaped)
                    expired_jobs = await jobs_service.reap_expired()
                    if expired_jobs:
                        logger.info("Reaped expired TTL jobs", count=len(expired_jobs))
                        for exp_job in expired_jobs:
                            await _handle_expired_job(exp_job, context)
                        await commit_job_outcome(session, logger)

                # 2. Enqueue the index job of every session that went idle.
                if should_sweep_idle:
                    memory_service = get_memory_service(
                        session=session, settings=settings
                    )
                    idle_jobs = await memory_service.enqueue_idle_session_index_jobs()
                    if idle_jobs:
                        logger.info(
                            "Enqueued idle session index jobs", count=len(idle_jobs)
                        )

                # 2b. Enqueue one refresh job per due widget row + due For Vigil tasks.
                # Scheduled tasks are checked on every wake, because a slow
                # cadence must not delay a task the user set a time for.
                if should_sweep_widgets:
                    from src.modules.jobs.heartbeat_tick import (
                        EXPECTED_SOURCES,
                        record_heartbeat,
                    )

                    vigil_task_jobs = await sweep_due_vigil_tasks(
                        session=session, settings=settings
                    )
                    widget_jobs = 0
                    if settings.WIDGET_REFRESH_ENABLED:
                        widget_jobs = await sweep_due_widget_refreshes(
                            session=session, settings=settings
                        )
                        await record_heartbeat(
                            session,
                            "widget-sweeper",
                            EXPECTED_SOURCES["widget-sweeper"],
                        )
                    if widget_jobs:
                        logger.info(
                            "Enqueued widget refresh jobs", count=widget_jobs
                        )
                    if vigil_task_jobs:
                        logger.info(
                            "Enqueued scheduled For Vigil task jobs",
                            count=vigil_task_jobs,
                        )

                # 2c. Enqueue one poll_connector job per active connector account.
                if should_sweep_connectors:
                    from src.modules.jobs.heartbeat_tick import (
                        EXPECTED_SOURCES,
                        record_heartbeat,
                    )

                    connector_jobs = await sweep_due_connector_polls(
                        session=session, settings=settings
                    )
                    await record_heartbeat(
                        session,
                        "gmail-poller",
                        EXPECTED_SOURCES["gmail-poller"],
                    )
                    if connector_jobs:
                        logger.info(
                            "Enqueued connector poll jobs", count=connector_jobs
                        )

                # 2d. Enqueue one ambient_proactivity job per eligible user outside quiet hours.
                if should_sweep_proactivity:
                    proactivity_jobs = await sweep_ambient_proactivity(
                        session=session, settings=settings
                    )
                    if proactivity_jobs:
                        logger.info(
                            "Enqueued ambient proactivity jobs", count=proactivity_jobs
                        )

                # 3. Claim the next job.
                job = await jobs_service.claim_next_job(worker_id=worker_id)
                if job is None:
                    break

                logger.info(
                    "Claimed job",
                    worker_id=worker_id,
                    job_id=str(job.id),
                    job_type=job.type,
                    priority=job.priority,
                    attempt=job.attempts,
                )

                async def heartbeat() -> None:
                    """Refresh the heartbeat on its own short session."""
                    async for hb_session in get_db_session(settings):
                        await JobsService(
                            session=hb_session, settings=settings
                        ).heartbeat(job.id, worker_id=worker_id)
                        break

                # 4. Dispatch the job and record the outcome.
                await process_job(
                    job,
                    jobs_service,
                    context,
                    heartbeat=heartbeat,
                    logger=logger,
                )
                break
        except Exception as exc:
            logger.error("Worker loop exception", worker_id=worker_id, error=str(exc))

        # Wait before next poll or until stop_event is set
        poll_sleep = min(float(settings.JOB_POLL_INTERVAL_SECONDS), 0.25)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=poll_sleep)
        except asyncio.TimeoutError:
            pass


async def run_worker(
    *,
    stop_event: asyncio.Event | None = None,
    install_signal_handlers: bool = True,
) -> None:
    """Run concurrent background job worker slots."""
    settings = get_settings()
    if install_signal_handlers:
        configure_logging(log_level=settings.LOG_LEVEL, log_format=settings.LOG_FORMAT)
    logger = get_logger("vigil.worker")

    concurrency = max(1, int(getattr(settings, "WORKER_CONCURRENCY", 4) or 4))
    logger.info(
        "Starting Vigil background worker",
        pid=os.getpid(),
        concurrency=concurrency,
        poll_interval=settings.JOB_POLL_INTERVAL_SECONDS,
        heartbeat_interval=HEARTBEAT_INTERVAL_SECONDS,
        reap_interval=REAP_INTERVAL_SECONDS,
    )

    if stop_event is None:
        stop_event = asyncio.Event()

    if install_signal_handlers:
        def handle_signal(sig: int, frame: object) -> None:
            logger.info("Shutdown signal received", signal=sig)
            stop_event.set()

        signal.signal(signal.SIGINT, handle_signal)
        signal.signal(signal.SIGTERM, handle_signal)

    await asyncio.gather(
        *(
            _worker_slot(
                idx,
                settings=settings,
                stop_event=stop_event,
                logger=logger,
            )
            for idx in range(concurrency)
        )
    )

    logger.info("Vigil background worker stopped", pid=os.getpid())


def main() -> None:
    """CLI entrypoint for python -m src.worker."""
    try:
        asyncio.run(run_worker())
    except (KeyboardInterrupt, SystemExit):
        sys.exit(0)


if __name__ == "__main__":
    main()
