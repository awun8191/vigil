/**
 * Chat screen at phone width (390): full-width message column, assistant
 * bubbles left, user bubbles right (~65%), thinking capsule, inline approval
 * card, streaming row, jump-to-bottom button, and the composer pinned above
 * the bottom safe area. Live feed via `useChatFeed` (contract endpoints):
 * history rows render as bubbles, an empty history renders `EmptyState`,
 * initial load shows the capsule loading state, and failures surface the
 * error banner with retry.
 */
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  AccessibilityInfo,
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
import { AssistantMessage, DayDivider, StreamingRow, UserMessage } from '@/components/chat/MessageRow';
import { ThinkingCapsule } from '@/components/chat/ThinkingCapsule';
import { InlineApprovalCard } from '@/components/chat/InlineApprovalCard';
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
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const metrics = useRef({ y: 0, height: 0, content: 0 });
  const [showJump, setShowJump] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const feed = useChatFeed();

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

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

  const jumpToLatest = () => {
    scrollRef.current?.scrollToEnd({ animated: !reduceMotion });
  };

  const now = new Date();
  const dateLine = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const messages = feed.messages;
  const showEmpty =
    !feed.loading && messages !== null && messages.length === 0 && !feed.streaming;
  const approvals = feed.runState?.approvals ?? [];
  let lastDay: string | null = null;

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={(_, height) => {
          metrics.current.content = height;
          updateJump();
        }}
        contentContainerStyle={[
          styles.column,
          { paddingTop: 112, paddingBottom: 24 },
        ]}
      >
        {messages === null && feed.loading ? (
          <ThinkingCapsule steps={[]} colors={colors} summary="Thinking..." />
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
                      />
                    ) : null}
                  </AssistantMessage>
                )}
              </View>
            );
          })
        )}
        {feed.streaming && feed.capsuleSummary ? (
          <ThinkingCapsule
            steps={feed.runState?.steps ?? []}
            colors={colors}
            summary={feed.capsuleSummary}
          />
        ) : null}
        {feed.streaming && feed.streamedText.length > 0 ? (
          <StreamingRow
            text={feed.streamedText}
            palette={{ theme, colors }}
            reduced={reduceMotion}
          />
        ) : null}
      </ScrollView>
      {approvals.length > 0 ? (
        <View testID="approval-queue" style={styles.approvalQueue}>
          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.approvalQueueContent}
          >
            {approvals.map((approval) => (
              <InlineApprovalCard
                key={approval.approvalId}
                tool={approval.tool}
                args={approval.args}
                colors={colors}
                theme={theme}
                approvalId={approval.approvalId}
                onDecide={feed.decideApproval}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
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
          onPress={jumpToLatest}
          style={[
            styles.jump,
            {
              backgroundColor: colors['surface-solid'],
              borderColor: colors.border,
              bottom: insets.bottom + 112,
            },
          ]}
        >
          <ArrowDown size={16} strokeWidth={1.8} color={colors.text} />
        </Pressable>
      ) : null}
      <View testID="composer-dock" style={[styles.composerDock, { paddingBottom: insets.bottom + 16 }]}>
        <Composer colors={colors} onSend={feed.send} sending={feed.busy} />
      </View>
    </View>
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
    gap: 24,
  },
  approvalQueue: {
    flexShrink: 0,
    maxHeight: 320,
    marginBottom: 12,
    paddingHorizontal: 16,
  },
  approvalQueueContent: {
    paddingVertical: 2,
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
  },
  composerDock: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
});
