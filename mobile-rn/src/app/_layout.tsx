import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePathname, Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Newsreader_400Regular,
  Newsreader_500Medium,
} from '@expo-google-fonts/newsreader';
import { useFonts } from 'expo-font';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { BackgroundCanvas } from '@/components/BackgroundCanvas';
import { TopChrome } from '@/components/TopChrome';
import { setAuthFailureHandler } from '@/lib/api';
import { registerSessionTokenProvider, useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';
import { PairScreen } from './pair';
import { SignInScreen } from './signin';

SplashScreen.preventAutoHideAsync();

function AuthGate({ children }: { children: React.ReactNode }) {
  const status = useSessionStore((s) => s.status);
  const boot = useSessionStore((s) => s.boot);
  const expireSession = useSessionStore((s) => s.expireSession);
  const pathname = usePathname();
  const { colors } = useTheme();

  useEffect(() => {
    registerSessionTokenProvider();
    setAuthFailureHandler(() => {
      void expireSession();
    });
    void boot();
  }, [boot, expireSession]);

  if (status === 'loading') {
    return (
      <View style={styles.center}>
        <Text style={[styles.connecting, { color: colors['text-muted'] }]}>Connecting...</Text>
      </View>
    );
  }
  if (status === 'unauthed') {
    // Sign-in is the entry; the VIG- code pair screen stays reachable so the
    // wave-1 device flow keeps working exactly as proved live.
    if (pathname === '/pair') {
      return <PairScreen />;
    }
    return <SignInScreen />;
  }
  return <>{children}</>;
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  const [loaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Newsreader_400Regular,
    Newsreader_500Medium,
  });
  const { colors } = useTheme();

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  // Loading gate: text never renders in a fallback font.
  if (!loaded) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <View style={styles.root}>
          <BackgroundCanvas colors={colors} />
          <Slot />
          <TopChrome />
        </View>
      </AuthGate>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connecting: {
    fontSize: 14,
    fontWeight: '500',
  },
});
