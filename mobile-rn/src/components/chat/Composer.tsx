/**
 * Composer: bottom pill with live Send / Steer / Answer submission and a
 * 1-tap Stop button whenever a run is active, matching web `InputPill.tsx`.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ArrowUp, Mic, Plus, Square } from 'lucide-react-native';

import type { ThemeTokens } from '@/theme/tokens';

export function Composer({
  colors,
  onSend,
  onStop,
  sending = false,
  streaming = false,
  awaitingAnswer = false,
}: {
  colors: ThemeTokens;
  onSend?: (text: string) => void;
  onStop?: () => void;
  sending?: boolean;
  streaming?: boolean;
  awaitingAnswer?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const hasText = draft.trim().length > 0;
  const sendDisabled = !hasText || sending;

  const submit = () => {
    const content = draft.trim();
    if (!content || sending) return;
    setDraft('');
    onSend?.(content);
  };

  const placeholder = awaitingAnswer
    ? 'Type an answer or message...'
    : streaming
      ? 'Steer Vigil...'
      : 'Message Vigil';

  return (
    <View
      style={[
        styles.surface,
        {
          backgroundColor: colors['composer-bg'],
          borderColor: colors['composer-border'],
        },
      ]}
    >
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Attach a file"
          style={styles.iconButton}
        >
          <Plus size={18} strokeWidth={1.6} color={colors['text-muted']} />
        </Pressable>
        <TextInput
          accessibilityLabel="Message Vigil"
          value={draft}
          onChangeText={setDraft}
          placeholder={placeholder}
          placeholderTextColor={colors['text-muted']}
          multiline
          maxLength={4000}
          style={[styles.input, { color: colors.text }]}
        />
        {!streaming ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Record voice"
            style={styles.iconButton}
          >
            <Mic size={17} strokeWidth={1.6} color={colors['text-muted']} />
          </Pressable>
        ) : null}

        {streaming && !hasText ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop run"
            onPress={onStop}
            style={({ pressed }) => [
              styles.send,
              { backgroundColor: colors['chrome-active-bg'] },
              pressed ? { transform: [{ scale: 0.92 }], opacity: 0.85 } : null,
            ]}
          >
            <Square
              size={12}
              strokeWidth={2.2}
              fill={colors['chrome-active-ink']}
              color={colors['chrome-active-ink']}
            />
          </Pressable>
        ) : (
          <View style={styles.actionGroup}>
            {streaming ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop run"
                onPress={onStop}
                style={({ pressed }) => [
                  styles.stopSmall,
                  { borderColor: colors.border },
                  pressed ? { opacity: 0.75 } : null,
                ]}
              >
                <Square
                  size={11}
                  strokeWidth={2}
                  fill={colors['text-secondary']}
                  color={colors['text-secondary']}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={sendDisabled}
              onPress={submit}
              style={({ pressed }) => [
                styles.send,
                hasText && !sending
                  ? { backgroundColor: colors['chrome-active-bg'] }
                  : { backgroundColor: 'rgba(128,128,128,0.16)' },
                pressed && !sendDisabled
                  ? { transform: [{ scale: 0.92 }], opacity: 0.85 }
                  : null,
              ]}
            >
              <ArrowUp
                size={17}
                strokeWidth={1.85}
                color={
                  hasText && !sending
                    ? colors['chrome-active-ink']
                    : colors['text-muted']
                }
              />
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 28,
    shadowColor: '#091424',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.25,
    shadowRadius: 44,
    elevation: 12,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 16,
    paddingRight: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 160,
    fontSize: 14.5,
    lineHeight: 20,
    paddingVertical: 6,
  },
  iconButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stopSmall: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    borderWidth: 1,
  },
  send: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
});
