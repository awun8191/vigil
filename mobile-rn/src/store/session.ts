/**
 * Session store: boot / pair / email sign-in+signup / proactive refresh + 401 expiry.
 *
 * Two bearer classes behind one interface (`kind`): `user` sessions hold a
 * Supabase access + refresh pair and refresh proactively `REFRESH_SKEW_MS`
 * before expiry; `device` sessions hold a long-lived `vgt_` token and never
 * refresh. Any 401 from any call runs the same expire path back to signin
 * (wired as the api auth-failure handler). An empty refresh token means
 * "no rotation possible" (contract §5) → clear and re-login.
 */
import { create } from 'zustand';

import {
  ApiError,
  isAuthError,
  loginWithEmail,
  refreshSession,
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

/** Refresh this far ahead of `expires_in` (website has no parity reference; contract §5). */
export const REFRESH_SKEW_MS = 60_000;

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
  /** Read the stored session and validate it with GET /auth/me. */
  boot: () => Promise<void>;
  /** Exchange a pairing code + device name for a device token. */
  pair: (pairingCode: string, deviceName: string) => Promise<void>;
  /** Email + password sign-in (POST /auth/login). */
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /**
   * Email + password signup (POST /auth/signup). Resolves with
   * `{ confirmationRequired: true }` when the server wants email
   * confirmation first (no session to persist); otherwise signs in.
   */
  signUpWithEmail: (email: string, password: string) => Promise<{ confirmationRequired: boolean }>;
  /** Rotate the user session once (POST /auth/refresh). Device sessions no-op. */
  refreshNow: () => Promise<void>;
  /** Revoke the device token server-side and clear local storage. */
  logout: () => Promise<void>;
  /** Return to signin after a 401 (token invalid or revoked). */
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

/** Persist a SessionResponse; empty refresh token → clear + re-login (contract §5). */
async function persistSessionResponse(
  res: SessionResponse,
  set: (partial: Partial<SessionState>) => void,
  email: string | null,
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
  await writeStoredUserSession({
    accessToken: res.access_token,
    refreshToken: res.refresh_token,
    expiresAt,
    userId: res.user.id,
    email: res.user.email ?? email,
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
    const delay = Math.max(0, expiresAt - Date.now() - REFRESH_SKEW_MS);
    refreshTimer = setTimeout(() => {
      void get().refreshNow();
    }, delay);
  }

  async function applyMe(): Promise<void> {
    const me = await fetchMe();
    set({ deviceId: me.device_id, deviceName: me.device_name, userDisplayName: me.user_display_name });
    const { kind } = get();
    if (kind === 'user') {
      const stored = await readStoredUserSession();
      await writeStoredUserSession({
        accessToken: get().token ?? stored?.accessToken ?? '',
        refreshToken: get().refreshToken ?? stored?.refreshToken ?? null,
        expiresAt: get().expiresAt ?? stored?.expiresAt ?? null,
        deviceId: me.device_id,
        deviceName: me.device_name,
        userId: me.user_id,
        email: stored?.email ?? null,
      });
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
      const kind: StoredSessionKind =
        stored.accessToken.startsWith('vgt_') && (await readStoredSessionKind()) !== 'user'
          ? 'device'
          : ((await readStoredSessionKind()) ?? (stored.refreshToken || stored.expiresAt !== null ? 'user' : 'device'));
      // Stage the token first so fetchMe picks it up from the provider.
      set({
        token: stored.accessToken,
        kind,
        refreshToken: kind === 'user' ? stored.refreshToken : null,
        expiresAt: kind === 'user' ? stored.expiresAt : null,
        deviceId: stored.deviceId,
        deviceName: stored.deviceName,
        email: stored.email,
      });
      if (kind === 'user') {
        if (!stored.refreshToken) {
          await expireLocked();
          return;
        }
        if (stored.expiresAt !== null && stored.expiresAt - Date.now() <= REFRESH_SKEW_MS) {
          try {
            const res = await refreshSession(stored.refreshToken);
            await persistSessionResponse(res, set, stored.email);
          } catch {
            await expireLocked();
            return;
          }
        } else {
          scheduleRefresh();
        }
      }
      try {
        await applyMe();
        set({ status: 'authed' });
        if (get().kind === 'user') scheduleRefresh();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await expireLocked();
          return;
        }
        // Fail-soft for restarts/offline: stay authed with stored ids.
        set({ status: 'authed', userDisplayName: null });
        if (get().kind === 'user') scheduleRefresh();
      }
    },

    pair: async (pairingCode: string, deviceName: string) => {
      const res = await pairDevice(pairingCode, deviceName);
      clearRefreshTimer();
      refreshInFlight = null;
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
      // Refresh identity (display name) right after pairing.
      try {
        const me = await fetchMe();
        set({ deviceName: me.device_name, userDisplayName: me.user_display_name });
      } catch {
        // Pairing already succeeded; identity fills in on next boot.
      }
    },

    signInWithEmail: async (email: string, password: string) => {
      const res = await loginWithEmail(email.trim(), password);
      await persistSessionResponse(res, set, email.trim());
      try {
        await applyMe();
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
        await applyMe();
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
      const { kind, refreshToken, email } = get();
      // Device sessions (vgt_) never refresh.
      if (kind !== 'user') return;
      if (!refreshToken) {
        await expireLocked();
        return;
      }
      refreshInFlight = (async () => {
        try {
          const res = await refreshSession(refreshToken);
          await persistSessionResponse(res, set, email);
          try {
            await applyMe();
          } catch {
            // Rotation succeeded; identity fills in on next boot.
          }
          scheduleRefresh();
        } catch {
          await expireLocked();
          throw new Error('Session expired, sign in again.');
        } finally {
          refreshInFlight = null;
        }
      })();
      await refreshInFlight;
    },

    logout: async () => {
      const { token, deviceId } = get();
      const targetDeviceId = deviceId ?? (await readStoredDevice()).deviceId;
      if (token && targetDeviceId) {
        try {
          await revokeDevice(targetDeviceId);
        } catch (error) {
          if (!isAuthError(error)) throw error;
          // Already invalid server-side; still clear local state below.
        }
      }
      await expireLocked();
    },

    expireSession: async () => {
      if (get().status === 'unauthed') return;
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
