"""Root API router factory and single-pass route mounter under /api/v1 prefix."""
from __future__ import annotations

import importlib
import logging
from collections.abc import Callable, Sequence
from enum import Enum
from typing import Any

from fastapi import APIRouter, FastAPI

from src.config.settings import Settings

logger = logging.getLogger("vigil.router")


class RouterMountError(RuntimeError):
    """Raised when a listed module router cannot be imported or built.

    The factory fails at startup on purpose. A silent skip removes a module API
    without a message. That defect is not easy to see. The tests stay green in a
    different import sequence.
    """


class _PrefixedRouteRegistrar:
    """Prefix-and-tag-binding registrar backed directly by target.add_api_route.

    Registers routes onto a FastAPI app or APIRouter in a single pass without
    creating intermediate APIRouter instances or cloning routes via
    ``APIRoute.from_api_route``.
    """

    __slots__ = ("_target", "prefix", "tags")

    def __init__(
        self,
        target: FastAPI | APIRouter,
        *,
        prefix: str = "",
        tags: Sequence[str | Enum] | None = None,
    ) -> None:
        self._target = target
        self.prefix = prefix
        self.tags: list[str | Enum] = list(tags) if tags else []

    def bind(
        self,
        *,
        prefix: str = "",
        tags: Sequence[str | Enum] | None = None,
    ) -> _PrefixedRouteRegistrar:
        """Return a child registrar combining this registrar's prefix and tags."""
        combined_tags: list[str | Enum] = [*self.tags, *(tags or ())]
        return _PrefixedRouteRegistrar(
            self._target,
            prefix=f"{self.prefix}{prefix}",
            tags=combined_tags,
        )

    def add_api_route(
        self,
        path: str,
        endpoint: Callable[..., Any],
        *,
        tags: Sequence[str | Enum] | None = None,
        **kwargs: Any,
    ) -> None:
        combined_tags: list[str | Enum] | None = [*self.tags, *(tags or ())]
        if not combined_tags:
            combined_tags = None
        self._target.add_api_route(
            f"{self.prefix}{path}",
            endpoint,
            tags=combined_tags,
            **kwargs,
        )

    def api_route(
        self,
        path: str,
        *,
        methods: list[str] | None = None,
        **kwargs: Any,
    ) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
            self.add_api_route(path, func, methods=methods, **kwargs)
            return func

        return decorator

    def get(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["GET"], **kwargs)

    def post(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["POST"], **kwargs)

    def put(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["PUT"], **kwargs)

    def patch(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["PATCH"], **kwargs)

    def delete(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["DELETE"], **kwargs)

    def options(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["OPTIONS"], **kwargs)

    def head(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["HEAD"], **kwargs)

    def trace(self, path: str, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        return self.api_route(path, methods=["TRACE"], **kwargs)


def resolve_router(
    target: FastAPI | APIRouter | _PrefixedRouteRegistrar | None,
    *,
    prefix: str,
    tags: Sequence[str | Enum] | None = None,
) -> Any:
    """Return a standalone APIRouter when target is None, else a bound registrar."""
    if target is None:
        return APIRouter(prefix=prefix, tags=list(tags) if tags else None)
    if isinstance(target, _PrefixedRouteRegistrar):
        return target.bind(prefix=prefix, tags=tags)
    return _PrefixedRouteRegistrar(target, prefix=prefix, tags=tags)


# Mapping of module names to their factory function names
MODULE_FACTORIES: list[tuple[str, str]] = [
    ("health", "build_health_router"),
    ("auth", "build_auth_router"),
    ("cards", "build_cards_router"),
    ("triage", "build_triage_router"),
    ("runs", "build_runs_router"),
    ("approvals", "build_approvals_router"),
    ("chat", "build_chat_router"),
    ("artifacts", "build_artifacts_router"),
    ("memory", "build_memory_router"),
    ("compaction", "build_compaction_router"),
    ("skills", "build_skills_router"),
    ("pricing", "build_pricing_router"),
    ("connectors", "build_connectors_router"),
    ("settings", "build_settings_router"),
    ("audit", "build_audit_router"),
    ("jobs", "build_jobs_router"),
    ("voice", "build_voice_router"),
    ("projects", "build_projects_router"),
    ("tasks", "build_tasks_router"),
    ("errata", "build_errata_router"),
    ("widgets", "build_widgets_router"),
    ("ingress", "build_ingress_router"),
]


def _load_module_builders() -> list[tuple[str, str, Callable[..., Any]]]:
    """Import and validate every domain module router builder, failing fast."""
    builders: list[tuple[str, str, Callable[..., Any]]] = []
    for module_name, factory_name in MODULE_FACTORIES:
        module_path = f"src.modules.{module_name}.router"
        try:
            mod = importlib.import_module(module_path)
        except ImportError as exc:
            logger.error("Module router import failed: %s (%s)", module_path, exc, exc_info=True)
            raise RouterMountError(
                f"Cannot import router module {module_path}: {exc}"
            ) from exc

        builder: Callable[..., Any] | None = getattr(mod, factory_name, None)
        if builder is None or not callable(builder):
            logger.error("Router factory %s is missing from %s", factory_name, module_path)
            raise RouterMountError(
                f"Module {module_path} has no callable factory {factory_name}"
            )
        builders.append((module_name, module_path, builder))
    return builders


def mount_api_routes(app: FastAPI, settings: Settings) -> None:
    """Register all 22 domain modules directly onto ``app`` in a single pass.

    Avoids intermediate ``APIRouter`` nesting and ``APIRoute.from_api_route``
    cloning while preserving exact paths, tags, dependencies, and startup
    ``RouterMountError`` validation.
    """
    registrar = _PrefixedRouteRegistrar(app, prefix=settings.API_V1_PREFIX)
    for module_name, module_path, builder in _load_module_builders():
        builder(settings, target=registrar)
        logger.debug("Mounted %s routes directly from %s", module_name, module_path)


def create_api_router(settings: Settings) -> APIRouter:
    """
    Root API router factory aggregating all 22 domain module router builders.
    Enforces dynamic configuration binding and prevents global router state leaks.

    A missing module router is a startup error. The factory never skips a
    listed module.

    Args:
        settings: Application Settings instance.

    Returns:
        APIRouter with prefix set to settings.API_V1_PREFIX and all 22 sub-routers mounted.

    Raises:
        RouterMountError: If a module router cannot be imported or has no factory.
    """
    api_router = APIRouter(prefix=settings.API_V1_PREFIX)
    for module_name, module_path, builder in _load_module_builders():
        builder(settings, target=api_router)
        logger.debug("Mounted %s router from %s", module_name, module_path)

    return api_router
