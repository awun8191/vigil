/**
 * Sign-in screen at /signin — email + password entry rendered alone by the
 * auth gate (no TopChrome), mirroring the pair screen lockup. Houses the
 * signup mode toggle and the secondary route to the VIG- code pair flow.
 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { SignInForm } from '@/components/auth/sign-in-form';
import { useTheme } from '@/theme/tokens';

export function SignInScreen() {
  const { colors } = useTheme();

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

        <SignInForm />
      </View>

      <Text style={[styles.footer, { color: colors['text-muted'] }]}>
        Self-hosted on your machine. Connects via <Text style={[styles.strong, { color: colors.text }]}>LAN</Text> or{' '}
        <Text style={[styles.strong, { color: colors.text }]}>Private Tunnel</Text>.
      </Text>
    </ScrollView>
  );
}

export default function SignInRoute() {
  return <SignInScreen />;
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
  footer: {
    textAlign: 'center',
    fontSize: 12,
  },
  strong: {
    fontWeight: '600',
  },
});
