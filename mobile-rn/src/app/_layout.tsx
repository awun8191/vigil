import { useEffect, useRef, useState } from 'react';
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
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';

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

/**
 * Keeps the query cache tied to the signed-in identity.
 *
 * The cache outlives a screen, so without this a new account can read the
 * previous account's cached home, chat and task data after a sign-out.
 * A token refresh keeps the same identity and must not clear the cache.
 */
function SessionCacheSync() {
  const queryClient = useQueryClient();
  const status = useSessionStore((s) => s.status);
  const identity = useSessionStore((s) => s.email ?? s.deviceId ?? null);
  const lastIdentity = useRef<string | null>(null);

  useEffect(() => {
    if (status !== 'unauthed') return;
    lastIdentity.current = null;
    queryClient.clear();
  }, [status, queryClient]);

  useEffect(() => {
    if (status !== 'authed' || identity === null) return;
    if (lastIdentity.current !== null && lastIdentity.current !== identity) {
      queryClient.clear();
    }
    lastIdentity.current = identity;
  }, [status, identity, queryClient]);

  return null;
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 10 * 60_000,
            // Retry a network or server error twice. Never retry a 4xx:
            // a rejected request fails the same way on every attempt.
            retry: (failureCount, error) => {
              const status = (error as { status?: unknown } | null)?.status;
              if (typeof status === 'number' && status >= 400 && status < 500) return false;
              return failureCount < 2;
            },
            retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
          },
          mutations: {
            retry: 0,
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
      <SessionCacheSync />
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
