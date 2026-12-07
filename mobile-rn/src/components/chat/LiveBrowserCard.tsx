/**
 * LiveBrowserCard for React Native: compact browser preview mirroring
 * `web/src/components/chat/LiveBrowserCard.tsx` and
 * Flutter `live_browser_card.dart`, adapted for native constraints.
 *
 * Native has no iframe, so live view is screenshot first with an
 * in app browser fallback via `expo-web-browser`. Card shows a URL bar,
 * a 220px preview area, status pill, and an optional step timeline.
 * Props intentionally match the web preview shape (`url/title/screenshot/live`)
 * so the same run frame drives web, Flutter, and RN.
 */
import { useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { openBrowserAsync } from 'expo-web-browser';
import {
  AlertCircle,
  ExternalLink,
  Globe,
  Lock,
  Maximize2,
} from 'lucide-react-native';

import { chatToken } from './chatTokens';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';

/**
 * Current time, refreshed once per interval bucket.
 *
 * useSyncExternalStore keeps the clock read out of render: the snapshot stays
 * the same inside one bucket, so a re-render cannot return an unstable value.
 */
function useNow(intervalMs: number): number {
  return useSyncExternalStore(
    (onChange) => {
      const id = setInterval(onChange, intervalMs);
      return () => clearInterval(id);
    },
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => 0,
  );
}

export interface BrowserElement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tag?: string | null;
  text?: string | null;
  selector?: string | null;
}

export interface BrowserViewport {
  width: number;
  height: number;
}

export interface BrowserActionStep {
  id: string;
  toolName: string;
  label: string;
  url: string;
  status: 'running' | 'error' | 'success';
  screenshotUri?: string | null;
  elements?: BrowserElement[];
  viewport?: BrowserViewport | null;
}

export interface ElementTapTarget {
  id: string;
  selector: string;
  x: number;
  y: number;
  label: string;
}

export interface BrowserPreview {
  id: string;
  url: string;
  title: string | null;
  status: 'running' | 'error' | 'success';
  statusText: string;
  elementCount?: number;
  elements?: BrowserElement[];
  viewport?: BrowserViewport | null;
  liveViewUrl?: string | null;
  interactiveLiveViewUrl?: string | null;
  expiresAt?: string | null;
  /** Direct image URI for the screenshot, resolved by the caller from artifact download. */
  screenshotUri?: string | null;
  /** Optional per step screenshot override, falls back to preview screenshotUri. */
  screenshotArtifactId?: string | null;
  error?: string | null;
  history?: BrowserActionStep[];
}

function hostOf(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.host || url;
  } catch {
    return url;
  }
}

function stripScheme(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}

function isHttps(url: string): boolean {
  return /^https:\/\//i.test(url);
}

function StatusPill({
  status,
  label,
  colors,
  theme,
}: {
  status: BrowserPreview['status'];
  label: string;
  colors: ThemeTokens;
  theme: ThemeName;
}) {
  if (status === 'error') {
    return (
      <View
        style={[
          styles.pill,
          { backgroundColor: colors['signal-vermilion'] },
        ]}
      >
        <AlertCircle size={11} strokeWidth={2} color={chatToken(theme, 'on-vermilion')} />
        <Text style={[styles.pillText, { color: chatToken(theme, 'on-vermilion') }]}>
          {label}
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.pill, { backgroundColor: colors.text }]}>
      <View
        style={[
          styles.dot,
          { backgroundColor: colors['surface-solid'] },
        ]}
      />
      <Text style={[styles.pillText, { color: colors['surface-solid'] }]}>
        {label}
      </Text>
    </View>
  );
}

