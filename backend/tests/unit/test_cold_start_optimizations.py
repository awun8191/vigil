"""Regression tests for single-pass route mounting, lazy app, and lazy tool registry."""
from __future__ import annotations

import importlib
import json
import os
import subprocess
import sys
import types
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute

import src.config.router as router_module
from src.config.settings import Settings
from src.main import create_app

BACKEND_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_ROOT.parent


def _run_fresh_interpreter(code: str) -> subprocess.CompletedProcess[str]:
    env = {key: value for key, value in os.environ.items() if key != "PYTHONPATH"}
    env["APP_ENV"] = "test"
    env["EMBED_WORKER"] = "false"
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=BACKEND_ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )


def test_create_app_single_pass_route_registration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """create_app() must register every API route in a single pass with zero cloning."""
    import fastapi.routing as fastapi_routing

    populate_calls = 0
    clone_calls = 0

    orig_populate = fastapi_routing._populate_api_route_state

    def counted_populate(*args, **kwargs):  # type: ignore[no-untyped-def]
        nonlocal populate_calls
        populate_calls += 1
        return orig_populate(*args, **kwargs)

    monkeypatch.setattr(fastapi_routing, "_populate_api_route_state", counted_populate)

    route_ctx_cls = getattr(fastapi_routing, "_EffectiveRouteContext", None)
    if route_ctx_cls is not None and hasattr(route_ctx_cls, "from_api_route"):
        orig_from_api_route = route_ctx_cls.from_api_route

        @classmethod
        def counted_from_api_route(cls, *args, **kwargs):  # type: ignore[no-untyped-def]
            nonlocal clone_calls
            clone_calls += 1
            return orig_from_api_route.__func__(cls, *args, **kwargs)

        monkeypatch.setattr(route_ctx_cls, "from_api_route", counted_from_api_route)

    app = create_app(Settings())
    api_routes = [route for route in app.routes if isinstance(route, APIRoute)]

    assert clone_calls == 0, f"Expected zero from_api_route clones, got {clone_calls}"
    assert populate_calls == len(api_routes), (
        f"Expected single-pass _populate_api_route_state ({len(api_routes)} calls), got {populate_calls}"
    )


def test_lazy_main_app_does_not_build_on_import() -> None:
    """Importing src.main must not invoke create_app(); accessing src.main.app caches it."""
    probe = """
import json
from fastapi import FastAPI
import src.main

built_on_import = src.main._DEFAULT_APP is not None

missing_raised = False
try:
    _ = src.main.does_not_exist
except AttributeError:
    missing_raised = True

app1 = src.main.app
app2 = src.main.app

print("RESULT " + json.dumps({
    "built_on_import": built_on_import,
    "missing_raised": missing_raised,
    "is_fastapi": isinstance(app1, FastAPI),
    "cached_same_instance": app1 is app2,
    "route_count": len(app1.routes),
}))
"""
    result = _run_fresh_interpreter(probe)
    assert result.returncode == 0, result.stderr

    line = next(l for l in result.stdout.splitlines() if l.startswith("RESULT "))
    payload = json.loads(line.removeprefix("RESULT "))
    assert payload["built_on_import"] is False
    assert payload["missing_raised"] is True
    assert payload["is_fastapi"] is True
    assert payload["cached_same_instance"] is True
    assert payload["route_count"] >= 135


def test_create_app_loads_zero_run_tool_submodules_and_hydrates_lazily() -> None:
    """API startup with EMBED_WORKER=false must not import src.modules.runs.tools.* submodules."""
    probe = """
import json
import sys
import src.main

app = src.main.create_app()
after_create_app = sorted(m for m in sys.modules if m.startswith("src.modules.runs.tools."))

from src.modules.runs.tools import (
    TOOLS,
    TOOL_COUNT,
    Tool,
    ToolContext,
    ToolResult,
    get_tool,
    openai_tool_declarations,
)
after_tools_import = sorted(m for m in sys.modules if m.startswith("src.modules.runs.tools."))

read_only = False
try:
    TOOLS["injected"] = None  # type: ignore[index]
except TypeError:
    read_only = True

after_readonly_check = sorted(m for m in sys.modules if m.startswith("src.modules.runs.tools."))

read_tool = get_tool("read")
via_mapping = TOOLS["read"]
after_hydrate = sorted(m for m in sys.modules if m.startswith("src.modules.runs.tools."))
hydrated_count = len(TOOLS)

print("RESULT " + json.dumps({
    "after_create_app": after_create_app,
    "after_tools_import": after_tools_import,
    "after_readonly_check": after_readonly_check,
    "read_only": read_only,
    "read_name": read_tool.name,
    "same_tool": read_tool is via_mapping,
    "hydrated_count": hydrated_count,
    "tool_count": TOOL_COUNT,
    "hydrated_module_count": len(after_hydrate),
    "exports_present": all(x is not None for x in (Tool, ToolContext, ToolResult, openai_tool_declarations)),
}))
"""
    result = _run_fresh_interpreter(probe)
    assert result.returncode == 0, result.stderr

    line = next(l for l in result.stdout.splitlines() if l.startswith("RESULT "))
    payload = json.loads(line.removeprefix("RESULT "))
    assert payload["after_create_app"] == []
    assert payload["after_tools_import"] == []
    assert payload["after_readonly_check"] == []
    assert payload["read_only"] is True
    assert payload["read_name"] == "read"
    assert payload["same_tool"] is True
    assert payload["hydrated_count"] == payload["tool_count"] == 34
    assert payload["hydrated_module_count"] == 13
    assert payload["exports_present"] is True


def test_mount_api_routes_raises_on_missing_module(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """mount_api_routes preserves fail-fast RouterMountError on module import failure."""
    real_import_module = importlib.import_module

    def fake_import_module(name: str, package: str | None = None) -> object:
        if name == "src.modules.runs.router":
            raise ImportError("simulated missing router")
        return real_import_module(name, package)

    monkeypatch.setattr(
        router_module, "importlib", types.SimpleNamespace(import_module=fake_import_module)
    )

    with pytest.raises(router_module.RouterMountError):
        router_module.mount_api_routes(FastAPI(), Settings())


def test_mount_api_routes_raises_on_missing_factory(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """mount_api_routes preserves fail-fast RouterMountError when a router factory is missing."""
    real_import_module = importlib.import_module

    def fake_import_module(name: str, package: str | None = None) -> object:
        if name == "src.modules.jobs.router":
            return types.ModuleType(name)
        return real_import_module(name, package)

    monkeypatch.setattr(
        router_module, "importlib", types.SimpleNamespace(import_module=fake_import_module)
    )

    with pytest.raises(router_module.RouterMountError):
        router_module.mount_api_routes(FastAPI(), Settings())


def test_mount_api_routes_matches_create_api_router_openapi() -> None:
    """Direct mounting and create_api_router must produce identical OpenAPI schemas."""
    settings = Settings()
    direct_app = FastAPI(title="ContractCheck", version="0.1.0")
    router_module.mount_api_routes(direct_app, settings)

    router_app = FastAPI(title="ContractCheck", version="0.1.0")
    router_app.include_router(router_module.create_api_router(settings))

    assert direct_app.openapi() == router_app.openapi()


def test_deployment_entrypoints_use_create_app_factory() -> None:
    """Dockerfile and Modal ASGI entrypoint must invoke create_app directly."""
    dockerfile = (BACKEND_ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert "uvicorn --factory src.main:create_app" in dockerfile

    modal_app = (REPO_ROOT / "deploy" / "modal_app.py").read_text(encoding="utf-8")
    assert "from src.main import create_app" in modal_app
    assert "return create_app()" in modal_app
