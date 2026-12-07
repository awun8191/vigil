/**
 * Chat screen: keyboard-aware message stream with inline thinking pill,
 * inline approval cards (rendered inside the conversation flow rather than a
 * separate panel), auto-scroll on send/stream, jump-to-bottom button, and
 * composer docked above the bottom safe area.
 */
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertCircle, ArrowDown, X } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import { useAppearanceStore } from '@/components/settings/appearanceStore';
import { AssistantMessage, DayDivider, StreamingRow, UserMessage } from '@/components/chat/MessageRow';
import { ThinkingCapsule } from '@/components/chat/ThinkingCapsule';
import { InlineApprovalCard } from '@/components/chat/InlineApprovalCard';
import { LiveBrowserCard } from '@/components/chat/LiveBrowserCard';
import type { BrowserPreview } from '@/components/chat/LiveBrowserCard';
import { buildBrowserPreviews } from '@/components/chat/browserPreviews';
import { apiRequest, artifactStreamUrl, getArtifactAuthHeaders, listRunArtifacts } from '@/lib/api';
import { Composer } from '@/components/chat/Composer';
import { EmptyState } from '@/components/chat/EmptyState';
import { chatToken } from '@/components/chat/chatTokens';
import { useChatFeed } from '@/components/chat/useChatFeed';

