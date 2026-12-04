import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, API_BASE, IS_MOCK } from '@/lib/api';
import { userMessageOf } from '@/lib/errors';
import { formatPairingCode, platformDeviceName } from '@/lib/format';
import { useSession } from '@/store/useSession';

export type AuthMode = 'signin' | 'signup' | 'pair';

const MODE_TABS: { id: AuthMode; label: string }[] = [
  { id: 'signin', label: 'Sign in' },
  { id: 'signup', label: 'Sign up' },
  { id: 'pair', label: 'Pair code' },
];

function parseMode(raw: string | null, fallback: AuthMode): AuthMode {
  if (raw === 'signin' || raw === 'signup' || raw === 'pair') return raw;
  return fallback;
}

/**
 * Desktop Welcome, Email/Password Auth, and Device Pairing gate.
 */
export default function PairRoute({ defaultMode = 'signin' }: { defaultMode?: AuthMode }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const signIn = useSession((state) => state.signIn);
  const signInWithSession = useSession((state) => state.signInWithSession);

  const [mode, setMode] = useState<AuthMode>(() => parseMode(searchParams.get('mode'), defaultMode));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(() => platformDeviceName());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setMode(parseMode(searchParams.get('mode'), defaultMode));
  }, [searchParams, defaultMode]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setConfirmPassword('');
    setError(null);
    setNotice(null);
    if (searchParams.has('mode')) {
      setSearchParams(next === defaultMode ? {} : { mode: next }, { replace: true });
    }
  };

  const emailTrimmed = email.trim();
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);
  const passwordsMatch = mode !== 'signup' || password === confirmPassword;
  const canSubmitEmail =
    isEmailValid &&
    password.length >= (mode === 'signup' ? 6 : 1) &&
    passwordsMatch &&
    !submitting;
  const canSubmitPair = code.length >= 6 && deviceName.trim().length > 0 && !submitting;

  const submitEmailAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isEmailValid) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (submitting) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      if (mode === 'signin') {
        const session = await api.login(emailTrimmed, password);
        await signInWithSession(session, () => api.me());
        navigate('/agent', { replace: true });
      } else {
        const result = await api.signup(emailTrimmed, password);
        if (result.session) {
          await signInWithSession(result.session, () => api.me());
          navigate('/agent', { replace: true });
        } else {
          setError(
            'Account created, but email confirmation is enabled on the auth server. Disable "Confirm email" in Supabase Auth if you are not sending emails.',
          );
        }
      }
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'AuthError'
          ? 'Invalid email or password.'
          : userMessageOf(cause),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitPair = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmitPair) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const pairing = await api.pair(code, deviceName.trim());
      await signIn(pairing, () => api.me());
      navigate('/agent', { replace: true });
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'AuthError'
          ? 'That code was not recognised. It expires 10 minutes after boot.'
          : userMessageOf(cause),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const heading =
    mode === 'signin'
      ? 'Sign in to your account'
      : mode === 'signup'
        ? 'Create your account'
        : 'Pair this device';

  return (
    <div className="relative flex min-h-dvh flex-col justify-between px-6 py-6 sm:px-10 sm:py-8">
      {/* Top strip */}
      <header className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4">
        <Link
          to="/"
          className="text-[12.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
        >
          ← Home
        </Link>
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
          VIGIL SELF-HOSTED
        </span>
      </header>

      {/* Center 2-Column Split */}
      <main className="mx-auto my-10 grid w-full max-w-[960px] items-center gap-12 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0">
          <Link
            to="/"
            className="inline-flex items-baseline gap-2 leading-none tracking-[-0.025em] transition-opacity hover:opacity-85"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            <span className="text-[48px] font-medium text-[var(--text)]">vigil</span>
            <span className="text-[46px] font-normal italic text-[var(--text-muted)]">agent</span>
          </Link>

          <p className="mt-5 max-w-md text-[15.5px] leading-relaxed text-[var(--text-secondary)]">
            Your proactive AI assistant with approval-gated sandboxed execution and local memory.
          </p>
        </div>

        {/* Right Auth / Pairing Card */}
        <div className="hark-card w-full rounded-[28px] p-7">
          <div
            role="tablist"
            aria-label="Authentication method"
            className="grid grid-cols-3 gap-1 rounded-full bg-[var(--panel-inset)] p-1"
          >
            {MODE_TABS.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchMode(tab.id)}
                  className={`h-8 rounded-full text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <h1 className="mt-5 text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            {heading}
          </h1>

          {mode === 'pair' ? (
            <form onSubmit={submitPair} className="mt-4 space-y-3.5">
              <div className="rounded-[20px] bg-[var(--panel-inset-strong)] px-5 py-4 text-center">
                <label
                  htmlFor="pairing-code"
                  className="block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]"
                >
                  Pairing Code
                </label>
                <input
                  id="pairing-code"
                  inputMode="text"
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={code}
                  onChange={(event) => setCode(formatPairingCode(event.target.value))}
                  placeholder="VIG-0000000000000000"
                  className="tabular mt-2 w-full bg-transparent text-center font-mono text-[26px] font-semibold tracking-[0.14em] text-[var(--text)] outline-none placeholder:text-[color-mix(in_srgb,var(--text)_30%,transparent)]"
                />
              </div>

              <div>
                <label htmlFor="device-name" className="sr-only">
                  Device name
                </label>
                <input
                  id="device-name"
                  value={deviceName}
                  onChange={(event) => setDeviceName(event.target.value)}
                  maxLength={100}
                  placeholder="Device name"
                  className="w-full rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
                />
              </div>

              {error ? (
                <p role="alert" className="text-[12.5px] leading-relaxed text-[var(--signal-vermilion)]">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitPair}
                className="mt-1 inline-flex h-[50px] w-full items-center justify-center rounded-full bg-[var(--btn-primary-bg)] px-5 text-[14px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-45"
              >
                {submitting ? 'Pairing...' : 'Pair Browser'}
              </button>
            </form>
          ) : (
            <form onSubmit={submitEmailAuth} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-[11.5px] font-medium text-[var(--text-muted)]"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-[11.5px] font-medium text-[var(--text-muted)]"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={mode === 'signup' ? 6 : 1}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
                  className="w-full rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
                />
              </div>

              {mode === 'signup' ? (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="mb-1.5 block text-[11.5px] font-medium text-[var(--text-muted)]"
                  >
                    Confirm password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
                  />
                  {confirmPassword.length > 0 && password !== confirmPassword ? (
                    <p className="mt-1.5 text-[11.5px] text-[var(--signal-vermilion)]">
                      Passwords do not match.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {notice ? (
                <p role="status" className="text-[12.5px] leading-relaxed text-[var(--signal-success-text)]">
                  {notice}
                </p>
              ) : null}

              {error ? (
                <p role="alert" className="text-[12.5px] leading-relaxed text-[var(--signal-vermilion)]">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitEmail}
                className="mt-1 inline-flex h-[50px] w-full items-center justify-center rounded-full bg-[var(--btn-primary-bg)] px-5 text-[14px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-45"
              >
                {submitting
                  ? mode === 'signin'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'signin'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>
          )}

          {IS_MOCK ? (
            <p className="mt-4 text-center text-[11.5px] text-[var(--text-muted)]">
              Simulation mode active. Any credentials will sign in.
            </p>
          ) : null}
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center text-[12px] text-[var(--text-muted)]">
        {API_BASE.startsWith('http') ? (
          <>
            Connected to{' '}
            <strong className="font-semibold text-[var(--text)]">
              {API_BASE.replace(/\/api\/v1$/, '')}
            </strong>
          </>
        ) : (
          <>
            Self-hosted on your machine. Connects via <strong className="font-semibold text-[var(--text)]">LAN</strong> or{' '}
            <strong className="font-semibold text-[var(--text)]">Private Tunnel</strong>.
          </>
        )}
      </footer>
    </div>
  );
}
