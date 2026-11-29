import { create } from 'zustand';
import type { Theme } from '@/types';

const STORAGE_KEY = 'vigil.theme';
const REASONING_DETAILS_STORAGE_KEY = 'vigil.showReasoningDetails';

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' ? 'light' : 'dark';
}

function readInitialShowReasoningDetails(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(REASONING_DETAILS_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  // Keeps the mobile browser chrome and native form controls in step with the surface.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#000000');
}

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
  showReasoningDetails: boolean;
  setShowReasoningDetails: (show: boolean) => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: readInitialTheme(),
  showReasoningDetails: readInitialShowReasoningDetails(),

  setTheme(theme) {
    applyTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Preference persistence is optional. A failure only costs one toggle.
    }
    set({ theme });
  },

  toggle() {
    get().setTheme(get().theme === 'dark' ? 'light' : 'dark');
  },

  setShowReasoningDetails(show) {
    try {
      localStorage.setItem(REASONING_DETAILS_STORAGE_KEY, String(show));
    } catch {
      // Preference persistence is optional.
    }
    set({ showReasoningDetails: show });
  },
}));
