/**
 * Chat screen at phone width (390): full-width message column, assistant
 * bubbles left, user bubbles right (~65%), thinking capsule, inline approval
 * card, streaming row, jump-to-bottom button, and the composer pinned above
 * the bottom safe area. Fixture data only — TODO(api) for the live feed.
 */
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDown } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import { AssistantMessage, DayDivider, StreamingRow, UserMessage } from '@/components/chat/MessageRow';
import { ThinkingCapsule } from '@/components/chat/ThinkingCapsule';
import { InlineApprovalCard } from '@/components/chat/InlineApprovalCard';
import { Composer } from '@/components/chat/Composer';
import { EmptyState } from '@/components/chat/EmptyState';
import {
  FIXTURE_APPROVAL,
  FIXTURE_MESSAGES,
  FIXTURE_STEPS,
  FIXTURE_STREAMING_TEXT,
} from '@/components/chat/fixtures';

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

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={(_, height) => {
          metrics.current.content = height;
          updateJump();
        }}
        contentContainerStyle={[
          styles.column,
          { paddingTop: 112, paddingBottom: 176 },
        ]}
      >
        {FIXTURE_MESSAGES.length === 0 ? (
          <EmptyState
            colors={colors}
            greeting={timeOfDayGreeting(now.getHours())}
            dateLine={dateLine}
          />
        ) : (
          FIXTURE_MESSAGES.map((message, index) => (
            <View key={message.id}>
              {message.day ? (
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
                  {message.id === 'm4' ? (
                    <ThinkingCapsule
                      steps={FIXTURE_STEPS}
                      colors={colors}
                      summary="Synthesizing response..."
                    />
                  ) : null}
                </AssistantMessage>
              )}
            </View>
          ))
        )}
        <InlineApprovalCard
          tool={FIXTURE_APPROVAL.tool}
          args={FIXTURE_APPROVAL.args}
          colors={colors}
          theme={theme}
        />
        <StreamingRow
          text={FIXTURE_STREAMING_TEXT}
          palette={{ theme, colors }}
          reduced={reduceMotion}
        />
      </ScrollView>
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
      <View style={[styles.composerDock, { bottom: insets.bottom + 16 }]}>
        <Composer colors={colors} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  column: {
    width: '100%',
    paddingHorizontal: 16,
    gap: 24,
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
    position: 'absolute',
    left: 16,
    right: 16,
  },
});
