/**
 * Pair screen — port of web `routes/PairRoute.tsx` (shell.md §7).
 * Rendered alone by the auth gate (no TopChrome). Pairs with
 * POST /api/v1/auth/pair, then the session store flips to authed.
 */
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { HomeCard } from '@/components/home/surfaces';
import { ApiError } from '@/lib/api';
import { defaultDeviceName, normalizePairingCode } from '@/lib/auth';
import { useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';

const MONO_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export function PairScreen() {
  const { colors } = useTheme();
  const pair = useSessionStore((s) => s.pair);
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(defaultDeviceName());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = code.replace(/[^A-Z0-9]/gi, '').length >= 6 && deviceName.trim().length > 0 && !submitting;

  async function onSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await pair(normalizePairingCode(code), deviceName.trim());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('That code was not recognised. It expires 10 minutes after boot.');
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Pairing failed. Check the connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.root} keyboardShouldPersistTaps="handled">
      <View style={styles.topStrip}>
        <Text style={[styles.eyebrow, { color: colors['text-muted'] }]}>VIGIL SELF-HOSTED</Text>
      </View>

      <View style={styles.main}>
        <View style={styles.lockup}>
          <Text style={[styles.vigil, { color: colors.text, fontFamily: 'Newsreader_500Medium' }]}>
            vigil{' '}
            <Text style={[styles.agent, { color: colors['text-muted'], fontFamily: 'Newsreader_400Regular' }]}>
              agent
            </Text>
          </Text>
          <Text style={[styles.sub, { color: colors['text-secondary'] }]}>
            Your proactive AI assistant with approval-gated sandboxed execution and local memory.
          </Text>
        </View>

        <HomeCard style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Pair this device</Text>

          <View style={[styles.codeBlock, { backgroundColor: colors['panel-inset-strong'] }]}>
            <Text style={[styles.codeLabel, { color: colors['text-muted'] }]}>Pairing Code</Text>
            <TextInput
              value={code}
              onChangeText={(next) => setCode(next.toUpperCase())}
              placeholder="VIG-0000000000000000"
              placeholderTextColor={colors['text-muted']}
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              inputMode="text"
              maxLength={20}
              accessibilityLabel="Pairing Code"
              style={[styles.codeInput, { color: colors.text }]}
            />
          </View>

          <TextInput
            value={deviceName}
            onChangeText={setDeviceName}
            placeholder="Device name"
            placeholderTextColor={colors['text-muted']}
            maxLength={100}
            accessibilityLabel="Device name"
            style={[
              styles.deviceInput,
              {
                color: colors.text,
                backgroundColor: colors['panel-inset'],
                borderColor: colors.border,
              },
            ]}
          />

          {error ? (
            <Text role="alert" style={[styles.error, { color: colors['signal-vermilion'] }]}>
              {error}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={submitting ? 'Pairing...' : 'Pair Browser'}
            disabled={!canSubmit}
            onPress={onSubmit}
            style={[
              styles.submit,
              { backgroundColor: colors['chrome-active-bg'], opacity: canSubmit ? 1 : 0.45 },
            ]}
          >
            {submitting ? (
              <View style={styles.submitRow}>
                <ActivityIndicator color={colors['chrome-active-ink']} size="small" />
                <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>
                  Pairing...
                </Text>
              </View>
            ) : (
              <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>
                Pair Browser
              </Text>
            )}
          </Pressable>
        </HomeCard>
      </View>

      <Text style={[styles.footer, { color: colors['text-muted'] }]}>
        Self-hosted on your machine. Connects via <Text style={[styles.strong, { color: colors.text }]}>LAN</Text> or{' '}
        <Text style={[styles.strong, { color: colors.text }]}>Private Tunnel</Text>.
      </Text>
    </ScrollView>
  );
}

export default function PairRoute() {
  return <PairScreen />;
}

const styles = StyleSheet.create({
  root: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  topStrip: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1.32,
  },
  main: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    gap: 48,
    marginVertical: 40,
  },
  lockup: {},
  vigil: {
    fontSize: 48,
    fontWeight: '500',
    letterSpacing: -1.2,
    lineHeight: 52,
  },
  agent: {
    fontSize: 46,
    fontStyle: 'italic',
    fontWeight: '400',
  },
  sub: {
    marginTop: 20,
    maxWidth: 420,
    fontSize: 15.5,
    lineHeight: 24,
  },
  card: {
    borderRadius: 28,
    padding: 28,
    width: '100%',
    maxWidth: 420,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.27,
  },
  codeBlock: {
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 20,
  },
  codeLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1.26,
  },
  codeInput: {
    marginTop: 8,
    width: '100%',
    textAlign: 'center',
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: 2.08,
    fontFamily: MONO_STACK,
  },
  deviceInput: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 13.5,
    marginTop: 14,
  },
  error: {
    marginTop: 12,
    fontSize: 12.5,
    lineHeight: 19,
  },
  submit: {
    marginTop: 14,
    height: 50,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
  submitLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  submitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footer: {
    textAlign: 'center',
    fontSize: 12,
  },
  strong: {
    fontWeight: '600',
  },
});
