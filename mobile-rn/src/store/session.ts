/**
 * Session store: boot / pair / logout + 401 expiry.
 *
 * States: `loading` (boot validation in flight), `unauthed` (show pair),
 * `authed` (show the shell). A 401 from any API call returns the app to
 * pair via `expireSession` (wired as the api auth-failure handler).
 */
import { create } from 'zustand';

import { ApiError, isAuthError, revokeDevice, setTokenProvider } from '@/lib/api';
import {
  clearStoredSession,
  fetchMe,
  pairDevice,
  readStoredDevice,
  readStoredToken,
  writeStoredSession,
} from '@/lib/auth';

export type SessionStatus = 'loading' | 'unauthed' | 'authed';

interface SessionState {
  status: SessionStatus;
  token: string | null;
  deviceId: string | null;
  deviceName: string | null;
  userDisplayName: string | null;
  /** Read the stored token and validate it with GET /auth/me. */
  boot: () => Promise<void>;
  /** Exchange a pairing code + device name for a device token. */
  pair: (pairingCode: string, deviceName: string) => Promise<void>;
  /** Revoke the device token server-side and clear local storage. */
  logout: () => Promise<void>;
  /** Return to pair after a 401 (token invalid or revoked). */
  expireSession: () => Promise<void>;
}

let providerRegistered = false;

export const useSessionStore = create<SessionState>()((set, get) => ({
  status: 'loading',
  token: null,
  deviceId: null,
  deviceName: null,
  userDisplayName: null,

  boot: async () => {
    set({ status: 'loading' });
    const token = await readStoredToken();
    if (!token) {
      set({ status: 'unauthed', token: null, deviceId: null, deviceName: null, userDisplayName: null });
      return;
    }
    // Stage the token first so fetchMe picks it up from the provider.
    set({ token });
    try {
      const me = await fetchMe();
      set({
        status: 'authed',
        deviceId: me.device_id,
        deviceName: me.device_name,
        userDisplayName: me.user_display_name,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await clearStoredSession();
      }
      set({ status: 'unauthed', token: null, deviceId: null, deviceName: null, userDisplayName: null });
    }
  },

  pair: async (pairingCode: string, deviceName: string) => {
    const res = await pairDevice(pairingCode, deviceName);
    await writeStoredSession({
      token: res.device_token,
      deviceId: res.device_id,
      deviceName: res.device_name,
    });
    set({
      status: 'authed',
      token: res.device_token,
      deviceId: res.device_id,
      deviceName: res.device_name,
    });
    // Refresh identity (display name) right after pairing.
    try {
      const me = await fetchMe();
      set({ deviceName: me.device_name, userDisplayName: me.user_display_name });
    } catch {
      // Pairing already succeeded; identity fills in on next boot.
    }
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
    await clearStoredSession();
    set({ status: 'unauthed', token: null, deviceId: null, deviceName: null, userDisplayName: null });
  },

  expireSession: async () => {
    if (get().status === 'unauthed') return;
    await clearStoredSession();
    set({ status: 'unauthed', token: null, deviceId: null, deviceName: null, userDisplayName: null });
  },
}));

export function registerSessionTokenProvider(): void {
  if (providerRegistered) return;
  providerRegistered = true;
  setTokenProvider(() => useSessionStore.getState().token);
}