function timeOfDayGreeting(hour: number): string {
  if (hour < 5) return 'Late night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function ChatScreen() {
  const { theme, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const showReasoning = useAppearanceStore((s) => s.showReasoning);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const metrics = useRef({ y: 0, height: 0, content: 0 });
  const initialScrolledRef = useRef(false);
  const [showJump, setShowJump] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const feed = useChatFeed();
  // Preview rows are tagged with the run that produced them, so a run change
  // empties the view by derivation instead of a setState inside an effect.
  const [previewState, setPreviewState] = useState<{
    runId: string | null;
    items: BrowserPreview[];
  }>({ runId: null, items: [] });
  const browserPreviews =
    previewState.runId === feed.activeRunId ? previewState.items : [];
  const [takeOverBusy, setTakeOverBusy] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  // Resolve browser tool steps to screenshot previews for the active run.
  // Polls steps + artifacts while streaming so the preview appears alongside
  // incremental text; screenshotUri is the authenticated artifact stream URL,
  // headers come from the session token (no secrets in the view layer).
  useEffect(() => {
    const runId = feed.activeRunId;
    if (!runId) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const [stepsRaw, artifactsRaw] = await Promise.all([
          apiRequest<unknown>(`/runs/${runId}/steps`, { timeoutMs: 10_000 }).catch(() => null),
          listRunArtifacts(runId).catch(() => []),
        ]);
        if (cancelled || stepsRaw === null) return;
        const steps = Array.isArray(stepsRaw)
          ? stepsRaw
              .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
              .map((s) => ({
                step_number: typeof s['step_number'] === 'number' ? (s['step_number'] as number) : 0,
                event_type: typeof s['event_type'] === 'string' ? (s['event_type'] as string) : '',
                payload:
                  s['payload'] !== null && typeof s['payload'] === 'object'
                    ? (s['payload'] as Record<string, unknown>)
                    : {},
              }))
          : [];
        const artifacts = artifactsRaw.map((a) => ({
          id: a.id,
          path: a.path ?? '',
        }));
        const built = buildBrowserPreviews(steps, artifacts);
        if (!cancelled && built.length > 0) {
          setPreviewState({
            runId,
            items: built.map((p) => ({
              ...p,
              screenshotUri: p.screenshotArtifactId ? artifactStreamUrl(p.screenshotArtifactId) : null,
              history: p.history.map((h) => ({
                ...h,
                screenshotUri: h.screenshotArtifactId
                  ? artifactStreamUrl(h.screenshotArtifactId)
                  : null,
              })),
            })),
          });
        }
      } catch {
        // Preview is best-effort; streaming text still renders without it.
      }
    };
    void load();
    // Preview poll stays on a slow 5s cadence even while streaming so SSE
    // deltas remain the single fast driver and we avoid a 2s poll stacking
    // setState on top of every token flush.
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [feed.activeRunId, feed.streaming]);

  const isNearBottom = () => {
    const { y, height, content } = metrics.current;
    return content - (y + height) <= 180;
  };

  const updateJump = () => {
    const { y, height, content } = metrics.current;
    setShowJump(content - (y + height) > 240);
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    metrics.current.y = contentOffset.y;
    metrics.current.height = layoutMeasurement.height;
    updateJump();
  };

  const jumpToLatest = (animated = !reduceMotion) => {
    scrollRef.current?.scrollToEnd({ animated });
  };

  const handleElementTap = (target: { selector: string; x: number; y: number; label: string }) => {
    const runId = feed.activeRunId;
    if (!runId) return;
    const instruction = target.selector
      ? `Click ${target.selector} (${target.label}) at (${target.x}, ${target.y})`
      : `Click at (${target.x}, ${target.y})`;
    void apiRequest(`/runs/${runId}/steer`, {
      method: 'POST',
      body: { instruction, priority: 'urgent' },
    }).catch(() => {});
  };

  const handleTakeOver = (url: string) => {
    const runId = feed.activeRunId;
    if (!runId || takeOverBusy) return;
    setTakeOverBusy(true);
    void (async () => {
      try {
        await apiRequest(`/runs/${runId}/steer`, {
          method: 'POST',
          body: {
            instruction:
              'Pause browser actions, the user is taking over the live browser. Do not click or type until the user hands control back.',
            priority: 'urgent',
          },
        }).catch(() => {});
        const { openBrowserAsync } = await import('expo-web-browser');
        await openBrowserAsync(url).catch(() => {});
      } finally {
        await apiRequest(`/runs/${runId}/steer`, {
          method: 'POST',
          body: {
            instruction: 'The user closed the live browser takeover, resume from the current page snapshot.',
            priority: 'normal',
          },
        }).catch(() => {});
        setTakeOverBusy(false);
      }
    })();
  };

  const messages = feed.messages;
  const messageCount = messages?.length ?? 0;
  const approvals = feed.runState?.approvals ?? [];
  const awaitingAnswer = approvals.some(
    (a) => a.decided === 'pending' && a.tool === 'ask_user',
  );
  const activeSummary = feed.streaming
    ? (feed.capsuleSummary ?? 'Thinking...')
    : feed.sending
      ? 'Thinking...'
      : null;

  // Auto-scroll when a new message is appended, sending starts, or approvals appear.
  useEffect(() => {
    if (messageCount > 0 || feed.sending || feed.streaming || approvals.length > 0) {
      const animated = initialScrolledRef.current && !reduceMotion;
      initialScrolledRef.current = true;
      const timer = setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated });
      }, 40);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [messageCount, feed.sending, feed.streaming, approvals.length, reduceMotion]);

  const now = new Date();
  const dateLine = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const showEmpty =
    !feed.loading && messages !== null && messages.length === 0 && !feed.streaming && !feed.sending;
  let lastDay: string | null = null;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={(_, height) => {
          metrics.current.content = height;
          if ((feed.streaming || feed.sending) && isNearBottom()) {
            scrollRef.current?.scrollToEnd({ animated: false });
          }
          updateJump();
        }}
        contentContainerStyle={[
          styles.column,
          {
            paddingTop: insets.top + 82,
            paddingBottom: 20,
            flexGrow: 1,
          },
        ]}
      >
        {messages === null && feed.loading ? (
          <View style={styles.loadingCenter}>
            <ActivityIndicator size="small" color={colors['text-muted']} />
            <Text style={[styles.loadingText, { color: colors['text-muted'] }]}>
              Loading conversation...
            </Text>
          </View>
        ) : showEmpty || messages === null ? (
          <EmptyState
            colors={colors}
            greeting={timeOfDayGreeting(now.getHours())}
            dateLine={dateLine}
          />
        ) : (
          messages.map((message, index) => {
            const showDay =
              typeof message.day === 'string' &&
              message.day.length > 0 &&
              message.day !== lastDay;
            lastDay = message.day ?? lastDay;
            const stepCount = message.steps?.length ?? 0;
            return (
              <View key={message.id}>
                {showDay && message.day ? (
                  <DayDivider label={message.day} colors={colors} />
                ) : null}
                {message.role === 'user' ? (
                  <UserMessage
                    message={message}
                    index={index}
                    palette={{ theme, colors }}
                  />
                ) : (
                  <AssistantMessage
                    message={message}
                    index={index}
                    palette={{ theme, colors }}
                  >
                    {stepCount > 0 && message.steps ? (
                      <ThinkingCapsule
                        steps={message.steps}
                        colors={colors}
                        summary={`Executed ${stepCount} action${stepCount === 1 ? '' : 's'}`}
                        active={false}
                        defaultOpen={false}
                      />
                    ) : null}
                  </AssistantMessage>
                )}
              </View>
            );
          })
        )}

        {activeSummary ? (
          <ThinkingCapsule
            steps={feed.runState?.steps ?? []}
            colors={colors}
            summary={activeSummary}
            active
            defaultOpen={showReasoning && (feed.runState?.steps.length ?? 0) > 0}
            progressKey={`${feed.streamedText.length}:${feed.runState?.steps.length ?? 0}:${activeSummary}`}
          />
        ) : null}

        {feed.streaming && feed.streamedText.length > 0 ? (
          <StreamingRow
            text={feed.streamedText}
            palette={{ theme, colors }}
            reduced={reduceMotion}
          />
        ) : null}

        {browserPreviews.length > 0 ? (
          <View style={{ width: '100%', gap: 8 }}>
            {browserPreviews.map((preview) => (
              <LiveBrowserCard
                key={preview.id}
                preview={preview}
                live={feed.streaming}
                colors={colors}
                theme={theme}
                imageHeaders={getArtifactAuthHeaders()}
                onElementTap={handleElementTap}
                onTakeOver={handleTakeOver}
                takeOverBusy={takeOverBusy}
              />
            ))}
          </View>
        ) : null}

        {/* Approvals and A2UI question cards render inline inside the conversation stream */}
        {approvals.length > 0 ? (
          <View testID="approval-queue" style={styles.inlineApprovals}>
            {approvals.map((approval) => (
              <InlineApprovalCard
                key={approval.approvalId}
                tool={approval.tool}
                args={approval.args}
                colors={colors}
                theme={theme}
                approvalId={approval.approvalId}
                decided={approval.decided}
                submittedAnswers={approval.submittedAnswers}
                onDecide={feed.decideApproval}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>

      {feed.error ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.banner,
            {
              backgroundColor: chatToken(theme, 'signal-error-bg'),
              borderColor: chatToken(theme, 'signal-error-border'),
              bottom: insets.bottom + 88,
            },
          ]}
        >
          <AlertCircle
            size={15}
            strokeWidth={1.75}
            color={chatToken(theme, 'signal-error-text')}
          />
          <Text
            style={[styles.bannerText, { color: chatToken(theme, 'signal-error-text') }]}
          >
            {feed.error}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry"
            onPress={feed.retry}
            style={styles.bannerRetry}
          >
            <Text
              style={[
                styles.bannerRetryText,
                { color: chatToken(theme, 'signal-error-text') },
              ]}
            >
              Retry
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss error"
            onPress={feed.clearError}
            style={styles.bannerDismiss}
          >
            <X
              size={13}
              strokeWidth={1.8}
              color={chatToken(theme, 'signal-error-text')}
            />
          </Pressable>
        </View>
      ) : null}

      {showJump ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll to latest message"
          onPress={() => jumpToLatest()}
          style={({ pressed }) => [
            styles.jump,
            {
              backgroundColor: colors['surface-solid'],
              borderColor: colors.border,
              bottom: insets.bottom + 94,
            },
            pressed ? { opacity: 0.78 } : null,
          ]}
        >
          <ArrowDown size={16} strokeWidth={1.8} color={colors.text} />
        </Pressable>
      ) : null}

      <View
        testID="composer-dock"
        style={[styles.composerDock, { paddingBottom: Math.max(12, insets.bottom + 10) }]}
      >
        <Composer
          colors={colors}
          onSend={feed.send}
          onStop={feed.stop}
          sending={feed.sending}
          streaming={feed.streaming}
          awaitingAnswer={awaitingAnswer}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  column: {
    width: '100%',
    paddingHorizontal: 16,
    gap: 18,
  },
  loadingCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 48,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '500',
  },
  inlineApprovals: {
    width: '100%',
    gap: 8,
  },
  banner: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  bannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  bannerRetry: {
    borderRadius: 9999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  bannerRetryText: {
    fontSize: 12.5,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  bannerDismiss: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
  jump: {
    position: 'absolute',
    alignSelf: 'center',
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 9999,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  composerDock: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
});
