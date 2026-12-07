/**
 * Email sign-in / signup card — responsive inputs, password visibility toggle,
 * keyboard return flow, segmented mode switcher, and clear press feedback.
 */
import { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react-native';

import { HomeCard } from '@/components/home/surfaces';
import { ApiError } from '@/lib/api';
import { useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';

type Mode = 'signin' | 'signup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

/** Client-side checks that the server would reject anyway, with a clearer message. */
function validateFields(email: string, password: string, mode: Mode): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) return 'Enter a valid email address.';
  if (mode === 'signup' && password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  }
  return null;
}

function animateNextLayout(): void {
  // LayoutAnimation is native only. On web it is a no-op, so guard the call.
  if (Platform.OS === 'web') return;
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

function serverMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || `Request failed (${error.status})`;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Check your connection and try again.';
}

export function SignInForm() {
  const { colors } = useTheme();
  const router = useRouter();
  const signInWithEmail = useSessionStore((s) => s.signInWithEmail);
  const signUpWithEmail = useSessionStore((s) => s.signUpWithEmail);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canSubmit = email.trim().length >= 3 && password.length > 0 && !submitting;

  async function onSubmit() {
    if (!canSubmit) return;
    const problem = validateFields(email, password, mode);
    if (problem) {
      animateNextLayout();
      setFieldError(problem);
      if (!EMAIL_PATTERN.test(email.trim())) emailRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    setSubmitting(true);
    animateNextLayout();
    setFieldError(null);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        const { confirmationRequired } = await signUpWithEmail(email, password);
        if (confirmationRequired) {
          animateNextLayout();
          setNotice('Check your inbox to confirm your email, then sign in.');
          setMode('signin');
          setPassword('');
        }
      }
    } catch (err) {
      animateNextLayout();
      setError(serverMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const submitLabel =
    mode === 'signin'
      ? submitting
        ? 'Signing in...'
        : 'Sign in'
      : submitting
        ? 'Creating account...'
        : 'Create account';

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    animateNextLayout();
    setMode(next);
    setFieldError(null);
    setError(null);
    setNotice(null);
  };

  return (
    <HomeCard style={styles.card}>
      {/* Segmented mode switcher */}
      <View
        style={[
          styles.modeTrack,
          { backgroundColor: colors['panel-inset'], borderColor: colors.border },
        ]}
      >
        {(['signin', 'signup'] as const).map((m) => {
          const active = mode === m;
          return (
            <Pressable
              key={m}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => switchMode(m)}
              style={({ pressed }) => [
                styles.modePill,
                active ? { backgroundColor: colors['chrome-active-bg'] } : null,
                pressed ? { opacity: 0.85 } : null,
              ]}
            >
              <Text
                style={[
                  styles.modeLabel,
                  { color: active ? colors['chrome-active-ink'] : colors['text-muted'] },
                ]}
              >
                {m === 'signin' ? 'Sign in' : 'Create account'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.fieldLabel, { color: colors['text-muted'] }]}>Email</Text>
      <TextInput
        ref={emailRef}
        value={email}
        editable={!submitting}
        onChangeText={(v) => {
          setEmail(v);
          if (fieldError) setFieldError(null);
          if (error) setError(null);
        }}
        onFocus={() => setFocusedField('email')}
        onBlur={() => setFocusedField((f) => (f === 'email' ? null : f))}
        placeholder="you@example.com"
        placeholderTextColor={colors['text-muted']}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        accessibilityLabel="Email"
        style={[
          styles.input,
          {
            color: colors.text,
            backgroundColor: colors['panel-inset'],
            borderColor:
              focusedField === 'email' ? colors['border-strong'] : colors.border,
          },
        ]}
      />

      <Text style={[styles.fieldLabel, { color: colors['text-muted'] }]}>Password</Text>
      <View
        style={[
          styles.passwordWrap,
          {
            backgroundColor: colors['panel-inset'],
            borderColor:
              focusedField === 'password' ? colors['border-strong'] : colors.border,
          },
        ]}
      >
        <TextInput
          ref={passwordRef}
          value={password}
          editable={!submitting}
          onChangeText={(v) => {
            setPassword(v);
            if (fieldError) setFieldError(null);
            if (error) setError(null);
          }}
          onFocus={() => setFocusedField('password')}
          onBlur={() => setFocusedField((f) => (f === 'password' ? null : f))}
          placeholder={mode === 'signin' ? 'Your password' : 'Choose a password'}
          placeholderTextColor={colors['text-muted']}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={!showPassword}
          textContentType={mode === 'signin' ? 'password' : 'newPassword'}
          autoComplete={mode === 'signin' ? 'password' : 'new-password'}
          returnKeyType="go"
          onSubmitEditing={() => void onSubmit()}
          accessibilityLabel="Password"
          style={[styles.passwordInput, { color: colors.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          onPress={() => setShowPassword((v) => !v)}
          style={styles.eyeButton}
          hitSlop={8}
        >
          {showPassword ? (
            <EyeOff size={18} strokeWidth={1.75} color={colors['text-muted']} />
          ) : (
            <Eye size={18} strokeWidth={1.75} color={colors['text-muted']} />
          )}
        </Pressable>
      </View>

      {mode === 'signup' && !fieldError ? (
        <Text style={[styles.hint, { color: colors['text-muted'] }]}>
          At least {MIN_PASSWORD_LENGTH} characters.
        </Text>
      ) : null}

      {fieldError ? (
        <Text style={[styles.fieldError, { color: colors['signal-vermilion'] }]}>
          {fieldError}
        </Text>
      ) : null}

      {error ? (
        <View
          role="alert"
          style={[
            styles.feedbackBox,
            { borderColor: colors['signal-vermilion'], backgroundColor: 'rgba(229, 83, 45, 0.10)' },
          ]}
        >
          <AlertCircle size={15} strokeWidth={1.8} color={colors['signal-vermilion']} />
          <Text style={[styles.feedbackText, { color: colors['signal-vermilion'] }]}>
            {error}
          </Text>
        </View>
      ) : null}

      {notice ? (
        <View
          role="status"
          style={[
            styles.feedbackBox,
            { borderColor: colors['signal-emerald'], backgroundColor: 'rgba(22, 163, 74, 0.10)' },
          ]}
        >
          <CheckCircle2 size={15} strokeWidth={1.8} color={colors['signal-emerald']} />
          <Text style={[styles.feedbackText, { color: colors.text }]}>{notice}</Text>
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: !canSubmit, busy: submitting }}
        disabled={!canSubmit}
        onPress={() => void onSubmit()}
        style={({ pressed }) => [
          styles.submit,
          {
            backgroundColor: colors['chrome-active-bg'],
            opacity: !canSubmit ? 0.45 : pressed ? 0.85 : 1,
            transform: pressed && canSubmit ? [{ scale: 0.985 }] : [],
          },
        ]}
      >
        {submitting ? (
          <View style={styles.submitRow}>
            <ActivityIndicator color={colors['chrome-active-ink']} size="small" />
            <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>
              {submitLabel}
            </Text>
          </View>
        ) : (
          <Text style={[styles.submitLabel, { color: colors['chrome-active-ink'] }]}>
            {submitLabel}
          </Text>
        )}
      </Pressable>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Pair with a code instead"
        onPress={() => router.push('/pair')}
        style={({ pressed }) => [
          styles.pairButton,
          { borderColor: colors.border },
          pressed ? { opacity: 0.72 } : null,
        ]}
      >
        <KeyRound size={15} strokeWidth={1.75} color={colors['text-secondary']} />
        <Text style={[styles.pairText, { color: colors['text-secondary'] }]}>
          Pair with a device code instead
        </Text>
      </Pressable>
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 28,
    padding: 24,
    width: '100%',
  },
  modeTrack: {
    flexDirection: 'row',
    borderRadius: 9999,
    borderWidth: 1,
    padding: 4,
    marginBottom: 8,
  },
  modePill: {
    flex: 1,
    height: 36,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  fieldLabel: {
    marginTop: 14,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1.1,
  },
  input: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
    marginTop: 6,
  },
  passwordWrap: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 8,
    marginTop: 6,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
  },
  eyeButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    marginTop: 6,
    fontSize: 11.5,
    lineHeight: 16,
  },
  fieldError: {
    marginTop: 8,
    fontSize: 12,
    lineHeight: 17,
  },
  feedbackBox: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  feedbackText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  submit: {
    marginTop: 20,
    height: 46,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
  },
  submitLabel: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  submitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  divider: {
    height: 1,
    marginVertical: 18,
    width: '100%',
  },
  pairButton: {
    height: 42,
    borderRadius: 9999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pairText: {
    fontSize: 13,
    fontWeight: '500',
  },
});
