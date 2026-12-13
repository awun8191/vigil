import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AmbientBackground } from '@/components/layout/AmbientBackground';
import { api, IS_MOCK, setAuthFailureHandler } from '@/lib/api';
import { useSession } from '@/store/useSession';

const LandingRoute = lazy(() => import('@/routes/LandingRoute'));
const HomeRoute = lazy(() => import('@/routes/HomeRoute'));
const PairRoute = lazy(() => import('@/routes/PairRoute'));
const ChatRoute = lazy(() => import('@/routes/ChatRoute'));
const SettingsRoute = lazy(() => import('@/routes/SettingsRoute'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // Coming back to the tab is the cheapest freshness trigger. staleTime
      // still stops a refetch of data younger than 10 s.
      refetchOnWindowFocus: true,
      staleTime: 10_000,
    },
  },
});

function AppShell() {
  return (
    <div className="relative min-h-dvh">
      <div id="app-content">
        <Outlet />
      </div>

      {IS_MOCK ? (
        <div className="fixed bottom-4 left-4 z-50 hidden items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)] shadow-[var(--shadow)] backdrop-blur-md md:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
          Simulation mode, no backend
        </div>
      ) : null}
    </div>
  );
}

/**
 * The shell must never render unauthenticated. A 401 anywhere lands here exactly once, because
 * `setAuthFailureHandler` is debounced per token in `lib/api.ts`. `/`, `/landing`, `/pair`, and
 * `/login` stay accessible when unpaired; every authenticated `/agent` route ejects unauthenticated
 * visitors to `/pair`.
 */
function AuthGate({ children }: { children: ReactNode }) {
  const status = useSession((state) => state.status);
  const hydrate = useSession((state) => state.hydrate);
  const expire = useSession((state) => state.expire);
  const location = useLocation();

  useEffect(() => {
    setAuthFailureHandler(() => {
      queryClient.clear();
      expire();
    });
    void hydrate(() => api.me(), api.refreshSession);
    return () => setAuthFailureHandler(null);
  }, [hydrate, expire]);

  useEffect(() => {
    if (status === 'unauthed') {
      queryClient.clear();
    }
  }, [status]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <span className="text-[13px] text-[var(--text-muted)]">Connecting...</span>
      </div>
    );
  }

  if (status === 'unauthed') {
    if (
      location.pathname === '/' ||
      location.pathname === '/landing' ||
      location.pathname === '/pair' ||
      location.pathname === '/login'
    ) {
      return <>{children}</>;
    }
    return <Navigate to="/pair" replace />;
  }

  if (location.pathname === '/pair' || location.pathname === '/login') {
    return <Navigate to="/agent" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AmbientBackground />
        <AuthGate>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/" element={<LandingRoute />} />
              <Route path="/landing" element={<Navigate to="/" replace />} />
              <Route path="/pair" element={<PairRoute defaultMode="pair" />} />
              <Route path="/login" element={<PairRoute defaultMode="signin" />} />

              <Route element={<AppShell />}>
                <Route path="/agent" element={<HomeRoute />} />
                <Route path="/agent/chat" element={<ChatRoute />} />
                <Route path="/agent/chat/:sessionId" element={<ChatRoute />} />
                <Route path="/agent/settings" element={<SettingsRoute />} />
                <Route path="/agent/settings/:section" element={<SettingsRoute />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AuthGate>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
