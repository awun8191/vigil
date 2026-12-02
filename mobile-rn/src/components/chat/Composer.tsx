/**
 * Composer: fixed bottom pill (composer-bg, 1px composer-border,
 * composer-shadow, full radius). Placeholder "Message Vigil"; plus, mic and
 * send arrow buttons. Send uses chrome-active-bg fill when the input has
 * text, chrome-inactive tint when empty.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ArrowUp, Mic, Plus } from 'lucide-react-native';

import type { ThemeTokens } from '@/theme/tokens';

export function Composer({ colors }: { colors: ThemeTokens }) {
  const [draft, setDraft] = useState('');
  const hasText = draft.trim().length > 0;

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
          placeholder="Message Vigil"
          placeholderTextColor={colors['text-muted']}
          multiline
          maxLength={4000}
          style={[styles.input, { color: colors.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Record voice"
          style={styles.iconButton}
        >
          <Mic size={17} strokeWidth={1.6} color={colors['text-muted']} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!hasText}
          onPress={() => setDraft('')}
          style={[
            styles.send,
            hasText
              ? { backgroundColor: colors['chrome-active-bg'] }
              : { backgroundColor: 'rgba(128,128,128,0.16)' },
          ]}
        >
          <ArrowUp
            size={17}
            strokeWidth={1.85}
            color={hasText ? colors['chrome-active-ink'] : colors['text-muted']}
          />
        </Pressable>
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
  send: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
});
