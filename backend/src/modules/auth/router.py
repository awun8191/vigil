"""Auth router factory providing device pairing and identity endpoints."""
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Request, status

from src.config.router import resolve_router
from src.config.settings import Settings
from src.dependencies import get_auth_service, get_current_device, get_current_user
from src.modules.auth.data import (
    AuthMeResponse,
    LoginRequest,
    PairingRequest,
    PairingResponse,
    RefreshRequest,
    RevokeDeviceRequest,
    RevokeDeviceResponse,
    SessionResponse,
    SessionUser,
    SignupResponse,
)
from src.modules.auth.rate_limit import pairing_limiter
from src.modules.auth.repository import AuthRepository, DeviceDTO, UserDTO
from src.modules.auth.supabase import SessionTokens, SupabaseAuthClient


def _session_response(tokens: SessionTokens) -> SessionResponse:
    """Map Supabase session tokens onto the wire shape."""
    return SessionResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=tokens.expires_in,
        token_type=tokens.token_type,
        user=SessionUser(id=tokens.user_id, email=tokens.email),
    )


def build_auth_router(settings: Settings, target: Any | None = None) -> APIRouter:
    """
    Build and configure auth APIRouter instance.
    Endpoints:
      - POST /api/v1/auth/pair
      - GET /api/v1/auth/me
      - POST /api/v1/auth/revoke
    """
    router = resolve_router(target, prefix="/auth", tags=["Auth"])

    @router.post(
        "/pair",
        response_model=PairingResponse,
        status_code=status.HTTP_200_OK,
        summary="Pair Client Device",
        description="Exchange a one-time startup pairing code for a permanent device bearer token.",
    )
    async def pair_device(
        payload: PairingRequest,
        request: Request,
        service: AuthRepository = Depends(get_auth_service),
    ) -> PairingResponse:
        client_ip = request.client.host if request.client else "unknown"
        pairing_limiter.check(client_ip)
        return await service.pair_device(payload)  # type: ignore[attr-defined]

    @router.post(
        "/login",
        response_model=SessionResponse,
        status_code=status.HTTP_200_OK,
        summary="Sign In With Email And Password",
        description="Check an email and password against Supabase Auth and return a session.",
    )
    async def login(payload: LoginRequest, request: Request) -> SessionResponse:
        client_ip = request.client.host if request.client else "unknown"
        # The same limiter guards password guessing. Keyed apart from pairing so
        # one budget does not starve the other.
        pairing_limiter.check(f"login:{client_ip}")
        client = SupabaseAuthClient(settings)
        tokens = await client.sign_in(payload.email.strip(), payload.password)
        return _session_response(tokens)

    @router.post(
        "/refresh",
        response_model=SessionResponse,
        status_code=status.HTTP_200_OK,
        summary="Renew A Session",
        description="Exchange a refresh token for a new access token, so a client never dies mid-session.",
    )
    async def refresh(payload: RefreshRequest) -> SessionResponse:
        client = SupabaseAuthClient(settings)
        tokens = await client.refresh(payload.refresh_token)
        return _session_response(tokens)

    @router.post(
        "/signup",
        response_model=SignupResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Create An Account",
        description="Register an email and password. Email confirmation may be required before sign-in.",
    )
    async def signup(payload: LoginRequest, request: Request) -> SignupResponse:
        client_ip = request.client.host if request.client else "unknown"
        pairing_limiter.check(f"signup:{client_ip}")
        client = SupabaseAuthClient(settings)
        tokens = await client.sign_up(payload.email.strip(), payload.password)
        return SignupResponse(
            confirmation_required=tokens is None,
            session=_session_response(tokens) if tokens is not None else None,
        )

    @router.get(
        "/me",
        response_model=AuthMeResponse,
        status_code=status.HTTP_200_OK,
        summary="Get Authenticated Device Identity",
        description="Verify device bearer token and return device and user metadata.",
    )
    async def get_me(
        device: DeviceDTO = Depends(get_current_device),
        user: UserDTO = Depends(get_current_user),
    ) -> AuthMeResponse:
        return AuthMeResponse(
            device_id=device.id,
            device_name=device.name,
            user_id=user.id,
            user_display_name=user.display_name,
            created_at=user.created_at,
            last_seen_at=device.last_seen_at,
        )

    @router.post(
        "/revoke",
        response_model=RevokeDeviceResponse,
        status_code=status.HTTP_200_OK,
        summary="Revoke Device Token",
        description="Revoke an existing device token to permanently disable its access.",
    )
    async def revoke_device(
        payload: RevokeDeviceRequest,
        service: AuthRepository = Depends(get_auth_service),
        _device: DeviceDTO = Depends(get_current_device),
    ) -> RevokeDeviceResponse:
        await service.revoke_device(payload.device_id)
        return RevokeDeviceResponse(
            device_id=payload.device_id,
            revoked=True,
            revoked_at=datetime.now(timezone.utc),
        )

    return router
