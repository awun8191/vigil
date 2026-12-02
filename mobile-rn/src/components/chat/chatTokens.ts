/**
 * Chat-only token supplement. Values are verbatim from
 * web/src/styles/tokens.css (see docs/mobile-rn-ui-inventory/chat.md §17).
 * TODO(api): move these keys into mobile-rn/src/theme/tokens.ts so every
 * screen shares one theme module.
 */
import type { ThemeName } from '@/theme/tokens';

const supplement = {
  dark: {
    'bubble-user-border': 'rgba(255, 255, 255, 0.14)',
    'bubble-assistant-border': 'rgba(255, 255, 255, 0.10)',
    'composer-shadow': '0 18px 44px rgba(9, 12, 20, 0.45)',
    'btn-primary-bg': '#FFFFFF',
    'btn-primary-ink': '#141517',
    'verb-pill-bg': '#FFFFFF',
    'verb-pill-text': '#141517',
    'verb-pill-secondary-bg': 'rgba(255, 255, 255, 0.08)',
    'verb-pill-secondary-text': '#F5F7FA',
    'verb-pill-secondary-border': 'rgba(255, 255, 255, 0.14)',
    'approval-bg': 'rgba(21, 23, 28, 0.92)',
    'approval-border': 'rgba(255, 255, 255, 0.12)',
    'signal-error-bg': 'rgba(229, 83, 45, 0.12)',
    'signal-error-border': 'rgba(229, 83, 45, 0.30)',
    'signal-error-text': '#FF8B73',
    'on-vermilion': '#141517',
  },
  light: {
    'bubble-user-border': 'rgba(20, 21, 23, 0.07)',
    'bubble-assistant-border': 'rgba(20, 21, 23, 0.06)',
    'composer-shadow': '0 18px 44px rgba(20, 21, 23, 0.10)',
    'btn-primary-bg': '#141517',
    'btn-primary-ink': '#FFFFFF',
    'verb-pill-bg': '#141517',
    'verb-pill-text': '#FFFFFF',
    'verb-pill-secondary-bg': 'rgba(20, 21, 23, 0.05)',
    'verb-pill-secondary-text': '#141517',
    'verb-pill-secondary-border': 'rgba(20, 21, 23, 0.12)',
    'approval-bg': '#FFFFFF',
    'approval-border': 'rgba(255, 255, 255, 0.88)',
    'signal-error-bg': 'rgba(229, 83, 45, 0.10)',
    'signal-error-border': 'rgba(229, 83, 45, 0.28)',
    'signal-error-text': '#B42318',
    'on-vermilion': '#141517',
  },
} as const;

export type ChatTokenName = keyof (typeof supplement)['dark'];

export function chatToken(theme: ThemeName, name: ChatTokenName): string {
  return supplement[theme][name];
}
