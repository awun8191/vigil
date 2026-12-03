/**
 * Session store: boot / pair / email sign-in+signup / proactive refresh + 401 expiry.
 *
 * Two bearer classes behind one interface (`kind`): `user` sessions hold a
 * Supabase access + refresh pair and refresh proactively `REFRESH_SKEW_MS`
 * before expiry; `device` sessions hold a long-lived `vgt_` token and never
 * refresh. On boot, a stored session is preserved across restarts and only a
 * definitive server rejection (401/403 after refresh attempt) clears it.
 */
import { create } from 'zustand';

import {
  ApiError,
  isAuthError,
  loginWithEmail,
  refreshSession,
  resetAuthFailureFlag,
  revokeDevice,
  setTokenProvider,
  signupWithEmail,
  type SessionResponse,
} from '@/lib/api';
import {
  clearStoredSession,
  fetchMe,
  initialsForDisplayName,
  markStoredSessionKind,
  pairDevice,
  readStoredDevice,
  readStoredSessionKind,
  readStoredUserSession,
  writeStoredSession,
  writeStoredUserSession,
  type StoredSessionKind,
} from '@/lib/auth';

export type SessionStatus = 'loading' | 'unauthed' | 'authed';

export const REFRESH_SKEW_MS = 60_000;

const ME_TIMEOUT_MS = 15_000;
const ME_RETRY_DELAY_MS = 1_500;
const BOOT_REVALIDATION_BUDGET_MS = 20_000;
const MIN_RETRY_TIMEOUT_MS = 2_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Only a definitive server rejection (400/401/403 on refresh, 401/403 on /me) may clear a stored session. */
function isDefinitiveRejection(error: unknown, includeBadRequest = false): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 401 || error.status === 403) return true;
  if (includeBadRequest && error.status === 400) return true;
  return false;
}

