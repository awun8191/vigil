/**
 * VIGIL design system — TypeScript port of `web/src/styles/tokens.css`.
 * Canonical values only; see docs/mobile-rn-web-ui-parity.md §1 and
 * docs/mobile-rn-ui-inventory/home.md §10. Keys mirror the CSS variable
 * names (without the leading `--`).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';

export type ThemeName = 'dark' | 'light';

/** Placeholder identity — no network layer in P1/P2. */
export const USER_DISPLAY_NAME = 'Paired user';
export const AVATAR_INITIALS = 'PU';

export const dark = {
  text: '#F5F7FA',
  'text-secondary': '#C6CDD8',
  'text-muted': '#9CA6BA',
  card: 'rgba(21, 23, 28, 0.92)',
  'card-hover': 'rgba(31, 35, 42, 0.95)',
  border: 'rgba(255, 255, 255, 0.10)',
  'border-strong': 'rgba(255, 255, 255, 0.20)',
  glass: 'rgba(24, 30, 44, 0.56)',
  accent: '#FFFFFF',
  'accent-ink': '#141517',
  'chrome-active-bg': '#FFFFFF',
  'chrome-active-ink': '#141517',
  'chrome-pill-bg': 'rgba(18, 22, 32, 0.92)',
  'chrome-pill-border': 'rgba(255, 255, 255, 0.14)',
  'chrome-inactive': 'rgba(255, 255, 255, 0.62)',
  'chrome-control-border': 'rgba(255, 255, 255, 0.18)',
  'bubble-assistant': '#15171C',
  'bubble-user': 'rgba(255, 255, 255, 0.13)',
  'composer-bg': '#15171C',
  'composer-border': 'rgba(255, 255, 255, 0.12)',
  'panel-bg': 'rgba(24, 30, 44, 0.56)',
  'panel-border': 'rgba(255, 255, 255, 0.10)',
  'panel-inset': 'rgba(255, 255, 255, 0.055)',
  'panel-inset-strong': 'rgba(255, 255, 255, 0.09)',
  'signal-vermilion': '#E5532D',
  'signal-emerald': '#16A34A',
  'signal-amber': '#D97706',
  'bg-from': '#212A40',
  'bg-mid': '#455477',
  'bg-to': '#455477',
  'cloud-1': 'rgba(255, 255, 255, 0.10)',
  'cloud-2': 'rgba(255, 255, 255, 0.05)',
  'cloud-3': 'rgba(255, 255, 255, 0.07)',
  horizon: 'rgba(9, 12, 20, 0.72)',
  'grain-opacity': 0.04,
  'avatar-bg': '#141517',
  'avatar-fg': '#FFFFFF',
  'hark-card-bg': 'rgba(21, 23, 28, 0.92)',
  'hark-card-border': 'rgba(255, 255, 255, 0.10)',
  surface: '#15171CE0',
  'surface-solid': '#15171C',
};

export const light = {
  text: '#141517',
  'text-secondary': '#3B424E',
  'text-muted': '#515B6B',
  card: 'rgba(255, 255, 255, 0.74)',
  'card-hover': 'rgba(255, 255, 255, 0.88)',
  border: 'rgba(255, 255, 255, 0.84)',
  'border-strong': 'rgba(20, 21, 23, 0.18)',
  glass: 'rgba(255, 255, 255, 0.50)',
  accent: '#141517',
  'accent-ink': '#FFFFFF',
  'chrome-active-bg': '#141517',
  'chrome-active-ink': '#FFFFFF',
  'chrome-pill-bg': 'rgba(255, 255, 255, 0.90)',
  'chrome-pill-border': 'rgba(20, 21, 23, 0.10)',
  'chrome-inactive': '#515B6B',
  'chrome-control-border': 'rgba(255, 255, 255, 0.80)',
  'bubble-assistant': '#FFFFFF',
  'bubble-user': 'rgba(255, 255, 255, 0.36)',
  'composer-bg': 'rgba(255, 255, 255, 0.92)',
  'composer-border': 'rgba(255, 255, 255, 0.84)',
  'panel-bg': 'rgba(255, 255, 255, 0.50)',
  'panel-border': 'rgba(255, 255, 255, 0.68)',
  'panel-inset': 'rgba(255, 255, 255, 0.56)',
  'panel-inset-strong': 'rgba(255, 255, 255, 0.78)',
  'signal-vermilion': '#E5532D',
  'signal-emerald': '#16A34A',
  'signal-amber': '#D97706',
  'bg-from': '#6991BB',
  'bg-mid': '#9BB8D8',
  'bg-to': '#CFDCEB',
  'cloud-1': 'rgba(255, 255, 255, 0.94)',
  'cloud-2': 'rgba(238, 243, 249, 0.62)',
  'cloud-3': 'rgba(255, 255, 255, 0.78)',
  horizon: 'rgba(20, 21, 23, 0.10)',
  'grain-opacity': 0.025,
  'avatar-bg': '#141517',
  'avatar-fg': '#FFFFFF',
  'hark-card-bg': 'rgba(255, 255, 255, 0.74)',
  'hark-card-border': 'rgba(255, 255, 255, 0.84)',
  surface: 'rgba(255, 255, 255, 0.74)',
  'surface-solid': '#FFFFFF',
};

