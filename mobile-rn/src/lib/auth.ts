/**
 * Auth storage + pairing-code helpers.
 *
 * Token lives in expo-secure-store on native. On the web preview
 * SecureStore throws, so we fall back to localStorage behind the same
 * interface ( noted in the task report ).
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';

import { fetchMe, pairDevice } from './api';

const TOKEN_KEY = 'vigil-device-token';
const DEVICE_ID_KEY = 'vigil-device-id';
const DEVICE_NAME_KEY = 'vigil-device-name';
/** Email-flow extras (contract §3: refresh_token + expiry beside the pair fields). */
const REFRESH_TOKEN_KEY = 'vigil-refresh-token';
const EXPIRES_AT_KEY = 'vigil-session-expires-at';
const EMAIL_KEY = 'vigil-user-email';
const USER_ID_KEY = 'vigil-user-id';
const KIND_KEY = 'vigil-session-kind';

export type StoredSessionKind = 'user' | 'device';

function webStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // No DOM storage available.
  }
  return null;
}

async function secureGet(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return webStorage()?.getItem(key) ?? null;
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    try {
      webStorage()?.setItem(key, value);
    } catch {
      // Best effort only.
    }
  }
}

async function secureDelete(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Fall through to the web fallback below.
  }
  try {
    webStorage()?.removeItem(key);
  } catch {
    // Best effort only.
  }
}

export async function readStoredToken(): Promise<string | null> {
  return secureGet(TOKEN_KEY);
}

export async function writeStoredSession(params: {
  token: string;
  deviceId: string;
  deviceName: string;
}): Promise<void> {
  await secureSet(TOKEN_KEY, params.token);
  await secureSet(DEVICE_ID_KEY, params.deviceId);
  await secureSet(DEVICE_NAME_KEY, params.deviceName);
}

export async function readStoredDevice(): Promise<{ deviceId: string | null; deviceName: string | null }> {
  const [deviceId, deviceName] = await Promise.all([
    secureGet(DEVICE_ID_KEY),
    secureGet(DEVICE_NAME_KEY),
  ]);
  return { deviceId, deviceName };
}

export async function clearStoredSession(): Promise<void> {
  await Promise.all([
    secureDelete(TOKEN_KEY),
    secureDelete(DEVICE_ID_KEY),
    secureDelete(DEVICE_NAME_KEY),
    secureDelete(REFRESH_TOKEN_KEY),
    secureDelete(EXPIRES_AT_KEY),
    secureDelete(EMAIL_KEY),
    secureDelete(USER_ID_KEY),
    secureDelete(KIND_KEY),
  ]);
}

export interface StoredUserSession {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms when the access token expires (obtained-at + expires_in). */
  expiresAt: number | null;
  deviceId: string | null;
  deviceName: string | null;
  userId: string | null;
  email: string | null;
}

/** Persist an email (Supabase) session: bearer + refresh + expiry. */
export async function writeStoredUserSession(params: {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  deviceId?: string | null;
  deviceName?: string | null;
  userId?: string | null;
  email?: string | null;
}): Promise<void> {
  await secureSet(TOKEN_KEY, params.accessToken);
  await secureSet(KIND_KEY, 'user');
  if (params.refreshToken) await secureSet(REFRESH_TOKEN_KEY, params.refreshToken);
  else await secureDelete(REFRESH_TOKEN_KEY);
  if (params.expiresAt !== null) await secureSet(EXPIRES_AT_KEY, String(params.expiresAt));
  else await secureDelete(EXPIRES_AT_KEY);
  if (params.deviceId) await secureSet(DEVICE_ID_KEY, params.deviceId);
  if (params.deviceName) await secureSet(DEVICE_NAME_KEY, params.deviceName);
  if (params.userId) await secureSet(USER_ID_KEY, params.userId);
  if (params.email) await secureSet(EMAIL_KEY, params.email);
}

/** Tag a device (vgt_) session with its kind so boot never refreshes it. */
export async function markStoredSessionKind(kind: StoredSessionKind): Promise<void> {
  await secureSet(KIND_KEY, kind);
}

export async function readStoredSessionKind(): Promise<StoredSessionKind | null> {
  const raw = await secureGet(KIND_KEY);
  return raw === 'user' || raw === 'device' ? raw : null;
}

/** Read the full stored session (both bearer classes behind one interface). */
export async function readStoredUserSession(): Promise<StoredUserSession | null> {
  const accessToken = await secureGet(TOKEN_KEY);
  if (!accessToken) return null;
  const expiresRaw = await secureGet(EXPIRES_AT_KEY);
  const [refreshToken, deviceId, deviceName, userId, email] = await Promise.all([
    secureGet(REFRESH_TOKEN_KEY),
    secureGet(DEVICE_ID_KEY),
    secureGet(DEVICE_NAME_KEY),
    secureGet(USER_ID_KEY),
    secureGet(EMAIL_KEY),
  ]);
  return {
    accessToken,
    refreshToken,
    expiresAt: expiresRaw !== null && expiresRaw !== '' && !Number.isNaN(Number(expiresRaw)) ? Number(expiresRaw) : null,
    deviceId,
    deviceName,
    userId,
    email,
  };
}

/** Avatar initials from the live session display name; 'PU' only when nothing stored. */
export function initialsForDisplayName(name: string | null | undefined): string {
  if (!name) return 'PU';
  const parts = name.trim().split(/[\s._@-]+/).filter(Boolean);
  if (parts.length === 0) return 'PU';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Web parity: `platformDeviceName()` from PairRoute — "Mac browser" etc. */
export function defaultDeviceName(): string {
  const model = Device.modelName ?? Device.deviceName ?? null;
  if (model) return model;
  if (Platform.OS === 'android') return 'Android device';
  if (Platform.OS === 'ios') return 'iPhone';
  if (Platform.OS === 'web') {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/Mac/i.test(ua)) return 'Mac browser';
    if (/Windows/i.test(ua)) return 'Windows browser';
    if (/Android/i.test(ua)) return 'Phone browser';
    if (/iPad|Tablet/i.test(ua)) return 'Tablet browser';
    if (/Linux/i.test(ua)) return 'Linux browser';
    return 'Web browser';
  }
  return 'Vigil device';
}

/**
 * `lib/format.ts#formatPairingCode`: uppercase, strip `[^A-Z0-9]`, drop a
 * leading `VIG`, clip to 16 chars, re-prefix `VIG-`.
 */
/**
 * Normalise a pairing code at submit time instead of on every keystroke.
 * Reformatting while the VIG- prefix itself is being typed duplicates the
 * prefix and pushes real characters past the 16 character body limit.
 */
export function normalizePairingCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let body = cleaned;
  while (body.startsWith('VIG')) body = body.slice(3);
  return `VIG-${body.slice(0, 16)}`;
}

export function formatPairingCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const withoutPrefix = cleaned.startsWith('VIG') ? cleaned.slice(3) : cleaned;
  return `VIG-${withoutPrefix.slice(0, 16)}`;
}

export { fetchMe, pairDevice };