interface SessionState {
  status: SessionStatus;
  kind: StoredSessionKind | null;
  token: string | null;
  refreshToken: string | null;
  /** Epoch ms when the access token expires (user sessions only). */
  expiresAt: number | null;
  deviceId: string | null;
  deviceName: string | null;
  userDisplayName: string | null;
  email: string | null;
  boot: () => Promise<void>;
  pair: (pairingCode: string, deviceName: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<{ confirmationRequired: boolean }>;
  refreshNow: () => Promise<void>;
  logout: () => Promise<void>;
  expireSession: () => Promise<void>;
}

let providerRegistered = false;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let refreshInFlight: Promise<void> | null = null;

function clearRefreshTimer(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

async function persistSessionResponse(
  res: SessionResponse,
  set: (partial: Partial<SessionState>) => void,
  email: string | null,
  existingDisplayName?: string | null,
): Promise<void> {
  if (!res.refresh_token) {
    await clearStoredSession();
    set({
      status: 'unauthed',
      kind: null,
      token: null,
      refreshToken: null,
      expiresAt: null,
      deviceId: null,
      deviceName: null,
      userDisplayName: null,
      email: null,
    });
    throw new Error('Sign-in succeeded but no session was returned. Please sign in again.');
  }
  const expiresAt = Date.now() + Math.max(0, res.expires_in || 3600) * 1000;
  resetAuthFailureFlag();
  await writeStoredUserSession({
    accessToken: res.access_token,
    refreshToken: res.refresh_token,
    expiresAt,
    userId: res.user.id,
    email: res.user.email ?? email,
    userDisplayName: existingDisplayName ?? null,
  });
  set({
    status: 'authed',
    kind: 'user',
    token: res.access_token,
    refreshToken: res.refresh_token,
    expiresAt,
    email: res.user.email ?? email,
  });
}

export const useSessionStore = create<SessionState>()((set, get) => {
  function scheduleRefresh(): void {
    clearRefreshTimer();
    const { kind, expiresAt } = get();
    if (kind !== 'user' || expiresAt === null) return;
    const delay = Math.max(5_000, expiresAt - Date.now() - REFRESH_SKEW_MS);
    refreshTimer = setTimeout(() => {
      void get().refreshNow();
    }, delay);
  }

  async function applyMe(timeoutMs?: number, skipAuthFailure = false): Promise<void> {
    const me = await fetchMe(timeoutMs, { skipAuthFailure });
    set({
      deviceId: me.device_id,
      deviceName: me.device_name,
      userDisplayName: me.user_display_name,
    });
    const { kind, token, refreshToken, expiresAt, email } = get();
    if (kind === 'user') {
      await writeStoredUserSession({
        accessToken: token ?? '',
        refreshToken: refreshToken ?? null,
        expiresAt: expiresAt ?? null,
        deviceId: me.device_id,
        deviceName: me.device_name,
        userId: me.user_id,
        email: email ?? null,
        userDisplayName: me.user_display_name,
      });
    } else if (kind === 'device' && token) {
      await writeStoredSession({
        token,
        deviceId: me.device_id,
        deviceName: me.device_name,
        userDisplayName: me.user_display_name,
      });
    }
  }

  async function revalidateIdentity(): Promise<'ok' | 'soft' | 'expired'> {
    const startedAt = Date.now();
    try {
      await applyMe(Math.min(ME_TIMEOUT_MS, BOOT_REVALIDATION_BUDGET_MS), true);
      return 'ok';
    } catch (error) {
      if (isDefinitiveRejection(error)) return 'expired';
    }
    const elapsed = Date.now() - startedAt;
    const retryTimeout = Math.min(
      ME_TIMEOUT_MS,
      BOOT_REVALIDATION_BUDGET_MS - elapsed - ME_RETRY_DELAY_MS,
    );
    if (retryTimeout < MIN_RETRY_TIMEOUT_MS) return 'soft';
    await sleep(ME_RETRY_DELAY_MS);
    try {
      await applyMe(retryTimeout, true);
      return 'ok';
    } catch (error) {
      if (isDefinitiveRejection(error)) return 'expired';
      return 'soft';
    }
  }

  async function tryRefresh(
    refreshToken: string,
    email: string | null,
    existingDisplayName: string | null,
  ): Promise<'ok' | 'soft' | 'expired'> {
    try {
      const res = await refreshSession(refreshToken, ME_TIMEOUT_MS);
      await persistSessionResponse(res, set, email, existingDisplayName);
      return 'ok';
    } catch (error) {
      if (isDefinitiveRejection(error, true)) return 'expired';
      // Retry once on transient network/cold-start error.
      await sleep(ME_RETRY_DELAY_MS);
      try {
        const res = await refreshSession(refreshToken, ME_TIMEOUT_MS);
        await persistSessionResponse(res, set, email, existingDisplayName);
        return 'ok';
      } catch (retryError) {
        if (isDefinitiveRejection(retryError, true)) return 'expired';
        return 'soft';
      }
    }
  }

  async function expireLocked(): Promise<void> {
    clearRefreshTimer();
    refreshInFlight = null;
    await clearStoredSession();
    set({
      status: 'unauthed',
      kind: null,
      token: null,
      refreshToken: null,
      expiresAt: null,
      deviceId: null,
      deviceName: null,
      userDisplayName: null,
      email: null,
    });
  }

  return {
    status: 'loading',
    kind: null,
    token: null,
    refreshToken: null,
    expiresAt: null,
    deviceId: null,
    deviceName: null,
    userDisplayName: null,
    email: null,

    boot: async () => {
      set({ status: 'loading' });
      const stored = await readStoredUserSession();
      if (!stored) {
        set({ status: 'unauthed', kind: null, token: null });
        return;
      }
      const storedKind = await readStoredSessionKind();
      const kind: StoredSessionKind =
        stored.accessToken.startsWith('vgt_') && storedKind !== 'user'
          ? 'device'
          : (storedKind ?? (stored.refreshToken || stored.expiresAt !== null ? 'user' : 'device'));

      resetAuthFailureFlag();
      set({
        token: stored.accessToken,
        kind,
        refreshToken: kind === 'user' ? stored.refreshToken : null,
        expiresAt: kind === 'user' ? stored.expiresAt : null,
        deviceId: stored.deviceId,
        deviceName: stored.deviceName,
        email: stored.email,
        userDisplayName: stored.userDisplayName,
      });

      let refreshedOnBoot = false;
      if (kind === 'user') {
        if (!stored.refreshToken) {
          await expireLocked();
          return;
        }
        const needsRefresh =
          stored.expiresAt !== null && stored.expiresAt - Date.now() <= REFRESH_SKEW_MS;
        if (needsRefresh) {
          const refreshVerdict = await tryRefresh(
            stored.refreshToken,
            stored.email,
            stored.userDisplayName,
          );
          if (refreshVerdict === 'expired') {
            await expireLocked();
            return;
          }
          refreshedOnBoot = refreshVerdict === 'ok';
        }
      }

      // Enter the app immediately with the stored (or freshly rotated) session
      // so reopening the app never blocks on a cold-start /auth/me roundtrip.
      set({ status: 'authed' });
      if (get().kind === 'user') scheduleRefresh();

      // Revalidate in the background. If the access token was rejected before
      // expiry, try one refresh before ever expiring the session.
      void (async () => {
        const verdict = await revalidateIdentity();
        if (verdict !== 'expired') return;
        const current = get();
        if (current.kind === 'user' && current.refreshToken && !refreshedOnBoot) {
          const refreshVerdict = await tryRefresh(
            current.refreshToken,
            current.email,
            current.userDisplayName,
          );
          if (refreshVerdict === 'ok') {
            scheduleRefresh();
            try {
              await applyMe(ME_TIMEOUT_MS, true);
            } catch {
              // Identity fills in later; refreshed token is already active.
            }
            return;
          }
          if (refreshVerdict === 'soft') return;
        }
        await expireLocked();
      })();
    },

    pair: async (pairingCode: string, deviceName: string) => {
      const res = await pairDevice(pairingCode, deviceName);
      clearRefreshTimer();
      refreshInFlight = null;
      resetAuthFailureFlag();
      await writeStoredSession({
        token: res.device_token,
        deviceId: res.device_id,
        deviceName: res.device_name,
      });
      await markStoredSessionKind('device');
      set({
        status: 'authed',
        kind: 'device',
        token: res.device_token,
        refreshToken: null,
        expiresAt: null,
        deviceId: res.device_id,
        deviceName: res.device_name,
        email: null,
      });
      try {
        await applyMe(ME_TIMEOUT_MS, true);
      } catch {
        // Pairing already succeeded; identity fills in on next boot.
      }
    },

    signInWithEmail: async (email: string, password: string) => {
      const res = await loginWithEmail(email.trim(), password);
      await persistSessionResponse(res, set, email.trim());
      try {
        await applyMe(ME_TIMEOUT_MS, true);
      } catch {
        // Login succeeded; identity fills in on next boot.
      }
      scheduleRefresh();
    },

    signUpWithEmail: async (email: string, password: string) => {
      const res = await signupWithEmail(email.trim(), password);
      if (res.confirmation_required || !res.session) {
        return { confirmationRequired: true };
      }
      await persistSessionResponse(res.session, set, email.trim());
      try {
        await applyMe(ME_TIMEOUT_MS, true);
      } catch {
        // Signup succeeded; identity fills in on next boot.
      }
      scheduleRefresh();
      return { confirmationRequired: false };
    },

    refreshNow: async () => {
      if (refreshInFlight) {
        await refreshInFlight;
        return;
      }
      const { kind, refreshToken, email, userDisplayName } = get();
      if (kind !== 'user') return;
      if (!refreshToken) {
        await expireLocked();
        return;
      }
      refreshInFlight = (async () => {
        try {
          const verdict = await tryRefresh(refreshToken, email, userDisplayName);
          if (verdict === 'expired') {
            await expireLocked();
            throw new Error('Session expired, sign in again.');
          }
          if (verdict === 'ok') {
            scheduleRefresh();
            try {
              await applyMe(ME_TIMEOUT_MS, true);
            } catch {
              // Rotation succeeded; identity fills in on next boot.
            }
          }
        } finally {
          refreshInFlight = null;
        }
      })();
      await refreshInFlight;
    },

    logout: async () => {
      const { kind, token, deviceId } = get();
      const targetDeviceId = deviceId ?? (await readStoredDevice()).deviceId;
      if (kind === 'device' && token && targetDeviceId) {
        try {
          await revokeDevice(targetDeviceId);
        } catch (error) {
          if (!isAuthError(error)) {
            // Still sign out locally even if revoke fails transiently.
          }
        }
      }
      await expireLocked();
    },

    expireSession: async () => {
      const current = get();
      if (current.status === 'unauthed') return;
      // For user sessions, attempt one token refresh before forcing sign-in.
      if (current.kind === 'user' && current.refreshToken) {
        try {
          await get().refreshNow();
          if (get().status === 'authed') return;
        } catch {
          // refreshNow already expired if definitively rejected.
          return;
        }
      }
      await expireLocked();
    },
  };
});

export function registerSessionTokenProvider(): void {
  if (providerRegistered) return;
  providerRegistered = true;
  setTokenProvider(() => useSessionStore.getState().token);
}

export function avatarInitialsForSession(displayName: string | null): string {
  return initialsForDisplayName(displayName);
}
