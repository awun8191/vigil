"""Unit tests for upstream LLM error translation, run failure recording, and permanent job handling."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from uuid import uuid4

import httpx
import pytest

from src.config.settings import Settings
from src.integrations.llm.client import LLMClient, LLMProviderError
from src.modules.jobs.repository import JobDTO
from src.modules.runs.repository import RunCreateDTO
from src.modules.runs.service import RunsService
from src.worker import JobContext, PermanentJobError, handle_ambient_proactivity
from tests.unit.test_stream_delta_steps import (
    FakeToolExecutor,
    InMemoryRunJournal,
    RecordingObserver,
    agent_config,
)


def _mock_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def _live_settings() -> Settings:
    return Settings(
        APP_ENV="development",
        FAST_LLM_API_KEY="sk-fast",
        FAST_LLM_BASE_URL="https://api.meta.ai/v1",
        FAST_LLM_MODEL="llama-4",
        REASONING_LLM_API_KEY="sk-reasoning",
        REASONING_LLM_BASE_URL="https://api.meta.ai/v1",
        REASONING_LLM_MODEL="llama-4",
    )


@pytest.mark.asyncio
async def test_llm_client_translates_402_as_non_retryable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            402,
            json={"error": {"message": "Insufficient credits"}},
        )

    client = LLMClient(_live_settings(), client=_mock_client(handler))
    with pytest.raises(LLMProviderError) as exc_info:
        await client.complete([{"role": "user", "content": "hi"}], tier="reasoning")

    err = exc_info.value
    assert err.status_code == 402
    assert err.retryable is False
    assert err.code == "LLM_PAYMENT_REQUIRED"
    assert "402" in str(err)
    assert "Insufficient credits" in str(err)


@pytest.mark.asyncio
async def test_llm_client_stream_translates_402_and_429() -> None:
    def handler_402(request: httpx.Request) -> httpx.Response:
        return httpx.Response(402, content=json.dumps({"message": "Billing required"}))

    client = LLMClient(_live_settings(), client=_mock_client(handler_402))
    with pytest.raises(LLMProviderError) as exc_info:
        async for _ in client.stream_complete([{"role": "user", "content": "hi"}]):
            pass

    assert exc_info.value.status_code == 402
    assert exc_info.value.retryable is False
    assert exc_info.value.code == "LLM_PAYMENT_REQUIRED"

    def handler_429(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"error": {"message": "Rate limited"}})

    client_429 = LLMClient(_live_settings(), client=_mock_client(handler_429))
    with pytest.raises(LLMProviderError) as exc_429:
        async for _ in client_429.stream_complete([{"role": "user", "content": "hi"}]):
            pass

    assert exc_429.value.status_code == 429
    assert exc_429.value.retryable is True
    assert exc_429.value.code == "LLM_RATE_LIMITED"


@pytest.mark.asyncio
async def test_llm_client_translates_timeout_as_retryable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    client = LLMClient(_live_settings(), client=_mock_client(handler))
    with pytest.raises(LLMProviderError) as exc_info:
        await client.complete([{"role": "user", "content": "hi"}])

    assert exc_info.value.retryable is True
    assert exc_info.value.code == "LLM_TIMEOUT"


@pytest.mark.asyncio
async def test_runs_service_process_marks_run_failed_on_llm_provider_error() -> None:
    class PaymentFailingModel:
        async def stream_complete(self, *args, **kwargs):
            raise LLMProviderError(
                "Model provider billing or credit limit reached (HTTP 402) for api.meta.ai.",
                status_code=402,
                retryable=False,
                code="LLM_PAYMENT_REQUIRED",
            )
            yield  # pragma: no cover

    journal = InMemoryRunJournal()
    config = agent_config()
    await journal.save_config(config)
    service = RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        llm=PaymentFailingModel(),
        tools=FakeToolExecutor(),
        journal=journal,
    )
    run = await service.create_run(RunCreateDTO(config_id=config.id))

    with pytest.raises(LLMProviderError):
        await service.process(run.id, observer=RecordingObserver())

    updated = await journal.get_run(run.id)
    assert updated is not None
    assert updated.status == "failed"

    steps = await journal.list_steps(run.id)
    failed_steps = [s for s in steps if s.event_type == "run_failed"]
    assert len(failed_steps) == 1
    payload = failed_steps[0].payload
    assert payload["code"] == "LLM_PAYMENT_REQUIRED"
    assert payload["status_code"] == 402
    assert payload["retryable"] is False
    assert "402" in payload["message"]


@pytest.mark.asyncio
async def test_ambient_proactivity_402_raises_permanent_job_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_pass(**kwargs):
        raise LLMProviderError(
            "Payment required",
            status_code=402,
            retryable=False,
            code="LLM_PAYMENT_REQUIRED",
        )

    monkeypatch.setattr(
        "src.modules.jobs.proactivity.run_ambient_proactivity_pass",
        fake_pass,
    )

    now = datetime.now(timezone.utc)
    job = JobDTO(
        id=uuid4(),
        type="ambient_proactivity",
        payload={"user_id": str(uuid4())},
        run_at=now,
        attempts=1,
        max_attempts=5,
        status="locked",
        locked_by="worker-test",
        locked_at=now,
        last_error=None,
        created_at=now,
        updated_at=now,
        priority=0,
        heartbeat_at=None,
    )
    ctx = JobContext(settings=Settings(APP_ENV="test"), session=None, llm=object())

    with pytest.raises(PermanentJobError):
        await handle_ambient_proactivity(job, ctx)