export function LiveBrowserCard({
  preview,
  live = false,
  colors,
  theme,
  imageHeaders,
  onElementTap,
  onTakeOver,
  takeOverBusy = false,
}: {
  preview: BrowserPreview;
  live?: boolean;
  colors: ThemeTokens;
  theme: ThemeName;
  imageHeaders?: Record<string, string>;
  onElementTap?: (target: ElementTapTarget) => void;
  onTakeOver?: (url: string) => void;
  takeOverBusy?: boolean;
}) {
  void live;
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [pendingTap, setPendingTap] = useState<ElementTapTarget | null>(null);

  const history = preview.history ?? [];
  const selectedStep = selectedStepId
    ? history.find((h) => h.id === selectedStepId) ?? null
    : null;
  const activeScreenshotUri =
    selectedStep?.screenshotUri ?? preview.screenshotUri ?? null;
  const activeElements = selectedStep?.elements ?? preview.elements ?? [];
  const activeViewport = selectedStep?.viewport ?? preview.viewport ?? null;
  const interactive =
    Boolean(onElementTap) &&
    Boolean(activeScreenshotUri) &&
    activeElements.length > 0 &&
    Boolean(activeViewport);

  const clearPendingOnStepChange = (id: string | null) => {
    setSelectedStepId(id);
    setPendingTap(null);
  };

  const displayUrl = preview.url ? stripScheme(preview.url) : 'about:blank';
  const host = preview.url ? hostOf(preview.url) : '';
  const canOpen = isHttps(preview.url);

  const openExternal = () => {
    if (!canOpen) return;
    void openBrowserAsync(preview.url);
  };

  const takeoverUrl =
    preview.interactiveLiveViewUrl && isHttps(preview.interactiveLiveViewUrl)
      ? preview.interactiveLiveViewUrl
      : preview.liveViewUrl && isHttps(preview.liveViewUrl)
        ? preview.liveViewUrl
        : null;
  const now = useNow(30_000);
  const expired = (() => {
    if (!preview.expiresAt) return true;
    const at = Date.parse(preview.expiresAt);
    return Number.isNaN(at) || at <= now;
  })();
  const canTakeOver = Boolean(takeoverUrl && !expired && onTakeOver);

  const statusLabel =
    preview.status === 'success'
      ? preview.statusText || 'Snapshot'
      : preview.status === 'running'
        ? preview.statusText || 'Running'
        : preview.statusText || 'Error';

  return (
    <View
      testID="live-browser-card"
      style={[
        styles.surface,
        {
          backgroundColor: colors['hark-card-bg'] ?? colors.card,
          borderColor: colors['hark-card-border'] ?? colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.topBar,
          {
            borderBottomColor: colors.border,
            backgroundColor: colors['surface-solid'],
          },
        ]}
      >
        <View
          style={[
            styles.urlPill,
            { backgroundColor: colors['panel-inset-strong'] },
          ]}
        >
          <Lock size={11} strokeWidth={1.75} color={colors['text-muted']} />
          <Text
            style={[styles.urlText, { color: colors.text }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {displayUrl}
          </Text>
        </View>

        {(preview.elementCount ?? 0) > 0 ? (
          <View style={[styles.countChip, { backgroundColor: colors['panel-inset'] }]}>
            <Text style={[styles.countText, { color: colors['text-muted'] }]}>
              {preview.elementCount}
            </Text>
          </View>
        ) : null}

        {canOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${host || 'page'} in browser, view-only copy`}
            onPress={openExternal}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: chatToken(theme, 'verb-pill-bg') },
              pressed ? { opacity: 0.8 } : null,
            ]}
          >
            <ExternalLink
              size={12}
              strokeWidth={2}
              color={chatToken(theme, 'verb-pill-text')}
            />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            canOpen
              ? 'Open page in browser, view-only copy outside the agent session'
              : 'Open page in browser, unavailable for this URL'
          }
          onPress={openExternal}
          disabled={!canOpen}
          style={({ pressed }) => [
            styles.fullButton,
            { backgroundColor: chatToken(theme, 'verb-pill-bg') },
            pressed && canOpen ? { opacity: 0.8 } : null,
            !canOpen ? { opacity: 0.5 } : null,
          ]}
        >
          <Maximize2
            size={11}
            strokeWidth={2}
            color={chatToken(theme, 'verb-pill-text')}
          />
          <Text
            style={[
              styles.fullText,
              { color: chatToken(theme, 'verb-pill-text') },
            ]}
          >
            Open page
          </Text>
        </Pressable>
        {canTakeOver ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take over live browser, pauses agent first"
            disabled={takeOverBusy}
            onPress={() => {
              if (takeoverUrl) onTakeOver?.(takeoverUrl);
            }}
            style={({ pressed }) => [
              styles.fullButton,
              { backgroundColor: chatToken(theme, 'verb-pill-bg') },
              pressed && !takeOverBusy ? { opacity: 0.8 } : null,
              takeOverBusy ? { opacity: 0.5 } : null,
            ]}
          >
            <Text
              style={[
                styles.fullText,
                { color: chatToken(theme, 'verb-pill-text') },
              ]}
            >
              {takeOverBusy ? 'Pausing...' : 'Take over'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {canTakeOver ? (
        <View style={styles.sessionNote}>
          <Text style={[styles.sessionNoteText, { color: colors['text-muted'] }]}>
            {takeOverBusy
              ? 'Pausing the agent, then opening the live session...'
              : 'Take over pauses the agent and opens the live session.'}
          </Text>
        </View>
      ) : canOpen ? (
        <View style={styles.sessionNote}>
          <Text style={[styles.sessionNoteText, { color: colors['text-muted'] }]}>
            View-only copy, opens outside the agent session.
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.viewport,
          { backgroundColor: colors['surface-solid'] },
        ]}
        onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)}
      >
        {activeScreenshotUri ? (
          <Pressable
            accessibilityRole={interactive ? 'button' : undefined}
            accessibilityLabel={
              interactive
                ? 'Browser screenshot, tap an element to click it'
                : (preview.title ? `Browser preview: ${preview.title}` : 'Browser preview')
            }
            disabled={!interactive}
            onPress={(event) => {
              if (!interactive || !activeViewport || layoutWidth <= 0) return;
              const { locationX, locationY } = event.nativeEvent;
              const vx = (locationX / layoutWidth) * activeViewport.width;
              const vy = (locationY / PREVIEW_HEIGHT) * activeViewport.height;
              let best: BrowserElement | null = null;
              let bestDist = Number.POSITIVE_INFINITY;
              for (const el of activeElements) {
                const dx = el.x - vx;
                const dy = el.y - vy;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < bestDist) {
                  bestDist = dist;
                  best = el;
                }
              }
              if (best && bestDist <= 60) {
                const label =
                  (best.text && best.text.length > 0 ? best.text : best.id).slice(0, 40);
                setPendingTap({
                  id: best.id,
                  selector: best.selector ?? best.id,
                  x: Math.round(best.x),
                  y: Math.round(best.y),
                  label,
                });
              } else {
                setPendingTap({
                  id: `xy-${Math.round(vx)}-${Math.round(vy)}`,
                  selector: '',
                  x: Math.round(vx),
                  y: Math.round(vy),
                  label: `(${Math.round(vx)}, ${Math.round(vy)})`,
                });
              }
            }}
          >
            <Image
              source={
                imageHeaders && Object.keys(imageHeaders).length > 0
                  ? { uri: activeScreenshotUri, headers: imageHeaders }
                  : { uri: activeScreenshotUri }
              }
              style={styles.shot}
              contentFit="cover"
              contentPosition="top center"
              transition={200}
              accessibilityLabel={
                preview.title ? `Browser preview: ${preview.title}` : 'Browser preview'
              }
            />
            {pendingTap && activeViewport && layoutWidth > 0 ? (
              <View
                pointerEvents="none"
                style={[
                  styles.tapMarker,
                  {
                    left:
                      (pendingTap.x / activeViewport.width) * layoutWidth - TAP_MARKER_SIZE / 2,
                    top:
                      (pendingTap.y / activeViewport.height) * PREVIEW_HEIGHT -
                      TAP_MARKER_SIZE / 2,
                    borderColor: chatToken(theme, 'verb-pill-bg'),
                  },
                ]}
              />
            ) : null}
          </Pressable>
        ) : (
          <View style={styles.empty}>
            {preview.status === 'error' ? (
              <AlertCircle
                size={20}
                strokeWidth={1.7}
                color={colors['signal-vermilion']}
              />
            ) : (
              <Globe size={20} strokeWidth={1.7} color={colors['text-muted']} />
            )}
            <Text style={[styles.emptyText, { color: colors['text-muted'] }]}>
              {preview.status === 'error'
                ? (preview.error ?? 'The browser could not open this page.')
                : host
                  ? `Opening ${host}...`
                  : 'Opening the browser...'}
            </Text>
          </View>
        )}

        {interactive && !pendingTap ? (
          <View style={styles.tapHint}>
            <Text style={[styles.tapHintText, { color: colors['text-muted'] }]}>
              Tap an element to click it
            </Text>
          </View>
        ) : null}

        {(preview.status === 'running' || preview.status === 'error') &&
        activeScreenshotUri &&
        !pendingTap ? (
          <View style={styles.statusOverlay}>
            <StatusPill
              status={preview.status}
              label={preview.status === 'error' ? 'Error' : statusLabel}
              colors={colors}
              theme={theme}
            />
          </View>
        ) : null}
      </View>

      {pendingTap ? (
        <View
          style={[
            styles.confirmBar,
            {
              backgroundColor: colors['panel-inset-strong'],
              borderColor: colors.border,
            },
          ]}
        >
          <Text
            style={[styles.confirmText, { color: colors.text }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            Click {pendingTap.label}?
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel element tap"
            onPress={() => setPendingTap(null)}
            style={({ pressed }) => [
              styles.confirmGhost,
              { borderColor: colors.border },
              pressed ? { opacity: 0.8 } : null,
            ]}
          >
            <Text style={[styles.confirmGhostText, { color: colors['text-muted'] }]}>
              Cancel
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Confirm click on ${pendingTap.label}`}
            onPress={() => {
              const target = pendingTap;
              setPendingTap(null);
              onElementTap?.(target);
            }}
            style={({ pressed }) => [
              styles.confirmPrimary,
              { backgroundColor: chatToken(theme, 'verb-pill-bg') },
              pressed ? { opacity: 0.85 } : null,
            ]}
          >
            <Text
              style={[
                styles.confirmPrimaryText,
                { color: chatToken(theme, 'verb-pill-text') },
              ]}
            >
              Click
            </Text>
          </Pressable>
        </View>
      ) : null}

      {preview.title ? (
        <View style={styles.titleRow}>
          <Text
            style={[styles.titleText, { color: colors['text-secondary'] }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {preview.title}
          </Text>
        </View>
      ) : null}

      {history.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.timeline}
        >
          {history.map((step, index) => {
            const isSelected = selectedStepId
              ? selectedStepId === step.id
              : index === history.length - 1;
            return (
              <Pressable
                key={step.id}
                accessibilityRole="button"
                accessibilityLabel={`Browser step ${index + 1}: ${step.label}`}
                onPress={() =>
                  clearPendingOnStepChange(
                    index === history.length - 1 ? null : step.id,
                  )
                }
                style={({ pressed }) => [
                  styles.stepChip,
                  {
                    backgroundColor: isSelected
                      ? chatToken(theme, 'verb-pill-bg')
                      : colors['panel-inset-strong'],
                  },
                  pressed ? { opacity: 0.85 } : null,
                ]}
              >
                <Text
                  style={[
                    styles.stepText,
                    {
                      color: isSelected
                        ? chatToken(theme, 'verb-pill-text')
                        : colors['text-muted'],
                    },
                  ]}
                  numberOfLines={1}
                >
                  {`${index + 1}. ${step.label}`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

export default LiveBrowserCard;

const PREVIEW_HEIGHT = 220;
const TAP_MARKER_SIZE = 28;

const styles = StyleSheet.create({
  surface: {
    width: '100%',
    marginVertical: 10,
    borderWidth: 1,
    borderRadius: 24,
    overflow: 'hidden',
  },
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  urlPill: {
    flex: 1,
    minWidth: 0,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 9999,
    paddingHorizontal: 12,
  },
  urlText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '500',
  },
  countChip: {
    borderRadius: 9999,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  countText: {
    fontSize: 10.5,
    fontFamily: 'monospace',
  },
  iconButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
  fullButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    borderRadius: 9999,
    paddingHorizontal: 12,
  },
  fullText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  sessionNote: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  sessionNoteText: {
    fontSize: 11,
    lineHeight: 15,
  },
  viewport: {
    height: PREVIEW_HEIGHT,
    width: '100%',
    position: 'relative',
  },
  shot: {
    width: '100%',
    height: PREVIEW_HEIGHT,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 32,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  statusOverlay: {
    position: 'absolute',
    right: 12,
    bottom: 12,
  },
  tapMarker: {
    position: 'absolute',
    width: TAP_MARKER_SIZE,
    height: TAP_MARKER_SIZE,
    borderRadius: TAP_MARKER_SIZE / 2,
    borderWidth: 2,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  tapHint: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  tapHintText: {
    fontSize: 11,
    fontWeight: '500',
  },
  confirmBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  confirmText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    fontWeight: '600',
  },
  confirmGhost: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  confirmGhostText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  confirmPrimary: {
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  confirmPrimaryText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    borderRadius: 9999,
    paddingHorizontal: 12,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 9999,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  titleRow: {
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  titleText: {
    fontSize: 12,
    lineHeight: 16,
  },
  timeline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stepChip: {
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 6,
    maxWidth: 220,
  },
  stepText: {
    fontSize: 11,
    fontWeight: '500',
  },
});
