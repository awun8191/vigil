/**
 * Settings-owned appearance state.
 *
 * Holds the explicit surface-polarity choice (Light / Dark), the reasoning
 * toggle, and the preferred name. The polarity is persisted with
 * expo-secure-store. The effective theme is resolved through the shared
 * `useTheme` hook in `src/theme/tokens.ts`: an explicit choice wins,
 * otherwise the system scheme applies.
 *
 * TODO(api): sync polarity + preferred name with the backend account.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { StateStorage } from 'zustand/middleware';
import * as SecureStore from 'expo-secure-store';

import { setThemeOverride, themes, useTheme } from '@/theme/tokens';
import type { ThemeName } from '@/theme/tokens';

const SECURE_PREFIX = 'vigil-settings-';

const secureStorage: StateStorage = {
  getItem: async (name) => {
    try {
      return await SecureStore.getItemAsync(SECURE_PREFIX + name);
    } catch {
      return null;
    }
  },
  setItem: async (name, value) => {
    try {
      await SecureStore.setItemAsync(SECURE_PREFIX + name, value);
    } catch {
      // Secure enclave unavailable (e.g. web preview): keep in-memory state.
    }
  },
  removeItem: async (name) => {
    try {
      await SecureStore.deleteItemAsync(SECURE_PREFIX + name);
    } catch {
      // No-op: nothing persisted, nothing to clear.
    }
  },
};

type AppearanceState = {
  /** Explicit choice; `null` follows the system colour scheme. */
  polarity: ThemeName | null;
  showReasoning: boolean;
  preferredName: string;
  setPolarity: (polarity: ThemeName) => void;
  setShowReasoning: (value: boolean) => void;
  setPreferredName: (value: string) => void;
};

export const POLARITY_LABELS = {
  light: 'Light · Day Sky',
  dark: 'Dark · Dusk Slate',
} as const;

export const useAppearanceStore = create<AppearanceState>()(
  persist(
    (set) => ({
      polarity: null,
      showReasoning: true,
      preferredName: '',
      setPolarity: (polarity) => {
        setThemeOverride(polarity);
        set({ polarity });
      },
      setShowReasoning: (showReasoning) => set({ showReasoning }),
      setPreferredName: (preferredName) => set({ preferredName }),
    }),
    {
      name: 'appearance',
      storage: createJSONStorage(() => secureStorage),
      onRehydrateStorage: () => (state) => {
        if (state?.polarity) setThemeOverride(state.polarity);
      },
      partialize: (state) => ({
        polarity: state.polarity,
        showReasoning: state.showReasoning,
        preferredName: state.preferredName,
      }),
    },
  ),
);

/**
 * Effective theme for the Settings surface. Reads the shared `useTheme`
 * hook and overrides it only when the user picked an explicit polarity.
 */
export function useEffectiveTheme() {
  const { theme: systemTheme, colors: systemColors } = useTheme();
  const polarity = useAppearanceStore((state) => state.polarity);
  if (polarity === null || polarity === systemTheme) {
    return { theme: systemTheme, colors: systemColors };
  }
  return { theme: polarity, colors: themes[polarity] };
}
