import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, IS_MOCK } from '@/lib/api';
import { userMessageOf } from '@/lib/errors';
import { formatPairingCode, platformDeviceName } from '@/lib/format';
import { useSession } from '@/store/useSession';

/**
 * Desktop Welcome & Device Pairing gate matching Kite D07.
 */
export default function PairRoute() {
  const navigate = useNavigate();
  const signIn = useSession((state) => state.signIn);

  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(() => platformDeviceName());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = code.length >= 6 && deviceName.trim().length > 0 && !submitting;
  const hostLabel =
    typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : 'vigil · self-hosted';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);

    try {
      const pairing = await api.pair(code, deviceName.trim());
      await signIn(pairing, () => api.me());
      navigate('/agent', { replace: true });
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'ApiError' && 'status' in cause && cause.status === 401
          ? 'That code was not recognised. It expires 10 minutes after boot.'
          : userMessageOf(cause),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh flex-col justify-between px-6 py-6 sm:px-10 sm:py-8">
      {/* Top Status Strip (D07) */}
      <header className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4">
        <div className="chrome-pill inline-flex h-9 items-center gap-2.5 rounded-full px-4 text-[12px] font-medium text-[var(--text)]">
          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-[var(--text)]" />
          <span>{hostLabel}</span>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
          VIGIL SELF-HOSTED
        </span>
      </header>

      {/* Center 2-Column Split */}
      <main className="mx-auto my-10 grid w-full max-w-[960px] items-center gap-12 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0">
          <div
            className="flex items-baseline gap-2 leading-none tracking-[-0.025em]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            <span className="text-[48px] font-medium text-[var(--text)]">vigil</span>
            <span className="text-[46px] font-normal italic text-[var(--text-muted)]">agent</span>
          </div>

          <p className="mt-5 max-w-md text-[15.5px] leading-relaxed text-[var(--text-secondary)]">
            Your proactive AI assistant with approval-gated sandboxed execution and local memory.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-2.5">
            <span className="chrome-pill inline-flex h-9 items-center rounded-full px-4 text-[12.5px] font-medium text-[var(--text)]">
              LAN Ready
            </span>
            <span className="chrome-pill inline-flex h-9 items-center rounded-full px-4 text-[12.5px] font-medium text-[var(--text)]">
              10m One-Time Code
            </span>
          </div>
        </div>

        {/* Right Pairing Card */}
        <div className="hark-card w-full rounded-[28px] p-7">
          <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            Pair this device
          </h1>

          <form onSubmit={submit} className="mt-5 space-y-3.5">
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
                placeholder="VIG-000000"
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
              disabled={!canSubmit}
              className="mt-1 inline-flex h-[50px] w-full items-center justify-center rounded-full bg-[var(--btn-primary-bg)] px-5 text-[14px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-45"
            >
              {submitting ? 'Pairing...' : 'Pair Browser'}
            </button>
          </form>

          {IS_MOCK ? (
            <p className="mt-4 text-center text-[11.5px] text-[var(--text-muted)]">
              Simulation mode active. Any code will pair.
            </p>
          ) : null}
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center text-[12px] text-[var(--text-muted)]">
        Self-hosted on your machine. Connects via <strong className="font-semibold text-[var(--text)]">LAN</strong> or{' '}
        <strong className="font-semibold text-[var(--text)]">Private Tunnel</strong>.
      </footer>
    </div>
  );
}
