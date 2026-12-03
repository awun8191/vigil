/**
 * Auth storage + pairing-code helpers.
 *
 * Values live in expo-secure-store on native. Because Android/iOS SecureStore
 * enforces a 2048-byte per-key limit (which Supabase JWTs can exceed), large
 * values are transparently chunked across `<key>__c0`, `<key>__c1`, ... with
 * a `<key>__n` count marker. On web preview SecureStore throws, so we fall
 * back to localStorage behind the same interface.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';

import { fetchMe, pairDevice } from './api';

const TOKEN_KEY = 'vigil-device-token';
const DEVICE_ID_KEY = 'vigil-device-id';
const DEVICE_NAME_KEY = 'vigil-device-name';
const REFRESH_TOKEN_KEY = 'vigil-refresh-token';
const EXPIRES_AT_KEY = 'vigil-session-expires-at';
const EMAIL_KEY = 'vigil-user-email';
const USER_ID_KEY = 'vigil-user-id';
const DISPLAY_NAME_KEY = 'vigil-user-display-name';
const KIND_KEY = 'vigil-session-kind';

/** Stay comfortably below SecureStore's 2048-byte per-entry limit. */
const CHUNK_SIZE = 1800;
const CHUNK_COUNT_SUFFIX = '__n';
const chunkKey = (key: string, idx: number) => `${key}__c${idx}`;

export type StoredSessionKind = 'user' | 'device';

function webStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // No DOM storage available.
  }
  return null;
}

async function rawGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return webStorage()?.getItem(key) ?? null;
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return webStorage()?.getItem(key) ?? null;
  }
}

async function rawSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      webStorage()?.setItem(key, value);
    } catch {
      // Best effort only.
    }
    return;
  }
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

async function rawDelete(key: string): Promise<void> {
  if (Platform.OS !== 'web') {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // Best effort.
    }
  }
  try {
    webStorage()?.removeItem(key);
  } catch {
    // Best effort.
  }
}

async function secureGet(key: string): Promise<string | null> {
  const countRaw = await rawGet(`${key}${CHUNK_COUNT_SUFFIX}`);
  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      const parts = await Promise.all(
        Array.from({ length: count }, (_, idx) => rawGet(chunkKey(key, idx))),
      );
      if (parts.every((p) => typeof p === 'string')) {
        return parts.join('');
      }
    }
  }
  return rawGet(key);
}

async function clearChunks(key: string): Promise<void> {
  const countRaw = await rawGet(`${key}${CHUNK_COUNT_SUFFIX}`);
  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      await Promise.all(
        Array.from({ length: count }, (_, idx) => rawDelete(chunkKey(key, idx))),
      );
    }
    await rawDelete(`${key}${CHUNK_COUNT_SUFFIX}`);
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  await clearChunks(key);
  if (value.length <= CHUNK_SIZE) {
    await rawSet(key, value);
    return;
  }
  await rawDelete(key);
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }
  await Promise.all(chunks.map((chunk, idx) => rawSet(chunkKey(key, idx), chunk)));
  await rawSet(`${key}${CHUNK_COUNT_SUFFIX}`, String(chunks.length));
}

async function secureDelete(key: string): Promise<void> {
  await clearChunks(key);
  await rawDelete(key);
}

export async function readStoredToken(): Promise<string | null> {
  return secureGet(TOKEN_KEY);
}

export async function writeStoredSession(params: {
  token: string;
  deviceId: string;
  deviceName: string;
  userDisplayName?: string | null;
}): Promise<void> {
  await secureSet(TOKEN_KEY, params.token);
  await secureSet(DEVICE_ID_KEY, params.deviceId);
  await secureSet(DEVICE_NAME_KEY, params.deviceName);
  if (params.userDisplayName) await secureSet(DISPLAY_NAME_KEY, params.userDisplayName);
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
    secureDelete(DISPLAY_NAME_KEY),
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
  userDisplayName: string | null;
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
  userDisplayName?: string | null;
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
  if (params.userDisplayName) await secureSet(DISPLAY_NAME_KEY, params.userDisplayName);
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
  const [refreshToken, deviceId, deviceName, userId, email, userDisplayName] = await Promise.all([
    secureGet(REFRESH_TOKEN_KEY),
    secureGet(DEVICE_ID_KEY),
    secureGet(DEVICE_NAME_KEY),
    secureGet(USER_ID_KEY),
    secureGet(EMAIL_KEY),
    secureGet(DISPLAY_NAME_KEY),
  ]);
  return {
    accessToken,
    refreshToken,
    expiresAt:
      expiresRaw !== null && expiresRaw !== '' && !Number.isNaN(Number(expiresRaw))
        ? Number(expiresRaw)
        : null,
    deviceId,
    deviceName,
    userId,
    email,
    userDisplayName,
  };
}

/** Avatar initials from the live session display name; 'V' when nothing stored. */
export function initialsForDisplayName(name: string | null | undefined): string {
  if (!name) return 'V';
  const parts = name.trim().split(/[\s._@-]+/).filter(Boolean);
  if (parts.length === 0) return 'V';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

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
