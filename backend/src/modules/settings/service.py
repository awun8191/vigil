"""Settings service implementing user preferences and structured audit trail."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, ClassVar
from uuid import UUID, uuid4
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.modules.audit.repository import AuditRepository
from src.modules.audit.service import (
    ACTION_SETTINGS_CHANGE,
    AuditService,
    record_event,
)
from src.modules.settings.data import MonthlySpendResponse, SystemLimitsResponse
from src.modules.settings.repository import (
    AuditLogCreateDTO,
    AuditLogDTO,
    UserSettingsDTO,
)


class SettingsService:
    """
    Settings and audit trail service satisfying SettingsRepository via duck typing.
    Constructor injection of session and settings.
    """

    _user_settings: ClassVar[dict[UUID, UserSettingsDTO]] = {}
    _audit_logs: ClassVar[list[AuditLogDTO]] = []

    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        audit: AuditRepository | None = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self.audit = audit or AuditService(session=session, settings=settings)

    def _default_sandbox_internet(self) -> bool:
        return bool(getattr(self.settings, "SANDBOX_INTERNET_ENABLED", False))

    def _default_int_pref(self, attr: str, fallback: int) -> int:
        try:
            return int(getattr(self.settings, attr, fallback))
        except (TypeError, ValueError):
            return fallback

    def _runtime_int_defaults(self) -> dict[str, int]:
        return {
            "main_agent_max_iterations": self._default_int_pref("MAIN_AGENT_MAX_ITERATIONS", 40),
            "subagent_max_iterations": self._default_int_pref("SUBAGENT_MAX_ITERATIONS", 15),
            "background_task_ttl_seconds": self._default_int_pref("BACKGROUND_TASK_TTL_SECONDS", 1800),
            "subagent_ttl_seconds": self._default_int_pref("SUBAGENT_TTL_SECONDS", 900),
        }

    @staticmethod
    def _normalize_reasoning_effort(raw: Any, fallback: str = "medium") -> str:
        val = str(raw or "").strip().lower()
        return val if val in ("low", "medium", "high") else fallback

    def _default_reasoning_efforts(self) -> tuple[str, str]:
        env_main = self._normalize_reasoning_effort(
            getattr(self.settings, "REASONING_LLM_EFFORT", "")
            or getattr(self.settings, "MAIN_AGENT_REASONING_EFFORT", "medium"),
            fallback="medium",
        )
        env_sub = self._normalize_reasoning_effort(
            getattr(self.settings, "SUBAGENT_REASONING_EFFORT", "medium"),
            fallback="medium",
        )
        return env_main, env_sub

    async def _read_runtime_prefs(self, user_id: UUID) -> dict[str, Any]:
        """Read persisted browser, sandbox, loop-limit, reasoning, and TTL prefs from KeyVaultService."""
        int_defaults = self._runtime_int_defaults()
        default_main_effort, default_sub_effort = self._default_reasoning_efforts()
        defaults: dict[str, Any] = {
            "driver": "auto",
            "disabled": [],
            "sandbox_internet_enabled": self._default_sandbox_internet(),
            "preferred_model_provider": "",
            "preferred_model_id": "",
            "main_agent_reasoning_effort": default_main_effort,
            "subagent_reasoning_effort": default_sub_effort,
            "recommender_enabled": bool(getattr(self.settings, "RECOMMENDER_ENABLED", True)),
            "recommender_model": str(getattr(self.settings, "RECOMMENDER_LLM_MODEL", "") or ""),
            "recommender_effort": str(getattr(self.settings, "RECOMMENDER_LLM_EFFORT", "low") or "low"),
            "blocker_escalation_mode": str(
                getattr(self.settings, "BLOCKER_ESCALATION_MODE", "dry-run") or "dry-run"
            ),
            **int_defaults,
        }
        if self.session is None:
            return defaults
        try:
            from src.modules.settings.vault import KeyVaultService

            vault = KeyVaultService(session=self.session, settings=self.settings)
            driver = (await vault.get_secret(user_id, "BROWSER_DRIVER")) or "auto"
            raw_disabled = (await vault.get_secret(user_id, "DISABLED_BROWSER_DRIVERS")) or ""
            disabled = [d.strip() for d in raw_disabled.split(",") if d.strip()]
            raw_internet = await vault.get_secret(user_id, "SANDBOX_INTERNET_ENABLED")
            if raw_internet is not None:
                defaults["sandbox_internet_enabled"] = (
                    raw_internet.strip().lower() in ("1", "true", "yes", "on")
                )
            defaults["driver"] = driver
            defaults["disabled"] = disabled

            key_map = {
                "main_agent_max_iterations": ("MAIN_AGENT_MAX_ITERATIONS", 1, 200),
                "subagent_max_iterations": ("SUBAGENT_MAX_ITERATIONS", 1, 100),
                "background_task_ttl_seconds": ("BACKGROUND_TASK_TTL_SECONDS", 30, 86400),
                "subagent_ttl_seconds": ("SUBAGENT_TTL_SECONDS", 30, 86400),
            }
            for field_name, (vault_key, lo, hi) in key_map.items():
                raw_val = await vault.get_secret(user_id, vault_key)
                if raw_val is not None:
                    try:
                        parsed = int(raw_val.strip())
                        if lo <= parsed <= hi:
                            defaults[field_name] = parsed
                    except ValueError:
                        pass
            pref_prov = (await vault.get_secret(user_id, "PREFERRED_MODEL_PROVIDER")) or ""
            pref_model = (await vault.get_secret(user_id, "PREFERRED_MODEL_ID")) or ""
            if (not pref_prov or not pref_model) and self.session is not None:
                from sqlalchemy import select
                from src.schemas.identity import UserModel
                from src.schemas.providers import LLMModel, ProviderModel

                row = (
                    await self.session.execute(
                        select(ProviderModel.slug, LLMModel.model_tag)
                        .select_from(UserModel)
                        .join(LLMModel, UserModel.selected_model_id == LLMModel.id)
                        .join(ProviderModel, LLMModel.provider_id == ProviderModel.id)
                        .where(UserModel.id == user_id)
                    )
                ).first()
                if row is not None:
                    pref_prov = pref_prov or str(row[0] or "")
                    pref_model = pref_model or str(row[1] or "")
            defaults["preferred_model_provider"] = pref_prov.strip().lower()
            defaults["preferred_model_id"] = pref_model.strip()
            raw_main_effort = await vault.get_secret(user_id, "MAIN_AGENT_REASONING_EFFORT")
            if raw_main_effort is not None:
                defaults["main_agent_reasoning_effort"] = self._normalize_reasoning_effort(
                    raw_main_effort, fallback=default_main_effort
                )
            raw_sub_effort = await vault.get_secret(user_id, "SUBAGENT_REASONING_EFFORT")
            if raw_sub_effort is not None:
                defaults["subagent_reasoning_effort"] = self._normalize_reasoning_effort(
                    raw_sub_effort, fallback=default_sub_effort
                )
            raw_rec_enabled = await vault.get_secret(user_id, "RECOMMENDER_ENABLED")
            if raw_rec_enabled is not None:
                defaults["recommender_enabled"] = (
                    raw_rec_enabled.strip().lower() in ("1", "true", "yes", "on")
                )
            raw_rec_model = await vault.get_secret(user_id, "RECOMMENDER_LLM_MODEL")
            if raw_rec_model is not None:
                defaults["recommender_model"] = raw_rec_model.strip()
            raw_rec_effort = await vault.get_secret(user_id, "RECOMMENDER_LLM_EFFORT")
            if raw_rec_effort is not None:
                defaults["recommender_effort"] = self._normalize_reasoning_effort(
                    raw_rec_effort, fallback="low"
                )
            raw_escalation = await vault.get_secret(user_id, "BLOCKER_ESCALATION_MODE")
            if raw_escalation is not None and raw_escalation.strip().lower() in ("dry-run", "live"):
                defaults["blocker_escalation_mode"] = raw_escalation.strip().lower()
            return defaults
        except Exception:  # noqa: BLE001
            return defaults

    async def _write_runtime_prefs(
        self,
        user_id: UUID,
        settings_patch: dict[str, Any],
    ) -> None:
        """Persist runtime preferences into KeyVaultService so worker & API share them."""
        if self.session is None:
            return
        try:
            from src.modules.settings.vault import KeyVaultService

            vault = KeyVaultService(session=self.session, settings=self.settings)
            if "default_browser_driver" in settings_patch:
                await vault.set_secret(
                    user_id, "BROWSER_DRIVER", str(settings_patch["default_browser_driver"])
                )
            if "disabled_browser_drivers" in settings_patch:
                disabled = list(settings_patch["disabled_browser_drivers"])
                await vault.set_secret(
                    user_id, "DISABLED_BROWSER_DRIVERS", ",".join(sorted(set(disabled)))
                )
            if "sandbox_internet_enabled" in settings_patch:
                await vault.set_secret(
                    user_id,
                    "SANDBOX_INTERNET_ENABLED",
                    "true" if settings_patch["sandbox_internet_enabled"] else "false",
                )
            int_key_map = {
                "main_agent_max_iterations": "MAIN_AGENT_MAX_ITERATIONS",
                "subagent_max_iterations": "SUBAGENT_MAX_ITERATIONS",
                "background_task_ttl_seconds": "BACKGROUND_TASK_TTL_SECONDS",
                "subagent_ttl_seconds": "SUBAGENT_TTL_SECONDS",
            }
            for field_name, vault_key in int_key_map.items():
                if field_name in settings_patch and settings_patch[field_name] is not None:
                    await vault.set_secret(
                        user_id, vault_key, str(int(settings_patch[field_name]))
                    )
            if "preferred_model_provider" in settings_patch and settings_patch["preferred_model_provider"] is not None:
                await vault.set_secret(
                    user_id,
                    "PREFERRED_MODEL_PROVIDER",
                    str(settings_patch["preferred_model_provider"]).strip().lower(),
                )
            if "preferred_model_id" in settings_patch and settings_patch["preferred_model_id"] is not None:
                await vault.set_secret(
                    user_id,
                    "PREFERRED_MODEL_ID",
                    str(settings_patch["preferred_model_id"]).strip(),
                )
            if (
                "main_agent_reasoning_effort" in settings_patch
                and settings_patch["main_agent_reasoning_effort"] is not None
            ):
                await vault.set_secret(
                    user_id,
                    "MAIN_AGENT_REASONING_EFFORT",
                    self._normalize_reasoning_effort(
                        settings_patch["main_agent_reasoning_effort"]
                    ),
                )
            if (
                "subagent_reasoning_effort" in settings_patch
                and settings_patch["subagent_reasoning_effort"] is not None
            ):
                await vault.set_secret(
                    user_id,
                    "SUBAGENT_REASONING_EFFORT",
                    self._normalize_reasoning_effort(
                        settings_patch["subagent_reasoning_effort"]
                    ),
                )
            if "recommender_enabled" in settings_patch and settings_patch["recommender_enabled"] is not None:
                await vault.set_secret(
                    user_id,
                    "RECOMMENDER_ENABLED",
                    "true" if settings_patch["recommender_enabled"] else "false",
                )
            if "recommender_model" in settings_patch and settings_patch["recommender_model"] is not None:
                await vault.set_secret(
                    user_id,
                    "RECOMMENDER_LLM_MODEL",
                    str(settings_patch["recommender_model"]).strip(),
                )
            if "recommender_effort" in settings_patch and settings_patch["recommender_effort"] is not None:
                await vault.set_secret(
                    user_id,
                    "RECOMMENDER_LLM_EFFORT",
                    self._normalize_reasoning_effort(settings_patch["recommender_effort"], fallback="low"),
                )
            if (
                "blocker_escalation_mode" in settings_patch
                and settings_patch["blocker_escalation_mode"] is not None
            ):
                mode_val = str(settings_patch["blocker_escalation_mode"]).strip().lower()
                if mode_val in ("dry-run", "live"):
                    await vault.set_secret(user_id, "BLOCKER_ESCALATION_MODE", mode_val)
            if (
                "preferred_model_provider" in settings_patch
                or "preferred_model_id" in settings_patch
            ):
                from src.integrations.llm.providers import sync_user_selected_model

                prov = str(settings_patch.get("preferred_model_provider") or "").strip().lower()
                mod = str(settings_patch.get("preferred_model_id") or "").strip()
                if prov and mod:
                    await sync_user_selected_model(self.session, user_id, prov, mod)
        except Exception:  # noqa: BLE001
            pass

    async def get_user_settings(self, user_id: UUID) -> UserSettingsDTO | None:
        if user_id in self._user_settings:
            cached = self._user_settings[user_id]
            if self.session is not None:
                prefs = await self._read_runtime_prefs(user_id)
                return UserSettingsDTO(
                    user_id=cached.user_id,
                    spending_cap_usd_monthly=cached.spending_cap_usd_monthly,
                    polling_interval_seconds=cached.polling_interval_seconds,
                    approval_defaults=cached.approval_defaults,
                    preferred_model_tier=cached.preferred_model_tier,
                    default_browser_driver=prefs["driver"],
                    disabled_browser_drivers=prefs["disabled"],
                    sandbox_internet_enabled=prefs["sandbox_internet_enabled"],
                    main_agent_max_iterations=prefs["main_agent_max_iterations"],
                    subagent_max_iterations=prefs["subagent_max_iterations"],
                    main_agent_reasoning_effort=prefs["main_agent_reasoning_effort"],
                    subagent_reasoning_effort=prefs["subagent_reasoning_effort"],
                    background_task_ttl_seconds=prefs["background_task_ttl_seconds"],
                    subagent_ttl_seconds=prefs["subagent_ttl_seconds"],
                    preferred_model_provider=prefs["preferred_model_provider"],
                    preferred_model_id=prefs["preferred_model_id"],
                    recommender_enabled=prefs["recommender_enabled"],
                    recommender_model=prefs["recommender_model"],
                    recommender_effort=prefs["recommender_effort"],
                    blocker_escalation_mode=prefs["blocker_escalation_mode"],
                )
            return cached
        prefs = await self._read_runtime_prefs(user_id)
        default = UserSettingsDTO(
            user_id=user_id,
            spending_cap_usd_monthly=50.0,
            polling_interval_seconds=300,
            approval_defaults={"read": "auto", "external": "ask"},
            preferred_model_tier="reasoning",
            default_browser_driver=prefs["driver"],
            disabled_browser_drivers=prefs["disabled"],
            sandbox_internet_enabled=prefs["sandbox_internet_enabled"],
            main_agent_max_iterations=prefs["main_agent_max_iterations"],
            subagent_max_iterations=prefs["subagent_max_iterations"],
            main_agent_reasoning_effort=prefs["main_agent_reasoning_effort"],
            subagent_reasoning_effort=prefs["subagent_reasoning_effort"],
            background_task_ttl_seconds=prefs["background_task_ttl_seconds"],
            subagent_ttl_seconds=prefs["subagent_ttl_seconds"],
            preferred_model_provider=prefs["preferred_model_provider"],
            preferred_model_id=prefs["preferred_model_id"],
            recommender_enabled=prefs["recommender_enabled"],
            recommender_model=prefs["recommender_model"],
            recommender_effort=prefs["recommender_effort"],
            blocker_escalation_mode=prefs["blocker_escalation_mode"],
        )
        self._user_settings[user_id] = default
        return default

    async def update_user_settings(self, user_id: UUID, settings: dict[str, Any]) -> UserSettingsDTO:
        existing = await self.get_user_settings(user_id)
        defaults = self._runtime_int_defaults()
        current_spending = existing.spending_cap_usd_monthly if existing else 50.0
        current_polling = existing.polling_interval_seconds if existing else 300
        current_approvals = existing.approval_defaults if existing else {"read": "auto", "external": "ask"}
        current_tier = existing.preferred_model_tier if existing else "reasoning"
        current_driver = existing.default_browser_driver if existing else "auto"
        current_disabled = list(existing.disabled_browser_drivers) if existing else []
        current_internet = (
            existing.sandbox_internet_enabled if existing else self._default_sandbox_internet()
        )
        current_main_iter = (
            existing.main_agent_max_iterations if existing else defaults["main_agent_max_iterations"]
        )
        current_sub_iter = (
            existing.subagent_max_iterations if existing else defaults["subagent_max_iterations"]
        )
        default_main_effort, default_sub_effort = self._default_reasoning_efforts()
        current_main_effort = (
            existing.main_agent_reasoning_effort if existing else default_main_effort
        )
        current_sub_effort = (
            existing.subagent_reasoning_effort if existing else default_sub_effort
        )
        current_bg_ttl = (
            existing.background_task_ttl_seconds
            if existing
            else defaults["background_task_ttl_seconds"]
        )
        current_sub_ttl = (
            existing.subagent_ttl_seconds if existing else defaults["subagent_ttl_seconds"]
        )
        current_model_provider = (
            existing.preferred_model_provider if existing else ""
        )
        current_model_id = (
            existing.preferred_model_id if existing else ""
        )
        current_rec_enabled = (
            existing.recommender_enabled
            if existing
            else bool(getattr(self.settings, "RECOMMENDER_ENABLED", True))
        )
        current_rec_model = (
            existing.recommender_model
            if existing
            else str(getattr(self.settings, "RECOMMENDER_LLM_MODEL", "") or "")
        )
        current_rec_effort = (
            existing.recommender_effort
            if existing
            else str(getattr(self.settings, "RECOMMENDER_LLM_EFFORT", "low") or "low")
        )
        current_escalation_mode = (
            existing.blocker_escalation_mode
            if existing
            else str(getattr(self.settings, "BLOCKER_ESCALATION_MODE", "dry-run") or "dry-run")
        )

        next_provider = str(
            settings.get("preferred_model_provider", current_model_provider) or ""
        ).strip().lower()
        next_model = str(
            settings.get("preferred_model_id", current_model_id) or ""
        ).strip()
        if (
            "preferred_model_provider" in settings
            and "preferred_model_id" not in settings
            and next_provider != current_model_provider
        ):
            from src.integrations.llm.providers import get_provider_spec

            spec = get_provider_spec(next_provider)
            if spec is not None:
                next_model = spec.default_model_id

        updated = UserSettingsDTO(
            user_id=user_id,
            spending_cap_usd_monthly=settings.get("spending_cap_usd_monthly", current_spending),
            polling_interval_seconds=settings.get("polling_interval_seconds", current_polling),
            approval_defaults=settings.get("approval_defaults", current_approvals),
            preferred_model_tier=settings.get("preferred_model_tier", current_tier),
            default_browser_driver=str(settings.get("default_browser_driver", current_driver)),
            disabled_browser_drivers=list(settings.get("disabled_browser_drivers", current_disabled)),
            sandbox_internet_enabled=bool(settings.get("sandbox_internet_enabled", current_internet)),
            main_agent_max_iterations=int(settings.get("main_agent_max_iterations", current_main_iter)),
            subagent_max_iterations=int(settings.get("subagent_max_iterations", current_sub_iter)),
            main_agent_reasoning_effort=self._normalize_reasoning_effort(
                settings.get("main_agent_reasoning_effort", current_main_effort),
                fallback=current_main_effort,
            ),
            subagent_reasoning_effort=self._normalize_reasoning_effort(
                settings.get("subagent_reasoning_effort", current_sub_effort),
                fallback=current_sub_effort,
            ),
            background_task_ttl_seconds=int(
                settings.get("background_task_ttl_seconds", current_bg_ttl)
            ),
            subagent_ttl_seconds=int(settings.get("subagent_ttl_seconds", current_sub_ttl)),
            preferred_model_provider=next_provider,
            preferred_model_id=next_model,
            recommender_enabled=bool(
                settings.get("recommender_enabled", current_rec_enabled)
            ),
            recommender_model=str(
                settings.get("recommender_model", current_rec_model) or ""
            ).strip(),
            recommender_effort=self._normalize_reasoning_effort(
                settings.get("recommender_effort", current_rec_effort),
                fallback="low",
            ),
            blocker_escalation_mode=(
                str(settings.get("blocker_escalation_mode", current_escalation_mode) or "dry-run")
                .strip()
                .lower()
                if str(settings.get("blocker_escalation_mode", current_escalation_mode) or "")
                .strip()
                .lower()
                in ("dry-run", "live")
                else "dry-run"
            ),
        )
        self._user_settings[user_id] = updated
        prefs_patch = dict(settings)
        if "preferred_model_provider" in settings or "preferred_model_id" in settings:
            prefs_patch["preferred_model_provider"] = next_provider
            prefs_patch["preferred_model_id"] = next_model
        await self._write_runtime_prefs(user_id, prefs_patch)

        # The new settings are stored now. The audit row names the user and the
        # keys that changed. record_event logs a failure and returns, so the
        # change still succeeds when the log is unavailable.
        await record_event(
            self.audit,
            actor="user",
            action=ACTION_SETTINGS_CHANGE,
            subject=str(user_id),
            details={
                "changed": sorted(str(key) for key in settings),
                "values": dict(settings),
            },
        )
        return updated

    async def record_audit_entry(self, data: AuditLogCreateDTO) -> None:
        """Insert security audit entry into audit_log table."""
        entry_id = uuid4()
        now = datetime.now(timezone.utc)
        dto = AuditLogDTO(
            id=entry_id,
            actor=data.actor,
            action=data.action,
            subject=data.subject,
            details=data.details,
            created_at=now,
        )
        self._audit_logs.append(dto)

    async def list_audit_entries(self, limit: int = 50, offset: int = 0) -> list[AuditLogDTO]:
        sorted_logs = sorted(self._audit_logs, key=lambda a: a.created_at, reverse=True)
        return sorted_logs[offset : offset + limit]

    # Domain Orchestration Methods
    async def log_audit(
        self,
        actor: str,
        action: str,
        subject: str,
        details: dict[str, Any],
    ) -> None:
        """Convenience method to write structured audit event."""
        dto = AuditLogCreateDTO(
            actor=actor,
            action=action,
            subject=subject,
            details=details,
        )
        await self.record_audit_entry(dto)

    def get_system_limits(self) -> SystemLimitsResponse:
        """Return configured system-wide safety caps."""
        return SystemLimitsResponse()

    async def get_monthly_spend(self, user_id: UUID) -> MonthlySpendResponse:
        """Sum this user's run cost_micros since the UTC month start.

        Reads the runs table, not the per-run cap: this is money already
        spent, so the home Usage card can stop rendering the cap as spend.
        """
        from sqlalchemy import func, select

        from src.schemas.runtime import RunModel

        now = datetime.now(timezone.utc)
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        total_micros = (
            await self.session.execute(
                select(func.coalesce(func.sum(RunModel.cost_micros), 0)).where(
                    RunModel.user_id == user_id,
                    RunModel.started_at >= month_start,
                )
            )
        ).scalar_one()
        user_settings = await self.get_user_settings(user_id)
        monthly_cap = user_settings.spending_cap_usd_monthly if user_settings else 50.0
        return MonthlySpendResponse(
            spent_usd_monthly=int(total_micros) / 1_000_000,
            monthly_cap_usd=monthly_cap,
            per_run_cap_usd=self.get_system_limits().max_cost_usd_per_run,
            month_start=month_start,
        )

    async def get_model_catalog(
        self,
        user_id: UUID,
        *,
        vault: Any | None = None,
        refresh: bool = False,
    ) -> Any:
        """Return all supported LLM providers, credential statuses, and live/catalog models.

        Automatically queries live ``/models`` endpoints (OpenRouter, OpenCode,
        and any keyed provider) in parallel when running outside ``APP_ENV=test``
        or when ``refresh=True``, caching responses briefly and falling back cleanly
        to PostgreSQL ``models`` / built-in defaults if an endpoint is unreachable.
        """
        from sqlalchemy import or_, select
        from src.integrations.llm.providers import (
            SUPPORTED_PROVIDERS,
            clear_live_model_cache,
            fetch_all_reachable_models,
            infer_provider_from_config,
            resolve_provider_api_key,
            resolve_reasoning_target,
            seed_providers_and_models,
        )
        from src.modules.settings.data import (
            CatalogModelItem,
            ModelCatalogResponse,
            ProviderCatalogItem,
        )
        from src.schemas.providers import LLMModel, ProviderModel

        user_settings = await self.get_user_settings(user_id)
        pref_provider = (
            getattr(user_settings, "preferred_model_provider", "") if user_settings else ""
        ) or ""
        pref_model = (
            getattr(user_settings, "preferred_model_id", "") if user_settings else ""
        ) or ""

        vault_secrets: dict[str, str] = {}
        if vault is not None:
            for spec in SUPPORTED_PROVIDERS:
                for key_name in spec.all_key_names:
                    try:
                        secret_val = await vault.get_secret(user_id, key_name)
                    except Exception:  # noqa: BLE001
                        secret_val = None
                    if isinstance(secret_val, str) and secret_val.strip():
                        vault_secrets[key_name] = secret_val.strip()

        db_providers: dict[str, ProviderModel] = {}
        db_models_by_provider: dict[UUID, list[LLMModel]] = {}
        seeded_from_db = False

        if self.session is not None:
            try:
                prov_rows = (await self.session.execute(select(ProviderModel))).scalars().all()
                db_providers = {p.slug: p for p in prov_rows}
                if len(db_providers) < len(SUPPORTED_PROVIDERS):
                    await seed_providers_and_models(
                        self.session,
                        include_pricing=True,
                        live_fetch=getattr(self.settings, "APP_ENV", "development") != "test",
                    )
                    prov_rows = (
                        await self.session.execute(select(ProviderModel))
                    ).scalars().all()
                    db_providers = {p.slug: p for p in prov_rows}

                model_rows = (
                    await self.session.execute(
                        select(LLMModel).where(
                            or_(LLMModel.user_id.is_(None), LLMModel.user_id == user_id)
                        )
                    )
                ).scalars().all()
                for row in model_rows:
                    db_models_by_provider.setdefault(row.provider_id, []).append(row)
                seeded_from_db = True
            except Exception:  # noqa: BLE001
                db_providers = {}
                db_models_by_provider = {}
                seeded_from_db = False

        resolved_keys_by_slug: dict[str, tuple[str, str]] = {}
        for spec in SUPPORTED_PROVIDERS:
            resolved_keys_by_slug[spec.slug] = resolve_provider_api_key(
                spec,
                settings=self.settings,
                vault_secrets=vault_secrets,
                allow_public=True,
            )

        should_fetch_live = refresh or getattr(self.settings, "APP_ENV", "development") != "test"
        live_by_slug: dict[str, list[dict[str, Any]]] = {}
        if should_fetch_live:
            if refresh:
                clear_live_model_cache()
            keys_for_live = {
                slug: api_key
                for slug, (api_key, source) in resolved_keys_by_slug.items()
                if source in ("vault", "env")
            }
            live_by_slug = await fetch_all_reachable_models(
                keys_for_live,
                use_cache=not refresh,
            )

        provider_items: list[ProviderCatalogItem] = []
        for spec in SUPPORTED_PROVIDERS:
            _api_key, key_source = resolved_keys_by_slug[spec.slug]
            has_private_key = key_source in ("vault", "env")

            models_map: dict[str, CatalogModelItem] = {}
            live_items = live_by_slug.get(spec.slug) or []
            for item in live_items:
                tag = item["id"]
                models_map[tag] = CatalogModelItem(
                    id=tag,
                    display_name=item.get("display_name") or tag,
                    tier=(
                        "fast"
                        if any(
                            w in tag.lower()
                            for w in ("flash", "mini", "nano", "hydrogen", "ember", "lite")
                        )
                        else "reasoning"
                    ),
                    vision=bool(item.get("vision", False)),
                    free=bool(item.get("free", False)),
                    context_window=item.get("context_window"),
                    prompt_micros_per_mtok=item.get("prompt_micros_per_mtok"),
                    completion_micros_per_mtok=item.get("completion_micros_per_mtok"),
                    notes="",
                    source="live",
                )

            if not models_map:
                db_prov = db_providers.get(spec.slug)
                if db_prov is not None and db_models_by_provider.get(db_prov.id):
                    for row in db_models_by_provider[db_prov.id]:
                        info = row.model_info if isinstance(row.model_info, dict) else {}
                        models_map[row.model_tag] = CatalogModelItem(
                            id=row.model_tag,
                            display_name=row.display_name,
                            tier=str(info.get("tier") or "reasoning"),
                            vision=bool(info.get("vision", False)),
                            free=bool(info.get("free", False)),
                            context_window=(
                                int(info["context_window"])
                                if isinstance(info.get("context_window"), (int, float))
                                else None
                            ),
                            prompt_micros_per_mtok=row.prompt_micros_per_mtok,
                            completion_micros_per_mtok=row.completion_micros_per_mtok,
                            notes=str(info.get("notes") or ""),
                            source=str(info.get("source") or "catalog"),
                        )
                else:
                    for m in spec.models:
                        models_map[m.id] = CatalogModelItem(
                            id=m.id,
                            display_name=m.display_name,
                            tier=m.tier,
                            vision=m.vision,
                            free=m.free,
                            context_window=m.context_window,
                            prompt_micros_per_mtok=m.prompt_micros_per_mtok,
                            completion_micros_per_mtok=m.completion_micros_per_mtok,
                            notes=m.notes,
                            source="catalog",
                        )

            default_id = (
                spec.default_model_id
                if spec.default_model_id in models_map or not models_map
                else next(iter(models_map))
            )
            provider_items.append(
                ProviderCatalogItem(
                    slug=spec.slug,
                    display_name=spec.display_name,
                    default_base_url=spec.default_base_url,
                    vault_key=spec.vault_key,
                    key_aliases=list(spec.key_aliases),
                    hint=spec.hint,
                    supports_public_access=spec.supports_public_access,
                    has_key=has_private_key,
                    key_source=key_source,
                    default_model_id=default_id,
                    models=list(models_map.values()),
                )
            )

        target = resolve_reasoning_target(
            self.settings,
            preferred_provider=pref_provider,
            preferred_model_id=pref_model,
            vault_secrets=vault_secrets,
        )
        active_provider = (
            target.provider
            if target.provider in {p.slug for p in SUPPORTED_PROVIDERS}
            else infer_provider_from_config(target.base_url, target.model)
        )
        return ModelCatalogResponse(
            active_provider=active_provider,
            active_model_id=target.model,
            providers=provider_items,
            seeded_from_db=seeded_from_db,
        )
