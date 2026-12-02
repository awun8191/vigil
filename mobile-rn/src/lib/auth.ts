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
  await Promise.all([secureDelete(TOKEN_KEY), secureDelete(DEVICE_ID_KEY), secureDelete(DEVICE_NAME_KEY)]);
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
export function formatPairingCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const withoutPrefix = cleaned.startsWith('VIG') ? cleaned.slice(3) : cleaned;
  return `VIG-${withoutPrefix.slice(0, 16)}`;
}

export { fetchMe, pairDevice };
