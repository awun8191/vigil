/**
 * Message rows: day divider, user bubble (right, ~65%), assistant bubble
 * (left, blur 18 where available), attachment chips, MessageMeta.
 * Entrance: spring stiffness 480 / damping 20 / mass 0.9 with 0.07s
 * stagger; reduced motion collapses to a 0.2s opacity fade.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, {
  Easing,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Check, Copy, FileText, ThumbsDown } from 'lucide-react-native';

import { ChatMarkdown } from './ChatMarkdown';
import { chatToken } from './chatTokens';
import type { ChatMessage } from './fixtures';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';

export interface RowPalette {
  theme: ThemeName;
  colors: ThemeTokens;
}

function useEntrance(index: number) {
  // Web: initialise to the final state so content is visible even if the
  // Reanimated web runtime never runs an animation.
  const opacity = useSharedValue(Platform.OS === 'web' ? 1 : 0);
  const translateY = useSharedValue(Platform.OS === 'web' ? 0 : 12);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    // Web: no Reanimated entrance is scheduled; final state is already set.
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (!mounted) return;
      setReduced(value);
      const delayMs = index * 70;
      if (value) {
        opacity.value = withDelay(delayMs, withTiming(1, { duration: 200 }));
        translateY.value = 0;
      } else {
        opacity.value = withDelay(
          delayMs,
          withSpring(1, { stiffness: 480, damping: 20, mass: 0.9 }),
        );
        translateY.value = withDelay(
          delayMs,
          withSpring(0, { stiffness: 480, damping: 20, mass: 0.9 }),
        );
      }
    }).catch(() => false);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  return { animated: useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  })), reduced };
}

export function DayDivider({ label, colors }: { label: string; colors: ThemeTokens }) {
  return (
    <View style={styles.dividerRow}>
      <View style={[styles.dividerRule, { backgroundColor: colors.border }]} />
      <View style={[styles.dividerPill, { backgroundColor: colors['panel-inset'] }]}>
        <Text style={[styles.dividerText, { color: colors['text-muted'] }]}>
          {label}
        </Text>
      </View>
      <View style={[styles.dividerRule, { backgroundColor: colors.border }]} />
    </View>
  );
}

function AttachmentChip({
  name,
  palette,
}: {
  name: string;
  palette: Pick<RowPalette, 'theme'>;
}) {
  void palette;
  // Attachment variant: dark primary fill (btn-primary-bg/ink), 52px tall.
  return (
    <View style={styles.chip}>
      <FileText size={17} strokeWidth={1.65} color="rgba(255,255,255,0.85)" />
      <Text style={styles.chipText} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

function MessageMeta({
  time,
  role,
  colors,
  sending,
}: {
  time: string;
  role: 'user' | 'assistant';
  colors: ThemeTokens;
  sending?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [reported, setReported] = useState(false);

  const onCopy = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <View style={[styles.metaRow, role === 'user' ? styles.metaEnd : styles.metaStart]}>
      <Text style={[styles.metaText, { color: colors['text-muted'] }]}>{time}</Text>
      {sending ? null : (
        <>
          <Text style={[styles.metaText, { color: colors['text-muted'] }]}>·</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? 'Copied message' : 'Copy message'}
            onPress={onCopy}
            style={styles.metaAction}
          >
            {copied ? (
              <Check size={11} strokeWidth={2} color={colors.text} />
            ) : (
              <Copy size={11} strokeWidth={1.5} color={colors['text-muted']} />
            )}
            <Text
              style={[
                styles.metaText,
                { color: copied ? colors.text : colors['text-muted'] },
              ]}
            >
              {copied ? 'Copied' : 'Copy'}
            </Text>
          </Pressable>
          {role === 'assistant' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Report miss"
              onPress={() => setReported((v) => !v)}
              style={styles.metaAction}
            >
              <ThumbsDown size={11} strokeWidth={1.5} color={colors['text-muted']} />
              <Text style={[styles.metaText, { color: colors['text-muted'] }]}>
                {reported ? 'Reported' : 'Report miss'}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

export function UserMessage({
  message,
  index,
  palette,
}: {
  message: ChatMessage;
  index: number;
  palette: RowPalette;
}) {
  const { theme, colors } = palette;
  const { animated } = useEntrance(index);
  return (
    <Animated.View style={animated} exiting={FadeOut.duration(200)}>
      <View style={styles.userRow}>
        <View style={styles.userColumn}>
          {message.attachments ? (
            <View style={styles.attachRow}>
              {message.attachments.map((a) => (
                <AttachmentChip key={a.name} name={a.name} palette={{ theme }} />
              ))}
            </View>
          ) : null}
          <View
            style={[
              styles.bubble,
              styles.userBubble,
              {
                backgroundColor: colors['bubble-user'],
                borderColor: chatToken(theme, 'bubble-user-border'),
              },
            ]}
          >
            <Text style={[styles.body, { color: colors.text }]}>{message.text}</Text>
          </View>
          <MessageMeta time={message.time} role="user" colors={colors} sending={message.sending} />
        </View>
      </View>
    </Animated.View>
  );
}

export function AssistantMessage({
  message,
  index,
  palette,
  children,
}: {
  message: ChatMessage;
  index: number;
  palette: RowPalette;
  children?: React.ReactNode;
}) {
  const { theme, colors } = palette;
  const { animated } = useEntrance(index);
  const markdownPalette = {
    theme,
    text: colors.text,
    secondary: colors['text-secondary'],
    muted: colors['text-muted'],
    border: colors.border,
    insetStrong: colors['panel-inset-strong'],
  };
  return (
    <Animated.View style={animated} exiting={FadeOut.duration(200)}>
      <View style={styles.assistantRow}>
        <View style={styles.assistantColumn}>
          {children}
          <View
            style={[
              styles.bubble,
              styles.assistantBubble,
              {
                backgroundColor: colors['bubble-assistant'],
                borderColor: chatToken(theme, 'bubble-assistant-border'),
              },
            ]}
          >
            {theme === 'dark' ? (
              <BlurView intensity={18} tint="dark" style={styles.blurFill} />
            ) : null}
            <ChatMarkdown
              content={message.text}
              palette={markdownPalette}
              code={message.codeBlock}
            />
          </View>
          <MessageMeta time={message.time} role="assistant" colors={colors} />
        </View>
      </View>
    </Animated.View>
  );
}

/** Streaming row: assistant bubble + 2px pulsing caret. */
export function StreamingRow({
  text,
  palette,
  reduced,
}: {
  text: string;
  palette: RowPalette;
  reduced: boolean;
}) {
  const { theme, colors } = palette;
  const caret = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    caret.value = withTiming(0.25, { duration: 1000, easing: Easing.inOut(Easing.ease) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  const caretStyle = useAnimatedStyle(() => ({ opacity: caret.value }));
  return (
    <View style={styles.assistantRow}>
      <View style={styles.streamColumn}>
        <View
          style={[
            styles.bubble,
            styles.streamBubble,
            {
              backgroundColor: colors['bubble-assistant'],
              borderColor: chatToken(theme, 'bubble-assistant-border'),
            },
          ]}
        >
          <Text style={[styles.body, { color: colors.text }]}>
            {text}
            <Animated.View style={[styles.caret, { backgroundColor: colors.text }, caretStyle]} />
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 20,
  },
  dividerRule: {
    flex: 1,
    height: 1,
  },
  dividerPill: {
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dividerText: {
    fontSize: 10.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 1.05,
  },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    width: '100%',
  },
  userColumn: {
    width: '65%',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 6,
  },
  assistantRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    width: '100%',
  },
  assistantColumn: {
    width: '100%',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 6,
  },
  streamColumn: {
    width: '88%',
    flexDirection: 'column',
    gap: 8,
  },
  bubble: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  userBubble: {
    borderWidth: 1,
    borderRadius: 16,
    borderBottomRightRadius: 8,
    maxWidth: '100%',
  },
  assistantBubble: {
    borderWidth: 1,
    borderRadius: 16,
    borderBottomLeftRadius: 8,
    maxWidth: '100%',
    width: '100%',
  },
  streamBubble: {
    borderWidth: 1,
    borderRadius: 16,
    borderBottomLeftRadius: 7,
    maxWidth: '100%',
  },
  blurFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  body: {
    fontSize: 14,
    lineHeight: 22.4,
  },
  attachRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 52,
    maxWidth: 280,
    borderRadius: 22,
    paddingHorizontal: 16,
    backgroundColor: '#15171C',
  },
  chipText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    color: '#FFFFFF',
    minWidth: 0,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  metaEnd: { justifyContent: 'flex-end' },
  metaStart: { justifyContent: 'flex-start' },
  metaText: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  metaAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 9999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  caret: {
    width: 2,
    height: 15,
  },
});
