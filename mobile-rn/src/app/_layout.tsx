import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { usePathname, Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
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
import { VigilLogo } from '@/components/VigilLogo';
import { useEffectiveTheme } from '@/components/settings/appearanceStore';
import { setAuthFailureHandler } from '@/lib/api';
import { registerSessionTokenProvider, useSessionStore } from '@/store/session';
import { PairScreen } from './pair';
import { SignInScreen } from './signin';

SplashScreen.preventAutoHideAsync();

function AuthGate({ children }: { children: React.ReactNode }) {
  const status = useSessionStore((s) => s.status);
  const boot = useSessionStore((s) => s.boot);
  const expireSession = useSessionStore((s) => s.expireSession);
  const pathname = usePathname();
  const { theme, colors } = useEffectiveTheme();

  useEffect(() => {
    registerSessionTokenProvider();
    setAuthFailureHandler(() => {
      void expireSession();
    });
    void boot();
  }, [boot, expireSession]);

  if (status === 'loading') {
    return (
      <View style={styles.root}>
        <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
        <BackgroundCanvas colors={colors} />
        <View style={styles.center}>
          <VigilLogo size={56} />
          <ActivityIndicator
            size="small"
            color={colors['text-muted']}
            style={styles.spinner}
          />
          <Text style={[styles.connecting, { color: colors['text-muted'] }]}>
            Starting Vigil...
          </Text>
        </View>
      </View>
    );
  }
  if (status === 'unauthed') {
    if (pathname === '/pair') {
      return (
        <View style={styles.root}>
          <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
          <BackgroundCanvas colors={colors} />
          <PairScreen />
        </View>
      );
    }
    return (
      <View style={styles.root}>
        <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
        <BackgroundCanvas colors={colors} />
        <SignInScreen />
      </View>
    );
  }
  return <>{children}</>;
}

function AuthedShell() {
  const { theme, colors } = useEffectiveTheme();
  const pathname = usePathname();
  const hideTopChrome = pathname.startsWith('/settings');

  return (
    <View style={styles.root}>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <BackgroundCanvas colors={colors} />
      <Slot />
      {hideTopChrome ? null : <TopChrome />}
    </View>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 10 * 60_000,
            retry: 1,
            refetchOnMount: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
          },
        },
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

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <AuthedShell />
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
    gap: 14,
  },
  spinner: {
    marginTop: 6,
  },
  connecting: {
    fontSize: 13.5,
    fontWeight: '500',
  },
});