export type ThemeTokens = typeof dark;

export const themes: Record<ThemeName, ThemeTokens> = { dark, light };

/** Radius tokens from tokens.css (`--r-*`), in px. */
export const radius = {
  'r-squircle-sm': 18,
  'r-squircle-md': 20,
  'r-squircle-lg': 24,
  'r-squircle-xl': 28,
  'r-inner': 12,
  'r-control': 14,
  'r-card': 28,
} as const;

/** System scheme query behind a structural type (no DOM lib needed). */
type SystemThemeQuery = {
  matches: boolean;
  addEventListener: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  removeEventListener: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
};

type MatchMediaWindow = {
  matchMedia?: (query: string) => SystemThemeQuery;
};

function matchMediaQuery(): SystemThemeQuery | undefined {
  const host = globalThis as { window?: MatchMediaWindow };
  try {
    return host.window?.matchMedia?.('(prefers-color-scheme: dark)');
  } catch {
    return undefined;
  }
}

/**
 * System theme as one module-level store.
 *
 * Every consumer reads the same snapshot, so the whole app resolves the same
 * scheme on the first render, and a matchMedia or Appearance change notifies
 * React once instead of per-hook state that hydration can strand.
 */
type ThemeListener = () => void;

const themeListeners = new Set<ThemeListener>();

function readSystemTheme(): ThemeName {
  if (Platform.OS === 'web') {
    const query = matchMediaQuery();
    if (query) return query.matches ? 'dark' : 'light';
  }
  const scheme = Appearance.getColorScheme();
  return scheme === 'light' ? 'light' : 'dark';
}

let systemThemeSnapshot: ThemeName = readSystemTheme();
let themeOverride: ThemeName | null = null;

function effectiveThemeSnapshot(): ThemeName {
  return themeOverride ?? systemThemeSnapshot;
}

export function setThemeOverride(next: ThemeName | null): void {
  if (next === themeOverride) return;
  themeOverride = next;
  themeListeners.forEach((listener) => listener());
}

function notifySystemTheme(): void {
  const next = readSystemTheme();
  if (next === systemThemeSnapshot) return;
  systemThemeSnapshot = next;
  themeListeners.forEach((listener) => listener());
}

function subscribeSystemTheme(listener: ThemeListener): () => void {
  // Re-read on subscribe: the scheme can change between module load and mount.
  systemThemeSnapshot = readSystemTheme();
  themeListeners.add(listener);
  if (Platform.OS === 'web') {
    const query = matchMediaQuery();
    query?.addEventListener('change', notifySystemTheme);
    return () => {
      themeListeners.delete(listener);
      query?.removeEventListener('change', notifySystemTheme);
    };
  }
  const subscription = Appearance.addChangeListener(() => notifySystemTheme());
  return () => {
    themeListeners.delete(listener);
    subscription.remove();
  };
}

/** Reads the effective colour scheme (explicit override or system) and returns the matching token set. */
export function useTheme(): { theme: ThemeName; colors: ThemeTokens } {
  const theme = useSyncExternalStore(
    subscribeSystemTheme,
    effectiveThemeSnapshot,
    () => 'light' as ThemeName,
  );

  // Test marker: lets the preview verify which theme the hook resolved.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.dataset.vigilTheme = theme;
    }
  }, [theme]);

  return { theme, colors: themes[theme] };
}
