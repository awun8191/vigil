/**
 * Email sign-in / signup form — VIGIL design system (hark-card recipe via
 * HomeCard, Inter, primary pill h-9 per settings.md §3.6, kicker styles).
 * Rendered by `src/app/signin.tsx`; the auth gate shows that screen for
 * unauthed users. Server failures render the exact `{code, message}` envelope.
 */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';

import { HomeCard } from '@/components/home/surfaces';
import { ApiError } from '@/lib/api';
import { useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';

type Mode = 'signin' | 'signup';

function serverMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Check the connection and try again.';
}

export function SignInForm() {
  const { colors } = useTheme();
  const router = useRouter();
  const signInWithEmail = useSessionStore((s) => s.signInWithEmail);
  const signUpWithEmail = useSessionStore((s) => s.signUpWithEmail);
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canSubmit =
    email.trim().length >= 3 && password.length > 0 && !submitting;

  async function onSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        const { confirmationRequired } = await signUpWithEmail(email, password);
        if (confirmationRequired) {
          setNotice('Check your inbox to confirm your email, then sign in.');
        }
      }
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const title = mode === 'signin' ? 'Welcome back' : 'Create your account';
  const submitLabel =
    mode === 'signin' ? (submitting ? 'Signing in...' : 'Sign in') : submitting ? 'Creating...' : 'Create account';

  return (
    <HomeCard style={styles.card}>
      <Text style={[styles.kicker, { color: colors['text-muted'] }]}>Vigil account</Text>
      <Text style={[styles.cardTitle, { color: colors.text }]}>{title}</Text>

      <Text style={[styles.fieldLabel, { color: colors['text-muted'] }]}>Email</Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        placeholder="you@example.com"
        placeholderTextColor={colors['text-muted']}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        inputMode="email"
        autoComplete="email"
        accessibilityLabel="Email"
        style={[
          styles.input,
          {
            color: colors.text,
            backgroundColor: colors['panel-inset'],
            borderColor: colors.border,
          },
        ]}
      />

      <Text style={[styles.fieldLabel, { color: colors['text-muted'] }]}>Password</Text>
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder={mode === 'signin' ? 'Your password' : 'Choose a password'}
        placeholderTextColor={colors['text-muted']}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        secureTextEntry
        autoComplete={mode === 'signin' ? 'password' : 'new-password'}
        accessibilityLabel="Password"
        style={[
          styles.input,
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
      {notice ? (
        <Text role="status" style={[styles.notice, { color: colors['text-secondary'] }]}>
          {notice}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        disabled={!canSubmit}
        onPress={onSubmit}
        style={[styles.submit, { backgroundColor: colors['chrome-active-bg'], opacity: canSubmit ? 1 : 0.45 }]}
      >
        {submitting ? (
          <View style={styles.submitRow}>
            <ActivityIndicator color={colors['chrome-active-ink']} size="small" />
            <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>{submitLabel}</Text>
          </View>
        ) : (
          <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>{submitLabel}</Text>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          mode === 'signin' ? 'Switch to create an account' : 'Switch to sign in'
        }
        onPress={() => {
          setMode(mode === 'signin' ? 'signup' : 'signin');
          setError(null);
          setNotice(null);
        }}
        style={styles.switchRow}
      >
        <Text style={[styles.switchText, { color: colors['text-secondary'] }]}>
          {mode === 'signin' ? 'New to Vigil? Create an account' : 'Already have an account? Sign in'}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Pair with a code instead"
        onPress={() => router.push('/pair')}
        style={styles.switchRow}
      >
        <Text style={[styles.switchText, { color: colors['text-muted'] }]}>
          Have a pairing code? Pair this device instead
        </Text>
      </Pressable>
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 28,
    padding: 28,
    width: '100%',
    maxWidth: 420,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1.32,
  },
  cardTitle: {
    marginTop: 8,
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.27,
  },
  fieldLabel: {
    marginTop: 16,
    fontSize: 10.5,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1.26,
  },
  input: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 13.5,
    marginTop: 8,
  },
  error: {
    marginTop: 12,
    fontSize: 12.5,
    lineHeight: 19,
  },
  notice: {
    marginTop: 12,
    fontSize: 12.5,
    lineHeight: 19,
  },
  submit: {
    marginTop: 16,
    height: 36,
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
  switchRow: {
    marginTop: 12,
    alignItems: 'center',
  },
  switchText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
});
