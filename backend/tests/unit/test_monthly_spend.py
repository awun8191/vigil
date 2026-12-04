"""Monthly spend sums run cost_micros for the current UTC month, not the cap.

Seeds one in-month run and one prior-month run for a throwaway user, then
asserts only the in-month cost counts, the month_start is the first of the
month, and the caps ride along. Runs against the local Postgres and cleans
up the rows it created.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from src.config.settings import Settings
from src.modules.settings.service import SettingsService
from src.schemas.runtime import RunModel


def _engine():
    engine = create_async_engine(Settings(DEBUG=True).DATABASE_URL)
    return engine, async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.asyncio
async def test_monthly_spend_sums_current_month_only() -> None:
    engine, factory = _engine()
    user_id = uuid4()
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    try:
        from sqlalchemy import text

        async with factory() as session:
            await session.execute(
                text("insert into users (id, display_name) values (:id, 'Spend Test') on conflict (id) do nothing"),
                {"id": user_id},
            )
            session.add(
                RunModel(
                    user_id=user_id,
                    status="completed",
                    started_at=month_start + timedelta(hours=1),
                    cost_micros=2_500_000,
                )
            )
            session.add(
                RunModel(
                    user_id=user_id,
                    status="completed",
                    started_at=month_start - timedelta(days=1),
                    cost_micros=100_000_000,
                )
            )
            await session.commit()

        async with factory() as session:
            service = SettingsService(session=session, settings=Settings(APP_ENV="test"))
            spend = await service.get_monthly_spend(user_id)

        assert spend.spent_usd_monthly == pytest.approx(2.5)
        assert spend.month_start == month_start
        assert spend.monthly_cap_usd == 50.0
        assert spend.per_run_cap_usd == pytest.approx(0.50)
    finally:
        from sqlalchemy import delete, text

        async with factory() as session:
            await session.execute(delete(RunModel).where(RunModel.user_id == user_id))
            await session.execute(text("delete from users where id = :id"), {"id": user_id})
            await session.commit()
        SettingsService._user_settings.pop(user_id, None)
        await engine.dispose()
