/**
 * Sign-in screen at /signin — responsive, keyboard-aware entry on the Vigil
 * sky/dusk canvas with the canonical Vigil logo mark, Newsreader serif
 * lockup, and the interactive sign-in / sign-up card.
 */
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignInForm } from '@/components/auth/sign-in-form';
import { VigilLogo } from '@/components/VigilLogo';
import { useTheme } from '@/theme/tokens';

export function SignInScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.root,
          {
            paddingTop: Math.max(24, insets.top + 20),
            paddingBottom: Math.max(28, insets.bottom + 20),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.main}>
          <View style={styles.header}>
            <VigilLogo size={54} />
            <Text
              style={[
                styles.vigil,
                { color: colors.text, fontFamily: 'Newsreader_500Medium' },
              ]}
            >
              vigil{' '}
              <Text
                style={[
                  styles.agent,
                  { color: colors['text-muted'], fontFamily: 'Newsreader_400Regular' },
                ]}
              >
                agent
              </Text>
            </Text>
            <Text style={[styles.sub, { color: colors['text-secondary'] }]}>
              Your proactive AI assistant with approval-gated execution and persistent memory.
            </Text>
          </View>

          <SignInForm />
        </View>

        <Text style={[styles.footer, { color: colors['text-muted'] }]}>
          Encrypted session · Synced across your devices
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function SignInRoute() {
  return <SignInScreen />;
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  root: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  main: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: 28,
    paddingVertical: 16,
  },
  header: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
  },
  vigil: {
    fontSize: 40,
    fontWeight: '500',
    letterSpacing: -1,
    lineHeight: 44,
    marginTop: 4,
  },
  agent: {
    fontSize: 38,
    fontStyle: 'italic',
    fontWeight: '400',
  },
  sub: {
    textAlign: 'center',
    fontSize: 14.5,
    lineHeight: 21,
    maxWidth: 320,
  },
  footer: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 16,
  },
});
