"""Auth module dependencies."""
from __future__ import annotations

from fastapi import Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import UnauthorizedError
from src.config.settings import Settings, get_settings
from src.dependencies import get_db_session
from src.modules.auth.repository import DeviceDTO, UserDTO
from src.modules.auth.service import AuthService, DEVICE_TOKEN_PREFIX
from src.modules.auth.supabase import SupabaseAuthVerifier


def get_auth_service(
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> AuthService:
    """Dependency provider for AuthService."""
    return AuthService(session=session, settings=settings)


async def get_current_device(
    authorization: str | None = Header(None, description="Device Bearer token: 'Bearer vgt_...'"),
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_db_session),
) -> DeviceDTO:
    """FastAPI dependency resolving and authenticating the calling client device."""
    service = AuthService(session=session, settings=settings)
    if not authorization:
        raise UnauthorizedError("Missing bearer token", code="MISSING_TOKEN")
    if settings.AUTH_MODE == "supabase":
        token = authorization.removeprefix("Bearer ").strip()
        if not token:
            raise UnauthorizedError("Missing bearer token", code="MISSING_TOKEN")
        if token.startswith(DEVICE_TOKEN_PREFIX):
            # A token minted by the pairing flow. A Supabase JWT never carries
            # this prefix, so the two token kinds are unambiguous. The mobile
            # client pairs this way, and it must work in either mode.
            device, _user = await service.authenticate_token(authorization)
            return device
        identity = await SupabaseAuthVerifier(settings).verify(token)
        device, _user = await service.resolve_supabase_user(identity)
        return device
    if authorization.strip() in ("Bearer dev", "dev") and settings.APP_ENV in ("development", "test"):
        device, _user = await service.get_or_create_default_device()
        return device
    device, _user = await service.authenticate_token(authorization)
    return device


async def get_current_user(
    device: DeviceDTO = Depends(get_current_device),
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_db_session),
) -> UserDTO:
    """FastAPI dependency resolving the User entity owning the authenticated device."""
    service = AuthService(session=session, settings=settings)
    user = await service.get_user_by_id(device.user_id)
    if not user:
        user = await service.get_or_create_default_user()
    return user
