import {
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { LiquidToggle } from '@/components/ui/LiquidToggle';
import { DocumentModal } from '@/components/ui/DocumentModal';
import { FieldGroup, FormFeedback, FormField } from '@/components/ui/FormField';
import { userMessageOf } from '@/lib/errors';
import { api, IS_MOCK } from '@/lib/api';
import type {
  BrowserDriverChoice,
  CatalogModelItem,
  JobItem,
  MCPServerResponse,
  ProviderCatalogItem,
  ReasoningEffortChoice,
  VaultValidationResult,
} from '@/types';
import {
  useCancelJob,
  useConnectors,
  useDeleteMemoryChunk,
  useDeleteVaultSecret,
  useExcludeMemoryChunk,
  useHealth,
  useJobsList,
  useLimits,
  useModelCatalog,
  useQueueStats,
  useMCPServerTools,
  useMCPServers,
  useMemoryChunks,
  usePersonalization,
  useRefreshMCPServer,
  useRegisterMCPServer,
  useSearchMemory,
  useSetVaultSecret,
  useSyncConnector,
  useTestVaultSecret,
  useUnregisterMCPServer,
  useUpdateMCPToolLevel,
  useUpdatePersonalization,
  useUpdateSettings,
  useUserSettings,
  useVaultSecrets,
} from '@/queries/settings';
import { useInstallSkill, useSkills, useToggleSkill } from '@/queries/skills';
import { useSession } from '@/store/useSession';
import { useTheme } from '@/store/useTheme';


type Tone = 'ok' | 'degraded' | 'down';

const TONE_COLOR: Record<Tone, string> = {
  ok: 'var(--text)',
  degraded: 'color-mix(in srgb, var(--text) 45%, transparent)',
  down: 'color-mix(in srgb, var(--text) 22%, transparent)',
};

const TONE_LABEL: Record<Tone, string> = {
  ok: 'Healthy',
  degraded: 'Degraded',
  down: 'Offline',
};

function SectionHeading({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      className={
        action
          ? 'mb-4 flex flex-wrap items-center justify-between gap-4 lg:mb-5'
          : 'hidden lg:mb-5 lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-4'
      }
    >
      <h2
        className="hidden text-[32px] font-normal leading-[1.12] tracking-[-0.02em] text-[var(--text)] lg:block"
        style={{ fontFamily: 'var(--font-serif)' }}
      >
        {title}
      </h2>
      {action}
    </div>
  );
}

/** One status line: the label carries the meaning, the 6px dot just marks it. */
function StatusLine({ name, tone, detail }: { name: string; tone: Tone; detail?: string }) {
  return (
    <li className="flex items-center justify-between rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3">
      <span className="text-[13.5px] font-medium text-[var(--text)]">{name}</span>
      <span className="flex items-center gap-2.5 text-[12px] text-[var(--text-muted)]">
        {detail ? <span className="tabular">{detail}</span> : null}
        <span
          className="inline-flex h-1.5 w-1.5 rounded-full"
          style={{ background: tone === 'down' ? 'var(--signal-vermilion)' : TONE_COLOR[tone] }}
        />
        {TONE_LABEL[tone]}
      </span>
    </li>
  );
}

/** A read-only fact row, the default for values the backend owns. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3 text-[13.5px] first:pt-1 last:pb-1">
      <dt className="text-[var(--text-muted)]">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium tabular text-[var(--text)]">{value}</dd>
    </div>
  );
}

function FieldList({ children }: { children: React.ReactNode }) {
  return (
    <dl className="hark-card divide-y divide-[var(--border)] rounded-[24px] px-5 py-3">{children}</dl>
  );
}

function Blurb({ children }: { children: React.ReactNode }) {
  return <p className="mb-6 max-w-2xl text-[13.5px] leading-relaxed text-[var(--text-muted)]">{children}</p>;
}

/** Standardized oversized search pill across Connectors, Memory, and Skills. */
function SearchPill({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = '',
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      className={`chrome-pill flex h-12 w-full items-center gap-3 rounded-full px-5 transition-colors focus-within:border-[var(--border-strong)] ${className}`}
    >
      <Search size={16} strokeWidth={1.75} className="shrink-0 text-[var(--text-muted)]" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full min-w-0 bg-transparent text-[14px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={`Clear ${ariaLabel}`}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
        >
          <X size={13} strokeWidth={1.8} />
        </button>
      ) : null}
    </div>
  );
}

/** Standardized full-width segmented pill filter shared across Usage, Connectors, Skills, and Model Picker. */
function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: ReadonlyArray<readonly [T, React.ReactNode]>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`grid w-full grid-flow-col auto-cols-fr items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] p-1 ${className}`}
    >
      {options.map(([id, label]) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(id)}
            className={`inline-flex h-9 min-w-0 items-center justify-center truncate rounded-full px-2.5 text-[12.5px] font-medium transition-all sm:px-3.5 sm:text-[13px] ${
              active
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                : 'text-[var(--text-muted)] hover:bg-[var(--panel-inset)] hover:text-[var(--text)]'
            }`}
          >
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Standardized switch pill shared across Appearance and Skills. */
function ToggleSwitch({
  checked,
  disabled,
  ariaLabel,
  ariaLabelledBy,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  onToggle: () => void;
}) {
  return (
    <LiquidToggle
      compact
      checked={checked}
      disabled={disabled}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      onCheckedChange={() => onToggle()}
    />
  );
}

/* ------------------------------------------------------------------ Appearance ---------- */

export function AppearanceSection() {
  const theme = useTheme((state) => state.theme);
  const setTheme = useTheme((state) => state.setTheme);

  return (
    <div>
      <SectionHeading title="System Preferences" />
      <Blurb>Pick the surface polarity and core identity preferences saved for this device.</Blurb>

      <div className="hark-card max-w-xl space-y-5 rounded-[26px] p-5 sm:p-6">
        <fieldset>
          <legend className="mb-3 text-[13px] font-semibold text-[var(--text)]">Surface Polarity</legend>
          <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Theme">
            {(
              [
                ['light', 'Light · Day Sky'],
                ['dark', 'Dark · Onyx Teal'],
              ] as const
            ).map(([id, label]) => {
              const active = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTheme(id)}
                  className={`flex h-11 items-center justify-center rounded-[14px] text-[13px] font-medium transition-all ${
                    active
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                      : 'bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Notifications ---------- */

export function NotificationsSection() {
  const health = useHealth();
  const settings = useUserSettings();

  const backendTone: Tone = health.isError
    ? 'down'
    : health.data?.status === 'ok'
      ? 'ok'
      : 'degraded';
  const dbTone: Tone =
    health.data?.database === 'connected'
      ? 'ok'
      : health.data?.database === 'error'
        ? 'down'
        : 'degraded';

  return (
    <div>
      <h3 className="mb-2 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
        Notifications &amp; Polling
      </h3>
      <Blurb>
        Vigil checks the backend on a fixed cadence for anything that needs your attention. Every
        pass can raise a card: a task worth doing, a gentle reminder, or something urgent.
      </Blurb>

      <div className="max-w-xl space-y-4">
        <FieldList>
          <Row
            label="Check interval"
            value={
              settings.data
                ? `Every ${settings.data.polling_interval_seconds} seconds`
                : settings.isLoading
                  ? 'Checking...'
                  : 'unknown'
            }
          />
        </FieldList>

        <div className="hark-card rounded-[24px] p-5">
          <h4 className="mb-3 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
            Delivery Status
          </h4>
          <ul className="space-y-2">
            <StatusLine name="Backend" tone={backendTone} detail={health.data?.version} />
            <StatusLine name="Database" tone={dbTone} detail={health.data?.database?.replace('_', ' ')} />
          </ul>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- Profile ---------- */

export function ProfileSection() {
  const device = useSession((state) => state.device);
  const setDisplayName = useSession((state) => state.setDisplayName);
  const personalization = usePersonalization();
  const updatePersonalization = useUpdatePersonalization();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const currentName =
    nameDraft !== null
      ? nameDraft
      : personalization.data?.display_name || device?.user_display_name || 'Paired user';

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = currentName.trim();
    if (!trimmed) return;
    updatePersonalization.mutate(
      {
        body: { display_name: trimmed },
        scope: `personalization:name:${Date.now()}`,
      },
      {
        onSuccess: (updated) => {
          setNameDraft(null);
          setDisplayName(updated.display_name);
          setFeedback('Saved your name to profile and USER.md.');
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  return (
    <div className="max-w-xl space-y-5">
      <div>
        <h3 className="mb-2 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
          Profile
        </h3>
        <Blurb>
          Your name is synced with Vigil&apos;s persistent user profile (<code>USER.md</code>) so the
          agent knows who it is collaborating with across every session.
        </Blurb>

        <form
          onSubmit={handleSaveName}
          className="hark-card mb-4 rounded-[24px] p-5"
        >
          <label
            htmlFor="profile-display-name"
            className="mb-2 block text-[12px] font-medium text-[var(--text-muted)]"
          >
            Preferred Name
          </label>
          <div className="flex items-center gap-2">
            <input
              id="profile-display-name"
              type="text"
              value={currentName}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="e.g. Nas"
              className="flex-1 rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3.5 py-2 text-[13.5px] text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="submit"
              disabled={updatePersonalization.isPending || !currentName.trim()}
              className="h-9 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {updatePersonalization.isPending ? 'Saving...' : 'Save Name'}
            </button>
          </div>
          {feedback ? (
            <p className="mt-2.5 text-[12px] text-[var(--text-muted)]">{feedback}</p>
          ) : null}
        </form>

        <FieldList>
          <Row label="Active Name" value={personalization.data?.display_name || device?.user_display_name || 'Paired user'} />
          <Row label="User ID" value={device?.user_id ?? 'unknown'} />
        </FieldList>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- Security ------------ */

export function SecuritySection() {
  const device = useSession((state) => state.device);
  const signOut = useSession((state) => state.signOut);
  const settings = useUserSettings();
  const updateSettings = useUpdateSettings();
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const approvals = settings.data ? Object.entries(settings.data.approval_defaults) : [];
  const internetEnabled = settings.data?.sandbox_internet_enabled ?? false;

  const fmtDate = (iso: string) => new Date(iso).toLocaleString();

  const handleToggleInternet = () => {
    const next = !internetEnabled;
    setSandboxError(null);
    updateSettings.mutate(
      {
        body: { sandbox_internet_enabled: next },
        scope: `sandbox-internet:${Date.now()}`,
      },
      {
        onError: (err) => setSandboxError(userMessageOf(err)),
      },
    );
  };

  return (
    <div className="max-w-2xl space-y-6">
      <SectionHeading title="Approvals & Sandbox" />
      <Blurb>
        Control sandbox network isolation and device pairing. Each container runs non-root with a
        read-only filesystem; toggle internet access only when runs need external packages or downloads.
      </Blurb>

      <div className="hark-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span id="sandbox-internet-label" className="text-[14px] font-semibold text-[var(--text)]">
                Sandbox internet access
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: internetEnabled ? 'var(--signal-emerald)' : 'var(--text-muted)',
                  }}
                />
                {internetEnabled ? 'Bridge online' : 'Isolated'}
              </span>
            </div>
            <p className="mt-1.5 text-[12.5px] leading-[1.45] text-[var(--text-muted)]">
              Allow shell commands inside <code className="font-mono text-[11.5px]">/workspace</code>{' '}
              (such as <code className="font-mono text-[11.5px]">pip</code> or{' '}
              <code className="font-mono text-[11.5px]">npm</code>) to make outbound requests. Applies on the next turn.
            </p>
          </div>
          <ToggleSwitch
            checked={internetEnabled}
            disabled={settings.isLoading || updateSettings.isPending}
            ariaLabelledBy="sandbox-internet-label"
            onToggle={handleToggleInternet}
          />
        </div>
        {sandboxError ? (
          <p className="mt-3 text-[12px] text-[var(--signal-vermilion)]">{sandboxError}</p>
        ) : null}
      </div>

      <div className="hark-card flex items-center gap-4 rounded-[24px] p-5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[var(--panel-inset-strong)] text-[var(--text)]">
          <Smartphone size={20} strokeWidth={1.5} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold text-[var(--text)]">
            {device?.device_name && !device.device_name.toLowerCase().startsWith('supabase:')
              ? device.device_name
              : 'Paired browser'}
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            {device ? `Last seen ${fmtDate(device.last_seen_at)}` : 'Not paired'}
          </p>
        </div>
        {!IS_MOCK ? (
          <button
            type="button"
            onClick={() => void signOut()}
            className="h-9 shrink-0 rounded-full bg-[var(--tag-urgent-bg)] px-4 text-[12.5px] font-semibold text-[var(--signal-vermilion)] transition-opacity hover:opacity-85"
          >
            Unpair device
          </button>
        ) : null}
      </div>

      <FieldList>
        <Row label="Paired" value={device ? fmtDate(device.created_at) : 'unknown'} />
        <Row label="Device ID" value={device?.device_id ?? 'unknown'} />
        {approvals.map(([tool, choice]) => (
          <Row key={tool} label={`Approval · ${tool}`} value={choice.replace(/_/g, ' ')} />
        ))}
      </FieldList>
    </div>
  );
}

/* --------------------------------------------------------------------- Account ---------- */

export function AccountSection() {
  const device = useSession((state) => state.device);

  return (
    <div className="max-w-xl">
      <h3 className="mb-2 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
        Account
      </h3>
      <Blurb>
        One account lives on the backend. Device keys are separate, so pairing and unpairing never
        touches the account itself.
      </Blurb>

      <FieldList>
        <Row label="Mode" value={IS_MOCK ? 'Simulation' : 'Live'} />
        <Row label="User ID" value={device?.user_id ?? 'unknown'} />
        <Row label="Devices" value="This device" />
      </FieldList>

      {IS_MOCK ? (
        <p className="mt-4 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
          Simulation mode runs on fixture data. Nothing is sent to a backend and any pairing code is
          accepted.
        </p>
      ) : null}
    </div>
  );
}

interface CredTarget {
  name: string;
  keyName: string;
  hint?: string;
}

const CREDENTIAL_CONNECTORS = [
  {
    id: 'groq',
    name: 'Groq',
    keyName: 'GROQ_API_KEY',
    description: 'Fast inference powering voice transcription.',
    hint: 'Create a key at console.groq.com/keys',
    icon: Globe,
  },
  {
    id: 'linode',
    name: 'Linode',
    keyName: 'LINODE_API_TOKEN',
    description: 'Cloud compute and infrastructure access for deployments.',
    hint: 'Personal access token from cloud.linode.com/profile/tokens',
    icon: Database,
  },
] as const;

function CredentialDialog({
  target,
  saved,
  onSaved,
  onClose,
}: {
  target: CredTarget;
  saved: { masked_value: string } | null;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const setSecret = useSetVaultSecret();
  const deleteSecret = useDeleteVaultSecret();
  const testSecret = useTestVaultSecret();
  const [value, setValue] = useState('');
  const [result, setResult] = useState<VaultValidationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resultId = useId();
  const errorId = useId();
  const key = target.keyName;
  const trimmed = value.trim();
  const credentialDescribedBy = [
    result ? resultId : null,
    error ? errorId : null,
  ]
    .filter(Boolean)
    .join(' ') || undefined;
  const credentialInvalid = Boolean(error || (result && !result.valid));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    setSecret.mutate(
      { body: { key, value: trimmed }, scope: `vault:set:${key}` },
      {
        onSuccess: () => {
          // Notify first: the caller registers the connector while the
          // pending preset is still set, then the dialog closes.
          onSaved?.();
          onClose();
        },
        onError: (err) => setError(userMessageOf(err)),
      }
    );
  };

  const test = () =>
    testSecret.mutate(
      { body: { key, value: trimmed }, scope: `vault:test:${key}` },
      {
        onSuccess: setResult,
        onError: (err) =>
          setResult({ key_name: key, provider: 'unknown', valid: false, status_code: null, message: userMessageOf(err) }),
      }
    );

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={`${target.name} credentials`}
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="hark-card w-full max-w-md space-y-4 rounded-[26px] bg-[var(--surface-solid)] p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-semibold text-[var(--text)]">Connect {target.name}</h3>
            <p className="mt-0.5 font-mono text-[11.5px] text-[var(--text-muted)]">{key}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)]"
          >
            <X size={15} />
          </button>
        </div>
        {target.hint ? <p className="text-[12.5px] text-[var(--text-muted)]">{target.hint}</p> : null}
        {saved ? (
          <p className="rounded-[12px] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12px] text-[var(--text-muted)]">
            Saved: <span className="font-mono">{saved.masked_value}</span>. Enter a new value to replace it.
          </p>
        ) : null}
        <FormField
          label={`${target.name} credential`}
          hideLabel
          invalid={credentialInvalid}
          describedBy={credentialDescribedBy}
        >
          {(fieldProps) => (
            <input
              {...fieldProps}
              type="password"
              autoFocus
              autoComplete="off"
              placeholder="Paste secret token..."
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setResult(null);
              }}
              className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
            />
          )}
        </FormField>
        {result ? (
          <FormFeedback
            id={resultId}
            as="div"
            tone={result.valid ? 'status' : 'error'}
            className="flex items-start gap-1.5 text-[12px]"
          >
            {result.valid ? <Check size={13} className="mt-0.5 shrink-0" /> : <X size={13} className="mt-0.5 shrink-0 text-[var(--signal-vermilion)]" />}
            <span>{result.message}</span>
          </FormFeedback>
        ) : null}
        {error ? <FormFeedback id={errorId} tone="error">{error}</FormFeedback> : null}
        <div className="flex items-center justify-between gap-2 pt-1">
          {saved ? (
            <button
              type="button"
              disabled={deleteSecret.isPending}
              onClick={() => deleteSecret.mutate({ key, scope: `vault:delete:${key}` }, { onSuccess: onClose })}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--signal-vermilion)] hover:bg-[var(--tag-urgent-bg)] disabled:opacity-40"
            >
              <Trash2 size={12} /> Disconnect
            </button>
          ) : <span />}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={test}
              disabled={testSecret.isPending || !trimmed}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--verb-pill-secondary-bg)] px-4 text-[12px] font-medium text-[var(--verb-pill-secondary-text)] disabled:opacity-40"
            >
              <ShieldCheck size={12} /> {testSecret.isPending ? 'Testing...' : 'Test'}
            </button>
            <button
              type="submit"
              disabled={setSecret.isPending || !trimmed}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
            >
              <Lock size={12} /> Save
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
}

interface MCPGalleryPreset {
  id: string;
  name: string;
  description: string;
  transport: 'stdio' | 'sse';
  command: string;
  requiredKey: string | null;
  icon: typeof Globe;
}

const MCP_PRESETS: MCPGalleryPreset[] = [
  {
    id: 'playwright',
    name: 'Playwright CUA',
    description: 'Interactive Chromium browser automation and DOM/coordinate CUA driver over MCP.',
    transport: 'stdio',
    command: 'npx -y @playwright/mcp@latest --headless',
    requiredKey: null,
    icon: Terminal,
  },
  {
    id: 'firecrawl',
    name: 'Firecrawl',
    description: 'Cloud browser web scraper, dynamic JS rendering, and screenshots.',
    transport: 'stdio',
    command: 'npx -y @firecrawl/mcp-server',
    requiredKey: 'FIRECRAWL_API_KEY',
    icon: Globe,
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Repository inspection, issue backlog, pull requests, and commit logs.',
    transport: 'stdio',
    command: 'npx -y @modelcontextprotocol/server-github',
    requiredKey: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    icon: GitBranch,
  },
  {
    id: 'filesystem',
    name: 'Filesystem',
    description: 'Secure workspace filesystem read and write access for local runs.',
    transport: 'stdio',
    command: 'npx -y @modelcontextprotocol/server-filesystem /workspace',
    requiredKey: null,
    icon: Terminal,
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Issue tracker, project roadmap, cycles, and team backlog management.',
    transport: 'stdio',
    command: 'npx -y @linear/mcp-server',
    requiredKey: 'LINEAR_API_KEY',
    icon: Globe,
  },
];

function MCPServerItem({
  server,
  onUnregister,
  unregisterPending,
}: {
  server: MCPServerResponse;
  onUnregister: (name: string) => void;
  unregisterPending: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const toolsQuery = useMCPServerTools(expanded ? server.name : null);
  const updateToolLevel = useUpdateMCPToolLevel();
  const refreshServer = useRefreshMCPServer();

  return (
    <li className="rounded-[18px] bg-[var(--panel-inset-strong)] px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown size={13} className="shrink-0 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-[var(--text-muted)]" />
          )}
          <span className="truncate font-mono text-xs font-medium">{server.name}</span>
          <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
            {server.transport} · {server.enabled ? 'Enabled' : 'Discovered'}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={`Refresh tools for ${server.name}`}
            title="Refresh tools"
            disabled={refreshServer.isPending}
            onClick={() =>
              refreshServer.mutate({
                name: server.name,
                scope: `mcp:refresh:${server.name}`,
              })
            }
            className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-40"
          >
            <RefreshCw size={12} className={refreshServer.isPending ? 'animate-spin' : undefined} />
          </button>
          <button
            type="button"
            aria-label={`Unregister ${server.name}`}
            disabled={unregisterPending}
            onClick={() => onUnregister(server.name)}
            className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-40"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-2.5 border-t border-[var(--border)] pt-2.5">
          {toolsQuery.isLoading ? (
            <p className="text-[11px] text-[var(--text-muted)]">Loading discovered tools...</p>
          ) : toolsQuery.data && toolsQuery.data.length > 0 ? (
            <ul className="space-y-1.5">
              {toolsQuery.data.map((tool) => {
                const isLocal = tool.level === 'local' || tool.level === 'read';
                return (
                  <li
                    key={tool.name}
                    className="flex items-center justify-between gap-3 rounded bg-[color-mix(in_srgb,var(--text)_3%,transparent)] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-mono text-[11px] font-medium text-[var(--text)]">
                        {tool.name}
                      </span>
                      {tool.description ? (
                        <span className="block truncate text-[10px] text-[var(--text-muted)]">
                          {tool.description}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={updateToolLevel.isPending}
                      onClick={() =>
                        updateToolLevel.mutate({
                          serverName: server.name,
                          toolName: tool.name,
                          body: { level: isLocal ? 'external' : 'local' },
                          scope: `mcp:level:${server.name}:${tool.name}`,
                        })
                      }
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                        isLocal
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                          : 'bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {isLocal ? 'Auto (Local)' : 'Approve (External)'}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              No tools discovered yet. Click refresh to re-run discovery.
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function ConnectorsSection() {
  const queryClient = useQueryClient();
  const connectors = useConnectors();
  const syncConnector = useSyncConnector();
  const [gmailConnecting, setGmailConnecting] = useState(false);
  const [connectorFeedback, setConnectorFeedback] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    const oauthError = params.get('oauth_error');
    if (connected) {
      setConnectorFeedback(`Connected ${connected} account successfully. Initial sync started.`);
      void queryClient.invalidateQueries({ queryKey: ['connectors'] });
    } else if (oauthError) {
      setConnectorFeedback(`OAuth connection error: ${oauthError}`);
    }
  }, [queryClient]);

  const handleConnectGmail = async () => {
    setGmailConnecting(true);
    setConnectorFeedback(null);
    try {
      const res = await api.authorizeGoogleConnector('gmail');
      if (res.authorization_url && res.authorization_url !== '#mock-google-oauth') {
        window.location.href = res.authorization_url;
      } else {
        setConnectorFeedback('Simulation mode: Google OAuth redirect skipped.');
      }
    } catch (err) {
      setConnectorFeedback(userMessageOf(err));
    } finally {
      setGmailConnecting(false);
    }
  };

  const handleDisconnectAccount = async (accountId: string) => {
    try {
      await api.deleteConnectorAccount(accountId, `connector:delete:${accountId}`);
      void queryClient.invalidateQueries({ queryKey: ['connectors'] });
    } catch (err) {
      setConnectorFeedback(userMessageOf(err));
    }
  };
  const userSettings = useUserSettings();
  const updateSettings = useUpdateSettings();

  // Vault queries and mutations
  const vaultSecrets = useVaultSecrets();

  // MCP servers queries and mutations
  const mcpServers = useMCPServers();
  const registerMCP = useRegisterMCPServer();
  const unregisterMCP = useUnregisterMCPServer();

  const [credTarget, setCredTarget] = useState<CredTarget | null>(null);
  // A preset whose Connect click was interrupted to ask for its credential.
  // The credential dialog runs onSaved after the vault write so the
  // registration that the click intended can finish instead of being dropped.
  const [pendingPreset, setPendingPreset] = useState<MCPGalleryPreset | null>(null);
  // Local state for custom studio
  const [studioOpen, setStudioOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customTransport, setCustomTransport] = useState<'stdio' | 'sse'>('stdio');
  const [customTarget, setCustomTarget] = useState('');
  const [studioFeedback, setStudioFeedback] = useState<string | null>(null);

  const handleRegisterCustomMCP = (e: React.FormEvent) => {
    e.preventDefault();
    const name = customName.trim();
    const target = customTarget.trim();
    if (!name || !target) return;

    registerMCP.mutate(
      {
        body: {
          name,
          transport: customTransport,
          command: customTransport === 'stdio' ? target : undefined,
          url: customTransport === 'sse' ? target : undefined,
        },
        scope: `mcp:register:${name}`,
      },
      {
        onSuccess: () => {
          setCustomName('');
          setCustomTarget('');
          setStudioFeedback(`Registered MCP server "${name}". Discovery started.`);
          setTimeout(() => setStudioFeedback(null), 4000);
        },
        onError: (err) => {
          setStudioFeedback(userMessageOf(err));
        },
      }
    );
  };

  const [connectorSearch, setConnectorSearch] = useState('');
  const [connectorFilter, setConnectorFilter] = useState<'all' | 'mcp' | 'oauth' | 'vault'>('all');

  const queryLower = connectorSearch.trim().toLowerCase();
  const filteredPresets = MCP_PRESETS.filter((preset) => {
    if (!queryLower) return true;
    return (
      preset.name.toLowerCase().includes(queryLower) ||
      preset.description.toLowerCase().includes(queryLower) ||
      preset.id.toLowerCase().includes(queryLower)
    );
  });

  const showOauth = connectorFilter === 'all' || connectorFilter === 'oauth';
  const showMcp = connectorFilter === 'all' || connectorFilter === 'mcp';
  const showVault = connectorFilter === 'all' || connectorFilter === 'vault';

  return (
    <div className="space-y-8">
      <SectionHeading
        title="Connectors & MCP"
        action={
          <SearchPill
            value={connectorSearch}
            onChange={setConnectorSearch}
            placeholder="Search connectors"
            ariaLabel="Search connectors"
            className="sm:w-[340px]"
          />
        }
      />

      <SegmentedTabs
        value={connectorFilter}
        onChange={setConnectorFilter}
        options={
          [
            ['all', 'All'],
            ['mcp', 'MCP'],
            ['oauth', 'OAuth'],
            ['vault', 'Services'],
          ] as const
        }
      />

      {IS_MOCK ? (
        <p className="max-w-2xl rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
          Simulation mode: the saved keys, and provider checks on this page are
          fixtures. Nothing reaches a real provider.
        </p>
      ) : null}

      {/* 1. Linked Connectors / OAuth */}
      {showOauth ? (
      <div className="space-y-4">
        <div className="hark-card flex flex-wrap items-center justify-between gap-3 rounded-[24px] px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[var(--text)]">Connectors</h3>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
              Linked accounts feed Vigil the signals it watches over.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {connectors.data && connectors.data.length > 0 ? (
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
            ) : null}
            <button
              type="button"
              disabled={gmailConnecting}
              onClick={() => void handleConnectGmail()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-50"
            >
              <Plus size={14} strokeWidth={2} />
              {gmailConnecting ? 'Connecting...' : 'Connect Gmail'}
            </button>
          </div>
        </div>

        {connectorFeedback ? (
          <p className="max-w-2xl rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-2.5 text-[12.5px] text-[var(--text)]">
            {connectorFeedback}
          </p>
        ) : null}

        {connectors.data && connectors.data.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {connectors.data.map((account) => (
              <li
                key={account.id}
                className="hark-card flex items-center justify-between gap-2 rounded-[22px] px-5 py-3.5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold text-[var(--text)]">
                    {account.account_label}
                  </span>
                  <span className="block text-[12px] text-[var(--text-muted)]">
                    {account.connector_id} · {account.status.replace(/_/g, ' ')}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Refresh ${account.account_label}`}
                    disabled={syncConnector.isPending}
                    onClick={() =>
                      syncConnector.mutate({
                        accountId: account.id,
                        scope: `connector:sync:${account.id}`,
                      })
                    }
                    className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--panel-inset-strong)] px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-40"
                  >
                    <RefreshCw
                      size={12}
                      strokeWidth={1.6}
                      className={syncConnector.isPending ? 'animate-spin' : undefined}
                    />
                    Refresh
                  </button>
                  <button
                    type="button"
                    aria-label={`Disconnect ${account.account_label}`}
                    onClick={() => void handleDisconnectAccount(account.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--tag-urgent-bg)] hover:text-[var(--signal-vermilion)]"
                  >
                    <Trash2 size={13} strokeWidth={1.5} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3 text-[13px] text-[var(--text-muted)]">
            {connectors.isLoading ? 'Checking connectors...' : 'No connectors linked yet.'}
          </p>
        )}

        {syncConnector.isError ? (
          <p role="alert" className="text-[12px] text-[var(--signal-vermilion)]">
            {userMessageOf(syncConnector.error)}
          </p>
        ) : null}
      </div>
      ) : null}

      {/* 3. 1-Click MCP Preset Gallery */}
      {showMcp ? (
      <div className="space-y-4">
        <div>
          <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            1-Click MCP Preset Gallery
          </h3>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Standard Model Context Protocol servers configured with optimal transports and vault environment variable injection.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {filteredPresets.map((preset) => {
            const Icon = preset.icon;
            const isRegistered = mcpServers.data?.some(
              (s) => s.name === preset.id || s.name === preset.name
            );
            const keyConfigured =
              !preset.requiredKey ||
              vaultSecrets.data?.some((k) => k.key_name === preset.requiredKey);

            return (
              <div
                key={preset.id}
                className="hark-card flex flex-col justify-between rounded-[24px] p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--panel-inset-strong)] text-[var(--text)]">
                      <Icon size={16} strokeWidth={1.6} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="truncate text-[14px] font-semibold text-[var(--text)]">{preset.name}</h4>
                      <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                        {preset.transport}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={registerMCP.isPending || isRegistered}
                    onClick={() => {
                      if (!keyConfigured && preset.requiredKey) {
                        // Ask for the credential first, then register on save.
                        setPendingPreset(preset);
                        setCredTarget({ name: preset.name, keyName: preset.requiredKey });
                        return;
                      }
                      registerMCP.mutate({
                        body: {
                          name: preset.id,
                          transport: preset.transport,
                          command: preset.command,
                        },
                        scope: `mcp:preset:${preset.id}`,
                      });
                    }}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all disabled:opacity-75 ${
                      isRegistered
                        ? 'bg-[var(--panel-inset-strong)] text-[var(--text-muted)]'
                        : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] hover:scale-[1.02]'
                    }`}
                  >
                    {isRegistered ? 'Connected' : 'Connect'}
                  </button>
                </div>

                <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  {preset.description}
                </p>

                <div className="mt-3.5 flex items-center justify-between border-t border-[var(--border)] pt-2.5 text-[11px]">
                  <span className="text-[var(--text-muted)]">Requires</span>
                  {preset.requiredKey ? (
                    <button
                      type="button"
                      onClick={() => setCredTarget({ name: preset.name, keyName: preset.requiredKey! })}
                      className={`font-mono text-[10.5px] ${
                        keyConfigured ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {preset.requiredKey} {keyConfigured ? 'set' : '(add)'}
                    </button>
                  ) : (
                    <span className="text-[var(--text-muted)]">None</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* 4. Custom MCP Server Registration Studio */}
        <div className="hark-card overflow-hidden rounded-[24px]">
          <button
            type="button"
            onClick={() => setStudioOpen(!studioOpen)}
            className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-[var(--panel-inset)]"
          >
            <div className="flex items-center gap-2.5">
              <Terminal size={16} className="text-[var(--text-muted)]" />
              <span className="text-[14px] font-semibold text-[var(--text)]">Custom MCP Server Studio</span>
            </div>
            <span className="rounded-full bg-[var(--panel-inset-strong)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)]">
              {studioOpen ? 'Close' : '+ Add'}
            </span>
          </button>

          {studioOpen ? (
            <div className="border-t border-[var(--border)] p-5">
              <p className="mb-4 text-[12.5px] text-[var(--text-muted)]">
                Register a bespoke Model Context Protocol server over stdio command execution or remote HTTP Server-Sent Events (SSE).
              </p>

              <form onSubmit={handleRegisterCustomMCP} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="custom-mcp-name" className="mb-1 block text-[11.5px] font-medium text-[var(--text-muted)]">
                      Server Name
                    </label>
                    <input
                      id="custom-mcp-name"
                      type="text"
                      placeholder="e.g. internal-docs-mcp"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>
                  <FieldGroup
                    legend="Transport"
                    mode="radiogroup"
                    groupClassName="grid grid-cols-2 gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-1"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={customTransport === 'stdio'}
                      onClick={() => setCustomTransport('stdio')}
                      className={`rounded-[9px] py-1 text-[12px] font-medium transition-colors ${
                        customTransport === 'stdio'
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      stdio
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={customTransport === 'sse'}
                      onClick={() => setCustomTransport('sse')}
                      className={`rounded-[9px] py-1 text-[12px] font-medium transition-colors ${
                        customTransport === 'sse'
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      sse
                    </button>
                  </FieldGroup>
                </div>

                <div>
                  <label htmlFor="custom-mcp-target" className="mb-1 block text-[11.5px] font-medium text-[var(--text-muted)]">
                    {customTransport === 'stdio' ? 'Command' : 'Endpoint URL'}
                  </label>
                  <input
                    id="custom-mcp-target"
                    type="text"
                    placeholder={
                      customTransport === 'stdio'
                        ? 'e.g. npx -y @modelcontextprotocol/server-fetch'
                        : 'e.g. https://mcp.internal.acme.com/sse'
                    }
                    value={customTarget}
                    onChange={(e) => setCustomTarget(e.target.value)}
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="submit"
                    disabled={registerMCP.isPending || !customName.trim() || !customTarget.trim()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <Plus size={14} />
                    Register Server
                  </button>
                  {studioFeedback ? (
                    <span className="text-[12px] text-[var(--text)]">{studioFeedback}</span>
                  ) : null}
                </div>
              </form>
            </div>
          ) : null}
        </div>

        {/* 5. Connected MCP Servers & Tool Permissions */}
        {mcpServers.data && mcpServers.data.length > 0 ? (
          <div className="space-y-2.5">
            <h4 className="px-1 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              Connected MCP Servers ({mcpServers.data.length})
            </h4>
            <ul className="space-y-2">
              {mcpServers.data.map((srv) => (
                <MCPServerItem
                  key={srv.id}
                  server={srv}
                  unregisterPending={unregisterMCP.isPending}
                  onUnregister={(name) =>
                    unregisterMCP.mutate({
                      name,
                      scope: `mcp:unregister:${name}`,
                    })
                  }
                />
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      ) : null}

      {/* Credential connectors (key-based services) */}
      {showVault ? (
      <div className="space-y-4">
        <div>
          <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            Service Connectors
          </h3>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Click a card to add or update its credentials. Keys are stored encrypted and never shown again.
          </p>
        </div>
        {!queryLower || 'postgresql core database pgvector'.includes(queryLower) ? (
        <div className="hark-card flex items-start justify-between gap-3 rounded-[24px] p-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--panel-inset-strong)] text-[var(--text)]">
              <Database size={16} strokeWidth={1.6} />
            </div>
            <div className="min-w-0">
              <h4 className="text-[14px] font-semibold text-[var(--text)]">PostgreSQL</h4>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                Vigil&apos;s core database (with pgvector). It stores runs, memory and settings, and is not an MCP
                server. It is configured at deploy time and cannot be disabled or removed here.
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-[var(--panel-inset-strong)] px-3 py-1 text-[11.5px] font-semibold text-[var(--text-muted)]">
            Required
          </span>
        </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {CREDENTIAL_CONNECTORS.filter(
            (c) =>
              !queryLower ||
              c.name.toLowerCase().includes(queryLower) ||
              c.description.toLowerCase().includes(queryLower) ||
              c.keyName.toLowerCase().includes(queryLower),
          ).map((c) => {
            const Icon = c.icon;
            const saved = vaultSecrets.data?.find((k) => k.key_name === c.keyName);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCredTarget({ name: c.name, keyName: c.keyName, hint: c.hint })}
                className="hark-card flex flex-col rounded-[24px] p-5 text-left transition-transform hover:scale-[1.01]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--panel-inset-strong)] text-[var(--text)]">
                      <Icon size={16} strokeWidth={1.6} />
                    </div>
                    <h4 className="truncate text-[14px] font-semibold text-[var(--text)]">{c.name}</h4>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-semibold ${
                      saved
                        ? 'bg-[var(--panel-inset-strong)] text-[var(--text-muted)]'
                        : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                    }`}
                  >
                    {saved ? 'Connected' : 'Connect'}
                  </span>
                </div>
                <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">{c.description}</p>
              </button>
            );
          })}
        </div>
      </div>
      ) : null}

      {credTarget ? (
        <CredentialDialog
          target={credTarget}
          saved={vaultSecrets.data?.find((k) => k.key_name === credTarget.keyName) ?? null}
          onSaved={() => {
            // Finish the registration the Connect click started before it
            // stopped to ask for the credential.
            const preset = pendingPreset;
            if (!preset) return;
            setPendingPreset(null);
            registerMCP.mutate({
              body: {
                name: preset.id,
                transport: preset.transport,
                command: preset.command,
              },
              scope: `mcp:preset:${preset.id}`,
            });
          }}
          onClose={() => {
            setCredTarget(null);
            setPendingPreset(null);
          }}
        />
      ) : null}


      {/* 0. Default Browser & CUA Driver */}
      {connectorFilter === 'all' ? (
      <section aria-labelledby="browser-driver-heading" className="hark-card rounded-[26px] p-6 space-y-4">
        <div className="space-y-1">
          <h3 id="browser-driver-heading" className="text-[16px] font-semibold text-[var(--text)]">
            Default Browser &amp; CUA Driver
          </h3>
          <p className="text-[13px] text-[var(--text-muted)]">
            Choose which browser backend the agent uses by default for built-in{' '}
            <code className="font-mono text-[12px]">browser_*</code> tools, and enable or disable
            individual drivers.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="default-browser-driver"
              className="block text-[12px] font-medium text-[var(--text)]"
            >
              Default browser driver
            </label>
            <select
              id="default-browser-driver"
              aria-label="Default browser driver"
              value={userSettings.data?.default_browser_driver ?? 'auto'}
              disabled={userSettings.isLoading || updateSettings.isPending}
              onChange={(e) => {
                const next = e.target.value as BrowserDriverChoice;
                updateSettings.mutate({
                  body: { default_browser_driver: next },
                  scope: `browser-driver-${next}`,
                });
              }}
              className="w-full max-w-md rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
            >
              <option value="auto">Auto (Firecrawl if key set → Local CUA/CDP → MCP)</option>
              <option value="cdp">Local Chromium CUA / CDP (interactive local browser)</option>
              <option value="firecrawl">Firecrawl Cloud Browser (/v2/interact)</option>
              <option value="mcp">MCP Browser Bridge (delegates to Playwright/Puppeteer MCP)</option>
              <option value="disabled">Disabled (turn off built-in browser_* tools)</option>
            </select>
          </div>

          <FieldGroup
            legend="Enabled browser drivers"
            mode="fieldset"
            className="space-y-2 border-t border-[var(--border)] pt-3"
            legendClassName="text-[12px] font-medium text-[var(--text)]"
            groupClassName="grid gap-2.5 sm:grid-cols-3"
          >
            {(
              [
                {
                  id: 'cdp',
                  label: 'Local CUA / CDP',
                  desc: 'Built-in Chromium interactive driver',
                },
                {
                  id: 'firecrawl',
                  label: 'Firecrawl Browser',
                  desc: 'Cloud CUA via FIRECRAWL_API_KEY',
                },
                {
                  id: 'mcp',
                  label: 'MCP Browser Bridge',
                  desc: 'Route browser_* to connected MCP',
                },
              ] as const
            ).map((driver) => {
              const disabledList = userSettings.data?.disabled_browser_drivers ?? [];
              const isEnabled = !disabledList.includes(driver.id);
              return (
                <label
                  key={driver.id}
                  className="flex items-start gap-2.5 rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3 cursor-pointer transition-colors hover:bg-[var(--card-hover)]"
                >
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    disabled={userSettings.isLoading || updateSettings.isPending}
                    onChange={() => {
                      const nextDisabled = isEnabled
                        ? [...disabledList, driver.id]
                        : disabledList.filter((d) => d !== driver.id);
                      updateSettings.mutate({
                        body: { disabled_browser_drivers: nextDisabled },
                        scope: `browser-disabled-${driver.id}-${!isEnabled}`,
                      });
                    }}
                    className="mt-0.5 h-4 w-4 rounded accent-[var(--btn-primary-bg)]"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-[12.5px] font-medium text-[var(--text)]">
                      {driver.label}
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {driver.desc}
                    </span>
                  </span>
                </label>
              );
            })}
          </FieldGroup>
        </div>
      </section>
      ) : null}
    </div>
  );
}


/* ----------------------------------------------------------------------- Usage ---------- */

function formatRemainingTtl(expiresAt: string | null, ttlSeconds: number | null): string {
  if (expiresAt) {
    const diffSec = Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000);
    if (diffSec <= 0) return 'expired';
    if (diffSec < 60) return `${diffSec}s left`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m left`;
    return `${Math.floor(diffSec / 3600)}h left`;
  }
  return ttlSeconds !== null ? `${ttlSeconds}s TTL` : 'no TTL';
}

function formatDurationBadge(rawSeconds: string): string {
  const sec = Number.parseInt(rawSeconds, 10);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (sec >= 60) return `${Math.round(sec / 60)}m`;
  return `${sec}s`;
}

function jobDotColor(status: JobItem['status']): string {
  if (status === 'completed') return 'var(--signal-emerald)';
  if (status === 'failed') return 'var(--signal-vermilion)';
  if (status === 'locked') return 'var(--signal-amber)';
  return 'var(--text-muted)';
}

function ConfigMetricTile({
  label,
  hint,
  unit,
  value,
  min,
  max,
  invalid,
  describedBy,
  onChange,
}: {
  label: string;
  hint: string;
  unit: string;
  value: string;
  min: number;
  max: number;
  invalid?: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}) {
  return (
    <label
      className={`group block rounded-[18px] border bg-[var(--panel-inset-strong)] px-4 py-3.5 transition-colors focus-within:border-[var(--border-strong)] ${
        invalid ? 'border-[var(--signal-vermilion)]' : 'border-transparent'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-muted)]">{label}</span>
        {hint ? (
          <span className="text-[11px] font-medium tabular text-[var(--text-muted)]">{hint}</span>
        ) : null}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-w-0 bg-transparent text-[22px] font-normal leading-none tracking-[-0.02em] tabular text-[var(--text)] outline-none"
          style={{ fontFamily: 'var(--font-serif)' }}
        />
        <span className="shrink-0 text-[12px] font-medium text-[var(--text-muted)]">{unit}</span>
      </div>
    </label>
  );
}

function formatContextCompact(tokens: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) return `${Math.round((tokens / 1_000_000) * 10) / 10}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return `${tokens}`;
}

function cleanModelTitle(nameOrId: string): string {
  const trimmed = nameOrId.trim();
  if (!trimmed) return '';
  const withoutPrefix = trimmed.includes('/') && !trimmed.includes(' ')
    ? trimmed.slice(trimmed.indexOf('/') + 1)
    : trimmed;
  return withoutPrefix.replace(/\s*\(free\)\s*$/i, '').replace(/:free$/i, '').trim();
}

type ProviderSlug = 'meta' | 'xiaomi' | 'google' | 'openrouter' | 'opencode';

const PROVIDER_TAB_OPTIONS: ReadonlyArray<readonly [ProviderSlug, React.ReactNode]> = (
  [
    ['meta', 'Meta'],
    ['xiaomi', 'Xiaomi'],
    ['google', 'Google'],
    ['openrouter', 'OpenRouter'],
    ['opencode', 'OpenCode'],
  ] as const
).map(([slug, label]) => [
  slug,
  <span key={slug} className="inline-flex items-center gap-2">
    <ProviderLogo slug={slug} size={15} />
    {label}
  </span>,
] as const);

function AIModelPickerCard() {
  const [refreshLive, setRefreshLive] = useState(false);
  const catalogQuery = useModelCatalog({ refresh: refreshLive });
  const vaultSecrets = useVaultSecrets();
  const updateSettings = useUpdateSettings();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ProviderSlug | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [credTarget, setCredTarget] = useState<CredTarget | null>(null);
  const [modelFeedback, setModelFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const catalog = catalogQuery.data;
  const providers: ProviderCatalogItem[] = catalog?.providers ?? [];
  const activeProviderSlug = (catalog?.active_provider || 'meta') as ProviderSlug;
  const activeModelId = catalog?.active_model_id || '';
  const activeProvider = providers.find((p) => p.slug === activeProviderSlug) ?? providers[0] ?? null;
  const activeModelSpec = activeProvider?.models.find((m) => m.id === activeModelId) ?? null;

  const modalTabSlug = activeTab ?? activeProviderSlug;
  const modalProvider = providers.find((p) => p.slug === modalTabSlug) ?? activeProvider;

  const searchTrimmed = modelSearch.trim();
  const searchLower = searchTrimmed.toLowerCase();
  const filteredModels: CatalogModelItem[] = (modalProvider?.models ?? []).filter((m) => {
    if (!searchLower) return true;
    return (
      m.id.toLowerCase().includes(searchLower) ||
      m.display_name.toLowerCase().includes(searchLower)
    );
  });
  const hasExactSearchMatch =
    Boolean(searchTrimmed) &&
    (modalProvider?.models ?? []).some((m) => m.id.toLowerCase() === searchLower);

  const selectModel = (providerSlug: string, modelId: string) => {
    setModelFeedback(null);
    updateSettings.mutate(
      {
        body: {
          preferred_model_provider: providerSlug,
          preferred_model_id: modelId,
        },
        scope: 'settings:model',
      },
      {
        onSuccess: (updated) => {
          const nextId = updated.preferred_model_id || modelId;
          const nextProvider = providers.find((p) => p.slug === providerSlug);
          const nextSpec = nextProvider?.models.find((m) => m.id === nextId);
          setPickerOpen(false);
          setModelSearch('');
          setActiveTab(null);
          setModelFeedback({
            tone: 'ok',
            text: `Active model updated to ${cleanModelTitle(nextSpec?.display_name || nextId)}.`,
          });
        },
        onError: (err) => setModelFeedback({ tone: 'err', text: userMessageOf(err) }),
      },
    );
  };

  const openCredentialFor = (prov: ProviderCatalogItem) => {
    setCredTarget({
      name: prov.display_name,
      keyName: prov.vault_key,
      hint: prov.hint,
    });
  };

  const configuredProviders = providers.filter((p) => p.has_key);
  const unconfiguredProviders = providers.filter((p) => !p.has_key);
  const orderedCredentialProviders = [...configuredProviders, ...unconfiguredProviders];

  const modalLiveCount = (modalProvider?.models ?? []).filter((m) => m.source === 'live').length;

  return (
    <section aria-labelledby="ai-model-picker-heading" className="hark-card rounded-[26px] p-5 sm:p-6 space-y-4">
      <div>
        <h4
          id="ai-model-picker-heading"
          className="text-[17px] font-medium tracking-[-0.02em] text-[var(--text)]"
        >
          AI model
        </h4>
        <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
          Used for your main agent and every sub-agent it delegates to.
        </p>
      </div>

      <button
        type="button"
        onClick={() => {
          setActiveTab(activeProviderSlug);
          setModelSearch('');
          setPickerOpen(true);
        }}
        className="group flex w-full items-center gap-3.5 rounded-[24px] border border-[var(--border-strong)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_14%,var(--panel-inset-strong)),var(--panel-inset))] p-4 text-left transition-colors hover:border-[var(--accent)] sm:gap-4 sm:rounded-[26px] sm:p-5"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-[var(--accent)] text-[var(--accent-ink)] sm:h-12 sm:w-12 sm:rounded-[18px]">
          <ProviderLogo slug={activeProviderSlug} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)]">
            <span>{activeProvider?.display_name ?? 'Model'}</span>
            {activeProvider && (activeProvider.has_key || activeProvider.supports_public_access) ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--signal-emerald)]"
              />
            ) : null}
          </div>
          <div className="mt-0.5 truncate text-[17px] font-medium tracking-[-0.02em] text-[var(--text)] sm:text-[21px]">
            {cleanModelTitle(activeModelSpec?.display_name || activeModelId) || 'Loading...'}
          </div>
        </div>
        <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] transition-transform group-hover:scale-[1.02] sm:h-9 sm:px-4 sm:text-[12.5px]">
          Switch
        </span>
      </button>

      {orderedCredentialProviders.length > 0 ? (
        <div className="border-t border-[var(--border)] pt-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-muted)]">
            <span>Platforms</span>
            <span>
              {configuredProviders.length > 0
                ? `${configuredProviders.length} connected`
                : 'Tap a platform to connect'}
            </span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {orderedCredentialProviders.map((prov) => {
              const dot = prov.has_key
                ? 'var(--signal-emerald)'
                : prov.supports_public_access
                  ? 'var(--signal-amber)'
                  : 'var(--text-muted)';
              const statusText =
                prov.key_source === 'vault' || prov.key_source === 'env'
                  ? 'Connected'
                  : prov.supports_public_access
                    ? 'Included'
                    : 'Connect';
              return (
                <button
                  key={prov.slug}
                  type="button"
                  onClick={() => openCredentialFor(prov)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
                    prov.has_key
                      ? 'border-[var(--border-strong)] bg-[var(--panel-inset-strong)] text-[var(--text)] hover:bg-[var(--card-hover)]'
                      : 'border-[var(--border)] bg-[var(--panel-inset)] text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  <ProviderLogo slug={prov.slug} size={14} />
                  <span>{prov.display_name}</span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: dot }}
                  />
                  <span className="text-[10.5px] text-[var(--text-muted)]">{statusText}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {modelFeedback ? (
        <p
          className={`text-[12px] ${
            modelFeedback.tone === 'err' ? 'text-[var(--signal-vermilion)]' : 'text-[var(--signal-emerald)]'
          }`}
        >
          {modelFeedback.text}
        </p>
      ) : null}

      <DocumentModal
        open={pickerOpen}
        onClose={() => {
          setPickerOpen(false);
          setModelSearch('');
        }}
        ariaLabel="Select AI Model"
        title="Select AI Model"
        maxWidthClass="max-w-3xl"
        action={
          <button
            type="button"
            disabled={catalogQuery.isFetching}
            onClick={() => {
              if (refreshLive) {
                void catalogQuery.refetch();
              } else {
                setRefreshLive(true);
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-3 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 sm:px-4"
          >
            <RefreshCw size={13} className={catalogQuery.isFetching ? 'animate-spin' : undefined} />
            <span className="hidden sm:inline">{catalogQuery.isFetching ? 'Syncing...' : 'Refresh'}</span>
          </button>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <SegmentedTabs
              className="min-w-max sm:w-full sm:min-w-0"
              options={PROVIDER_TAB_OPTIONS}
              value={modalTabSlug}
              onChange={(next) => {
                setActiveTab(next);
                setModelSearch('');
              }}
            />
          </div>

          <div className="flex items-center gap-2">
            <SearchPill
              value={modelSearch}
              onChange={setModelSearch}
              placeholder={
                modalProvider
                  ? `Search ${modalProvider.display_name} models`
                  : 'Search models...'
              }
              ariaLabel="Search AI models"
              className="h-11 flex-1"
            />
            {modalProvider ? (
              <button
                type="button"
                onClick={() => openCredentialFor(modalProvider)}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3.5 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--card-hover)] sm:px-4"
              >
                <ProviderLogo slug={modalProvider.slug} size={15} />
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: modalProvider.has_key
                      ? 'var(--signal-emerald)'
                      : modalProvider.supports_public_access
                        ? 'var(--signal-amber)'
                        : 'var(--signal-vermilion)',
                  }}
                />
                <span>
                  {modalProvider.has_key ? 'Connected' : 'Connect'}
                </span>
              </button>
            ) : null}
          </div>

          <div className="hark-card min-h-0 flex-1 overflow-y-auto rounded-[28px] p-2 sm:p-3">
            <div className="space-y-1">
              {searchTrimmed && !hasExactSearchMatch && modalProvider ? (
                <button
                  type="button"
                  disabled={updateSettings.isPending}
                  onClick={() => selectModel(modalProvider.slug, searchTrimmed)}
                  className="flex w-full items-center justify-between gap-3 rounded-[20px] border border-dashed border-[var(--border-strong)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--panel-inset-strong)] sm:px-4 sm:py-3.5"
                >
                  <div className="min-w-0">
                    <span className="text-[14px] font-medium text-[var(--text)]">
                      Use &ldquo;{searchTrimmed}&rdquo;
                    </span>
                    <span className="mt-0.5 block text-[12px] text-[var(--text-muted)]">
                      Run a custom model on {modalProvider.display_name}
                    </span>
                  </div>
                  <ChevronRight size={15} className="shrink-0 text-[var(--text-muted)]" />
                </button>
              ) : null}

              {filteredModels.map((m) => {
                const isSelected =
                  modalProvider?.slug === activeProviderSlug && m.id === activeModelId;
                const ctxLabel = formatContextCompact(m.context_window);
                const chips = [m.vision ? 'Vision' : null, ctxLabel ? `${ctxLabel} context` : null].filter(
                  Boolean,
                ) as string[];
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={updateSettings.isPending || !modalProvider}
                    onClick={() => modalProvider && selectModel(modalProvider.slug, m.id)}
                    className={`flex w-full items-center gap-3 rounded-[20px] border px-3.5 py-3 text-left transition-colors disabled:opacity-50 sm:px-4 sm:py-3.5 ${
                      isSelected
                        ? 'border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-[var(--accent-soft)]'
                        : 'border-transparent hover:bg-[var(--panel-inset-strong)]'
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] bg-[var(--panel-inset-strong)] text-[var(--text)] sm:h-10 sm:w-10 sm:rounded-[14px]">
                      <ProviderLogo slug={modalProvider?.slug ?? ''} size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-medium tracking-[-0.01em] text-[var(--text)] sm:text-[15px]">
                        {cleanModelTitle(m.display_name || m.id)}
                      </span>
                      {chips.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {chips.map((chip) => (
                            <span
                              key={chip}
                              className="rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <span
                      aria-label={isSelected ? 'Active model' : undefined}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                        isSelected
                          ? 'border-transparent bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-strong)] text-transparent'
                      }`}
                    >
                      <Check size={13} strokeWidth={2.6} />
                    </span>
                  </button>
                );
              })}

              {filteredModels.length === 0 && !searchTrimmed ? (
                <p className="px-3 py-8 text-center text-[13px] text-[var(--text-muted)]">
                  No models yet. Connect {modalProvider?.display_name ?? 'a provider'} or tap Refresh to load its models.
                </p>
              ) : null}
            </div>
          </div>

          {modalProvider ? (
            <p className="px-2 text-[12px] text-[var(--text-muted)]">
              {modalLiveCount > 0
                ? `${modalLiveCount} models available`
                : `${modalProvider.models.length} suggested models. Connect a key to load the full list.`}
            </p>
          ) : null}
        </div>
      </DocumentModal>

      {credTarget ? (
        <CredentialDialog
          target={credTarget}
          saved={vaultSecrets.data?.find((k) => k.key_name === credTarget.keyName) ?? null}
          onClose={() => setCredTarget(null)}
        />
      ) : null}
    </section>
  );
}

export function UsageSection() {
  const limits = useLimits();

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <SectionHeading title="Usage & Runtime" />
        <Blurb>
          Select the active AI platform and model, and review sandbox resource ceilings.
        </Blurb>
      </div>

      <AIModelPickerCard />

      <FieldList>
        <Row
          label="Run timeout"
          value={limits.data ? `${limits.data.run_timeout_seconds} seconds` : limits.isLoading ? 'Checking...' : 'unknown'}
        />
        <Row
          label="Sandbox memory"
          value={limits.data ? limits.data.docker_memory_limit : limits.isLoading ? 'Checking...' : 'unknown'}
        />
      </FieldList>
    </div>
  );
}

const REASONING_LEVEL_OPTIONS: ReadonlyArray<{
  value: ReasoningEffortChoice;
  label: string;
  hint: string;
}> = [
  { value: 'low', label: 'Low', hint: 'Fastest turns' },
  { value: 'medium', label: 'Medium', hint: 'Balanced' },
  { value: 'high', label: 'High', hint: 'Deep reasoning' },
];

export function AgentsSection() {
  const limits = useLimits();
  const settings = useUserSettings();
  const updateSettings = useUpdateSettings();
  const statsQuery = useQueueStats();
  const [jobFilter, setJobFilter] = useState<'all' | 'pending' | 'locked' | 'completed' | 'failed'>('all');
  const jobsQuery = useJobsList(jobFilter === 'all' ? { limit: 30 } : { status: jobFilter, limit: 30 });
  const cancelJob = useCancelJob();

  const [reasoningFeedback, setReasoningFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [mainIterDraft, setMainIterDraft] = useState<string | null>(null);
  const [subIterDraft, setSubIterDraft] = useState<string | null>(null);
  const [bgTtlDraft, setBgTtlDraft] = useState<string | null>(null);
  const [subTtlDraft, setSubTtlDraft] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const limitsFeedbackId = useId();

  const mainEffort: ReasoningEffortChoice = settings.data?.main_agent_reasoning_effort ?? 'medium';
  const subEffort: ReasoningEffortChoice = settings.data?.subagent_reasoning_effort ?? 'medium';

  const savedMain = String(settings.data?.main_agent_max_iterations ?? limits.data?.max_steps_per_run ?? 40);
  const savedSub = String(settings.data?.subagent_max_iterations ?? 15);
  const savedBgTtl = String(settings.data?.background_task_ttl_seconds ?? 1800);
  const savedSubTtl = String(settings.data?.subagent_ttl_seconds ?? 900);

  const mainIterVal = mainIterDraft ?? savedMain;
  const subIterVal = subIterDraft ?? savedSub;
  const bgTtlVal = bgTtlDraft ?? savedBgTtl;
  const subTtlVal = subTtlDraft ?? savedSubTtl;

  const parsedMain = Number.parseInt(mainIterVal, 10);
  const parsedSub = Number.parseInt(subIterVal, 10);
  const parsedBgTtl = Number.parseInt(bgTtlVal, 10);
  const parsedSubTtl = Number.parseInt(subTtlVal, 10);
  const mainInvalid = !Number.isFinite(parsedMain) || parsedMain < 1 || parsedMain > 200;
  const subInvalid = !Number.isFinite(parsedSub) || parsedSub < 1 || parsedSub > 100;
  const bgTtlInvalid = !Number.isFinite(parsedBgTtl) || parsedBgTtl < 30 || parsedBgTtl > 86400;
  const subTtlInvalid = !Number.isFinite(parsedSubTtl) || parsedSubTtl < 30 || parsedSubTtl > 86400;

  const isDirty =
    mainIterVal !== savedMain ||
    subIterVal !== savedSub ||
    bgTtlVal !== savedBgTtl ||
    subTtlVal !== savedSubTtl;

  const handleReasoningSelect = (
    target: 'main' | 'subagent',
    level: ReasoningEffortChoice,
  ) => {
    setReasoningFeedback(null);
    updateSettings.mutate(
      {
        body:
          target === 'main'
            ? { main_agent_reasoning_effort: level }
            : { subagent_reasoning_effort: level },
        scope: `agent-reasoning:${target}:${level}:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setReasoningFeedback({
            tone: 'ok',
            text:
              target === 'main'
                ? `Main agent reasoning set to ${level}.`
                : `Default subagent reasoning set to ${level}.`,
          });
          setTimeout(() => setReasoningFeedback(null), 3000);
        },
        onError: (err) => setReasoningFeedback({ tone: 'err', text: userMessageOf(err) }),
      },
    );
  };

  const handleResetDrafts = () => {
    setMainIterDraft(null);
    setSubIterDraft(null);
    setBgTtlDraft(null);
    setSubTtlDraft(null);
    setFeedback(null);
  };

  const handleSaveLimits = (e: React.FormEvent) => {
    e.preventDefault();
    const mainMax = Number.parseInt(mainIterVal, 10);
    const subMax = Number.parseInt(subIterVal, 10);
    const bgTtl = Number.parseInt(bgTtlVal, 10);
    const subTtl = Number.parseInt(subTtlVal, 10);
    if (
      !Number.isFinite(mainMax) || mainMax < 1 || mainMax > 200 ||
      !Number.isFinite(subMax) || subMax < 1 || subMax > 100 ||
      !Number.isFinite(bgTtl) || bgTtl < 30 || bgTtl > 86400 ||
      !Number.isFinite(subTtl) || subTtl < 30 || subTtl > 86400
    ) {
      setFeedback({
        tone: 'err',
        text: 'Valid ranges: Main (1–200), Subagent (1–100), TTLs (30–86400s).',
      });
      return;
    }
    setFeedback(null);
    updateSettings.mutate(
      {
        body: {
          main_agent_max_iterations: mainMax,
          subagent_max_iterations: subMax,
          background_task_ttl_seconds: bgTtl,
          subagent_ttl_seconds: subTtl,
        },
        scope: `agent-limits:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setMainIterDraft(null);
          setSubIterDraft(null);
          setBgTtlDraft(null);
          setSubTtlDraft(null);
          setFeedback({ tone: 'ok', text: 'Saved agent loop limits and TTLs.' });
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback({ tone: 'err', text: userMessageOf(err) }),
      },
    );
  };

  const stats = statsQuery.data;
  const jobs = jobsQuery.data ?? [];

  const reasoningRows: ReadonlyArray<{
    target: 'main' | 'subagent';
    title: string;
    description: string;
    current: ReasoningEffortChoice;
  }> = [
    {
      target: 'main',
      title: 'Main Agent Reasoning',
      description: 'Reasoning effort used for primary conversational runs.',
      current: mainEffort,
    },
    {
      target: 'subagent',
      title: 'Subagent Default Reasoning',
      description: 'Default reasoning effort inherited by background subagents unless overridden at spawn time.',
      current: subEffort,
    },
  ];

  const queueStatTiles: ReadonlyArray<{
    filter: 'locked' | 'pending' | 'completed' | 'failed';
    label: string;
    count: number;
    dot: string;
  }> = [
    { filter: 'locked', label: 'Running', count: stats?.locked ?? 0, dot: 'var(--signal-amber)' },
    { filter: 'pending', label: 'Pending', count: stats?.pending ?? 0, dot: 'var(--text-muted)' },
    { filter: 'completed', label: 'Done', count: stats?.completed ?? 0, dot: 'var(--signal-emerald)' },
    { filter: 'failed', label: 'Failed', count: stats?.failed ?? 0, dot: 'var(--signal-vermilion)' },
  ];

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <SectionHeading title="Agents" />
        <Blurb>
          Configure independent reasoning depth for the primary agent and background subagents, tune
          loop ceilings and expiration TTLs, and monitor active background work.
        </Blurb>
      </div>

      <section className="hark-card rounded-[26px] p-5 sm:p-6 space-y-4">
        <div>
          <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Reasoning Depth
          </h4>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Higher reasoning improves complex planning and verification; lower reasoning reduces latency.
          </p>
        </div>

        <div className="space-y-3">
          {reasoningRows.map((row) => (
            <div
              key={row.target}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-[var(--panel-inset)] px-4 py-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium text-[var(--text)]">{row.title}</div>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">{row.description}</p>
              </div>
              <div
                role="radiogroup"
                aria-label={row.title}
                className="inline-flex shrink-0 items-center rounded-full bg-[var(--panel-inset-strong)] p-1 gap-0.5"
              >
                {REASONING_LEVEL_OPTIONS.map((opt) => {
                  const selected = row.current === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={opt.hint}
                      disabled={settings.isLoading || updateSettings.isPending}
                      onClick={() => handleReasoningSelect(row.target, opt.value)}
                      className={`h-7 rounded-full px-3 text-[12px] font-medium transition-colors ${
                        selected
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {reasoningFeedback ? (
          <FormFeedback tone={reasoningFeedback.tone === 'err' ? 'error' : 'success'}>
            {reasoningFeedback.text}
          </FormFeedback>
        ) : null}
      </section>

      <form onSubmit={handleSaveLimits} noValidate className="hark-card rounded-[26px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              Agent Loops &amp; TTLs
            </h4>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Applies to new primary runs, child subagents, and background worker jobs.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isDirty ? (
              <button
                type="button"
                onClick={handleResetDrafts}
                className="h-8 rounded-full px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                Reset
              </button>
            ) : null}
            <button
              type="submit"
              disabled={!isDirty || settings.isLoading || updateSettings.isPending}
              className="h-9 shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90 disabled:opacity-35"
            >
              {updateSettings.isPending ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <ConfigMetricTile
            label="Main Agent Loop"
            hint="1–200"
            unit="turns"
            min={1}
            max={200}
            value={mainIterVal}
            invalid={mainInvalid}
            describedBy={feedback ? limitsFeedbackId : undefined}
            onChange={setMainIterDraft}
          />
          <ConfigMetricTile
            label="Subagent Loop"
            hint="1–100"
            unit="turns"
            min={1}
            max={100}
            value={subIterVal}
            invalid={subInvalid}
            describedBy={feedback ? limitsFeedbackId : undefined}
            onChange={setSubIterDraft}
          />
          <ConfigMetricTile
            label="Background Task TTL"
            hint={formatDurationBadge(bgTtlVal)}
            unit="sec"
            min={30}
            max={86400}
            value={bgTtlVal}
            invalid={bgTtlInvalid}
            describedBy={feedback ? limitsFeedbackId : undefined}
            onChange={setBgTtlDraft}
          />
          <ConfigMetricTile
            label="Subagent TTL"
            hint={formatDurationBadge(subTtlVal)}
            unit="sec"
            min={30}
            max={86400}
            value={subTtlVal}
            invalid={subTtlInvalid}
            describedBy={feedback ? limitsFeedbackId : undefined}
            onChange={setSubTtlDraft}
          />
        </div>

        {feedback ? (
          <FormFeedback id={limitsFeedbackId} tone={feedback.tone === 'err' ? 'error' : 'success'}>
            {feedback.text}
          </FormFeedback>
        ) : null}
      </form>

      <section className="hark-card rounded-[26px] p-5 sm:p-6 space-y-4">
        <div>
          <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Proactive Recommender &amp; Escalation
          </h4>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Configure daily evidence-based task suggestions and how stalled approvals escalate.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-[18px] bg-[var(--panel-inset)] px-4 py-3.5">
          <div className="min-w-0">
            <div id="recommender-enabled-label" className="text-[13.5px] font-medium text-[var(--text)]">
              Daily Proactive Task Recommender
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Surfaces opt-in task suggestions from USER.md, MEMORY.md, and unresolved errata (never auto-creates tasks).
            </p>
          </div>
          <ToggleSwitch
            checked={settings.data?.recommender_enabled ?? true}
            ariaLabelledBy="recommender-enabled-label"
            disabled={updateSettings.isPending}
            onToggle={() =>
              updateSettings.mutate({
                body: { recommender_enabled: !(settings.data?.recommender_enabled ?? true) },
                scope: `rec-enabled:${Date.now()}`,
              })
            }
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-[var(--panel-inset)] px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-medium text-[var(--text)]">Recommender Effort</div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Uses Fast LLM by default; override model in environment with RECOMMENDER_LLM_MODEL.
            </p>
          </div>
          <div className="inline-flex shrink-0 items-center rounded-full bg-[var(--panel-inset-strong)] p-1 gap-0.5">
            {REASONING_LEVEL_OPTIONS.map((opt) => {
              const selected = (settings.data?.recommender_effort ?? 'low') === opt.value;
              return (
                <button
                  key={`rec-${opt.value}`}
                  type="button"
                  disabled={updateSettings.isPending}
                  onClick={() =>
                    updateSettings.mutate({
                      body: { recommender_effort: opt.value },
                      scope: `rec-effort:${opt.value}:${Date.now()}`,
                    })
                  }
                  className={`h-7 rounded-full px-3 text-[12px] font-medium transition-colors ${
                    selected
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-[var(--panel-inset)] px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-medium text-[var(--text)]">Blocker Escalation Delivery</div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Dry-run logs stalled approvals and ask_user prompts to audit_log; Live also dispatches ntfy push alerts.
            </p>
          </div>
          <div className="inline-flex shrink-0 items-center rounded-full bg-[var(--panel-inset-strong)] p-1 gap-0.5">
            {(['dry-run', 'live'] as const).map((mode) => {
              const selected = (settings.data?.blocker_escalation_mode ?? 'dry-run') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={updateSettings.isPending}
                  onClick={() =>
                    updateSettings.mutate({
                      body: { blocker_escalation_mode: mode },
                      scope: `escalation-mode:${mode}:${Date.now()}`,
                    })
                  }
                  className={`h-7 rounded-full px-3 text-[12px] font-medium capitalize transition-colors ${
                    selected
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="hark-card rounded-[26px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              Background Tasks Monitor
            </h4>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Live worker queue snapshots · auto-refreshes every 5s
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void statsQuery.refetch();
              void jobsQuery.refetch();
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--panel-inset-strong)] px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            <RefreshCw size={12} className={jobsQuery.isFetching ? 'animate-spin' : undefined} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {queueStatTiles.map((tile) => (
            <div
              key={tile.filter}
              className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-2.5"
            >
              <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: tile.dot }}
                />
                {tile.label}
              </span>
              <div className="mt-1 text-[18px] font-semibold tabular text-[var(--text)]">
                {statsQuery.isLoading ? '-' : tile.count}
              </div>
            </div>
          ))}
        </div>

        <SegmentedTabs
          value={jobFilter}
          onChange={setJobFilter}
          options={
            [
              ['all', 'All'],
              ['locked', 'Running'],
              ['pending', 'Pending'],
              ['failed', 'Failed'],
              ['completed', 'Done'],
            ] as const
          }
        />

        {jobs.length === 0 ? (
          <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-5 text-center text-[12.5px] text-[var(--text-muted)]">
            No background tasks match this filter.
          </div>
        ) : (
          <div className="max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
            {jobs.map((job) => {
              const label =
                (typeof job.payload?.label === 'string' && job.payload.label) ||
                (typeof job.payload?.command === 'string' && job.payload.command) ||
                (typeof job.payload?.role === 'string' && `${job.type} · ${job.payload.role}`) ||
                job.type;
              const isActive = job.status === 'pending' || job.status === 'locked';
              const statusLabel = job.status === 'locked' ? 'running' : job.status;
              return (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: jobDotColor(job.status) }}
                      />
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">{label}</span>
                      <span className="shrink-0 text-[11px] font-medium capitalize text-[var(--text-muted)]">
                        {statusLabel}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pl-3.5 text-[11.5px] text-[var(--text-muted)]">
                      <span className="font-mono">{job.id.slice(0, 8)}</span>
                      <span>·</span>
                      <span>{job.type}</span>
                      <span>·</span>
                      <span className="tabular">{job.attempts}/{job.max_attempts} attempts</span>
                      <span>·</span>
                      <span className="tabular">{formatRemainingTtl(job.expires_at, job.ttl_seconds)}</span>
                    </div>
                    {job.last_error ? (
                      <p className="mt-1 truncate pl-3.5 text-[11.5px] text-[var(--signal-vermilion)]">
                        {job.last_error}
                      </p>
                    ) : null}
                  </div>
                  {isActive ? (
                    <button
                      type="button"
                      disabled={cancelJob.isPending}
                      onClick={() => cancelJob.mutate({ jobId: job.id, scope: `cancel-job:${job.id}` })}
                      className="h-8 shrink-0 rounded-full bg-[var(--tag-urgent-bg)] px-3 text-[11.5px] font-semibold text-[var(--signal-vermilion)] transition-opacity hover:opacity-85 disabled:opacity-40"
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ Personalisation ----------- */

function MemoryEntriesEditor({
  title,
  subtitle,
  badge,
  entries,
  usage,
  placeholder,
  isSaving,
  onSaveEntries,
}: {
  title?: string;
  subtitle?: string;
  badge?: string;
  entries: string[];
  usage: { current: number; limit: number };
  placeholder: string;
  isSaving: boolean;
  onSaveEntries: (nextEntries: string[]) => void;
}) {
  const [newEntry, setNewEntry] = useState('');
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');

  const pct = Math.min(100, Math.round((usage.current / Math.max(1, usage.limit)) * 100));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEntry.trim();
    if (!cleaned) return;
    onSaveEntries([...entries, cleaned]);
    setNewEntry('');
  };

  const handleDelete = (idx: number) => {
    const next = entries.filter((_, i) => i !== idx);
    onSaveEntries(next);
  };

  const handleSaveEdit = (idx: number) => {
    const cleaned = editingText.trim();
    if (!cleaned) return;
    const next = entries.map((item, i) => (i === idx ? cleaned : item));
    onSaveEntries(next);
    setEditingIdx(null);
    setEditingText('');
  };

  return (
    <div className="space-y-4">
      {title || subtitle ? (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            {title || badge ? (
              <div className="flex flex-wrap items-center gap-2">
                {title ? <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</h3> : null}
                {badge ? (
                  <span className="rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                    {badge}
                  </span>
                ) : null}
              </div>
            ) : null}
            {subtitle ? <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">{subtitle}</p> : null}
          </div>
          <div className="text-right font-mono text-[11px] text-[var(--text-muted)]">
            {usage.current} / {usage.limit} chars ({pct}%)
          </div>
        </div>
      ) : null}

      {/* Character budget bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_8%,transparent)]">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: 'var(--text)',
            opacity: pct > 90 ? 0.95 : 0.65,
          }}
        />
      </div>

      {/* Entries list */}
      {entries.length > 0 ? (
        <ul className="space-y-2">
          {entries.map((entry, idx) => (
            <li
              key={`${idx}-${entry.slice(0, 24)}`}
              className="rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3 text-[13px]"
            >
              {editingIdx === idx ? (
                <div className="space-y-2.5">
                  <FormField label={`Edit ${title ?? 'memory'} entry`}>
                    {(fieldProps) => (
                      <textarea
                        {...fieldProps}
                        rows={3}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--surface-solid)] p-3 font-mono text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
                      />
                    )}
                  </FormField>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSaving || !editingText.trim()}
                      onClick={() => handleSaveEdit(idx)}
                      className="h-8 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-45"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingIdx(null);
                        setEditingText('');
                      }}
                      className="h-8 rounded-full border border-[var(--border)] px-3.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <p className="whitespace-pre-wrap leading-relaxed text-[var(--text)]">{entry}</p>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        setEditingIdx(idx);
                        setEditingText(entry);
                      }}
                      className="rounded-full px-3 py-1 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-solid)] hover:text-[var(--text)]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove entry ${idx + 1}`}
                      disabled={isSaving}
                      onClick={() => handleDelete(idx)}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--tag-urgent-bg)] hover:text-[var(--signal-vermilion)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3 text-[12.5px] text-[var(--text-muted)]">
          No entries recorded yet. Vigil adds entries automatically as it learns about you, or you can add one below.
        </p>
      )}

      {/* Add new entry form */}
      <form onSubmit={handleAdd} className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
        <FormField label={`Add ${title ?? 'memory'} entry`} hideLabel className="flex-1">
          {(fieldProps) => (
            <input
              {...fieldProps}
              type="text"
              value={newEntry}
              onChange={(e) => setNewEntry(e.target.value)}
              placeholder={placeholder}
              className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
            />
          )}
        </FormField>
        <button
          type="submit"
          disabled={isSaving || !newEntry.trim()}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          <Plus size={14} />
          Add Entry
        </button>
      </form>
    </div>
  );
}

export function PersonalizationSection() {
  const settings = useUserSettings();
  const personalization = usePersonalization();
  const updatePersonalization = useUpdatePersonalization();
  const setDisplayName = useSession((state) => state.setDisplayName);

  const [soulDraft, setSoulDraft] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!settings.data && settings.isLoading) {
    return (
      <div>
        <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Personalization</h2>
        <Blurb>Checking personalization and memory stores...</Blurb>
      </div>
    );
  }

  const pData = personalization.data;
  const activeSoul = soulDraft !== null ? soulDraft : (pData?.soul_md ?? '');
  const soulLimit = pData?.soul_usage.limit ?? 8000;
  const approvals = settings.data ? Object.entries(settings.data.approval_defaults) : [];

  const handleSaveSoul = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSoul.trim()) return;
    updatePersonalization.mutate(
      {
        body: { soul_md: activeSoul },
        scope: `personalization:soul:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setSoulDraft(null);
          setFeedback('Saved SOUL.md personality markdown. Active on the next turn.');
          setTimeout(() => setFeedback(null), 4000);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleResetSoul = () => {
    updatePersonalization.mutate(
      {
        body: { reset_soul: true },
        scope: `personalization:soul:reset:${Date.now()}`,
      },
      {
        onSuccess: (updated) => {
          setSoulDraft(updated.soul_md);
          setFeedback('Reset SOUL.md to the default Vigil persona.');
          setTimeout(() => setFeedback(null), 4000);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleSaveUserEntries = (nextEntries: string[]) => {
    updatePersonalization.mutate(
      {
        body: { user_entries: nextEntries },
        scope: `personalization:user:${Date.now()}`,
      },
      {
        onSuccess: (updated) => {
          if (updated.display_name) {
            setDisplayName(updated.display_name);
          }
          setFeedback('Updated USER.md profile & opinion store.');
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleSaveMemoryEntries = (nextEntries: string[]) => {
    updatePersonalization.mutate(
      {
        body: { memory_entries: nextEntries },
        scope: `personalization:memory:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setFeedback('Updated MEMORY.md agent notes.');
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Personalization &amp; Memory</h2>
        <Blurb>
          Hermes-style persistent identity and curated memory. <code>SOUL.md</code> defines Vigil&apos;s
          personality and voice in Slot #1 of the system prompt. <code>USER.md</code> holds your
          profile and Vigil&apos;s evolving opinion of how you work, and <code>MEMORY.md</code> stores
          long-term environment facts across sessions.
        </Blurb>
        {feedback ? (
          <p className="mb-4 max-w-2xl rounded-lg bg-[color-mix(in_srgb,var(--text)_6%,transparent)] px-3.5 py-2 text-xs text-[var(--text)]">
            {feedback}
          </p>
        ) : null}
      </div>

      {/* 1. SOUL.md — Configurable Personality Markdown */}
      <form
        onSubmit={handleSaveSoul}
        className="max-w-2xl rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2%,transparent)] p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[16px] font-semibold tracking-[-0.01em]">
                Agent Personality &amp; Identity
              </h3>
              <span className="rounded bg-[color-mix(in_srgb,var(--text)_8%,transparent)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                ~/.vigil/SOUL.md
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Injected into Slot #1 of the system prompt at the start of every run. You can edit it
              here or ask Vigil in chat to adjust its personality.
            </p>
          </div>
          <div className="font-mono text-[11px] text-[var(--text-muted)]">
            {activeSoul.length} / {soulLimit} chars
          </div>
        </div>

        <textarea
          aria-label="SOUL.md Personality Markdown"
          rows={10}
          value={activeSoul}
          onChange={(e) => setSoulDraft(e.target.value)}
          placeholder="# Vigil — Core Identity & Persona..."
          className="mt-3 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-3 font-mono text-xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--text)]"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={updatePersonalization.isPending || !activeSoul.trim()}
              className="rounded-lg bg-[var(--text)] px-4 py-2 text-xs font-medium text-[var(--surface)] transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {updatePersonalization.isPending ? 'Saving...' : 'Save SOUL.md'}
            </button>
            <button
              type="button"
              disabled={updatePersonalization.isPending}
              onClick={handleResetSoul}
              className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]"
            >
              Reset to Default
            </button>
          </div>
        </div>
      </form>

      {/* 2. USER.md — User Profile & Evolving Opinion */}
      <MemoryEntriesEditor
        title="User Profile & Agent's Opinion"
        subtitle="Facts about you (name, role, preferences) and Vigil's candid, evolving impression of how you think and work."
        badge="~/.vigil/memories/USER.md"
        entries={pData?.user_entries ?? []}
        usage={pData?.user_usage ?? { current: 0, limit: 1500 }}
        placeholder="e.g. Name: Nas, or Prefers direct architectural trade-offs over summaries..."
        isSaving={updatePersonalization.isPending}
        onSaveEntries={handleSaveUserEntries}
      />

      {/* 3. MEMORY.md — Curated Agent Notes */}
      <MemoryEntriesEditor
        title="Curated Agent Notes"
        subtitle="Durable environment facts, project conventions, tool quirks, and lessons learned across sessions."
        badge="~/.vigil/memories/MEMORY.md"
        entries={pData?.memory_entries ?? []}
        usage={pData?.memory_usage ?? { current: 0, limit: 2200 }}
        placeholder="e.g. Backend tests run with uv run pytest..."
        isSaving={updatePersonalization.isPending}
        onSaveEntries={handleSaveMemoryEntries}
      />

      {/* 4. Engine Tier & Approval Defaults */}
      {settings.data ? (
        <div className="max-w-2xl">
          <h3 className="mb-2 text-[15px] font-semibold tracking-[-0.01em]">
            Engine Tier &amp; Approval Defaults
          </h3>
          <FieldList>
            <Row label="Preferred model tier" value={settings.data.preferred_model_tier} />
            {approvals.map(([tool, choice]) => (
              <Row key={tool} label={`Ask first, ${tool}`} value={choice.replace(/_/g, ' ')} />
            ))}
          </FieldList>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------- Watching ---------- */

export function WatchingSection() {
  return (
    <div>
      <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Watching</h2>
      <Blurb>
        The things Vigil keeps guard over, one entry each. Managing them from here arrives with a
        later backend release.
      </Blurb>

      <div className="flex max-w-xl flex-col items-center rounded-lg border border-[var(--border)] px-6 py-14 text-center">
        <p className="text-[15px] font-medium">Nothing to watch yet.</p>
        <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-[var(--text-muted)]">
          Connectors will present the items they watch once the backend exposes item management.
        </p>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------- Voice ---------- */

export function VoiceSection() {
  return (
    <div>
      <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Voice</h2>
      <Blurb>
        The chat composer takes speech through its microphone button. It listens, shows the live
        waveform, and hands the transcript to the message field, where you can edit it before
        sending. There is nothing to configure here yet.
      </Blurb>
    </div>
  );
}

/* ----------------------------------------------------------------------- Memory ---------- */

export function MemorySection() {
  const personalization = usePersonalization();
  const updatePersonalization = useUpdatePersonalization();
  const chunks = useMemoryChunks(1, 0);
  const excludeChunk = useExcludeMemoryChunk();
  const deleteChunk = useDeleteMemoryChunk();

  const [modalDoc, setModalDoc] = useState<'soul' | 'user' | 'memory' | null>(null);
  const [soulDraft, setSoulDraft] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [expandedHitId, setExpandedHitId] = useState<string | null>(null);
  const searchResults = useSearchMemory(searchInput);
  const [feedback, setFeedback] = useState<string | null>(null);

  const pData = personalization.data;
  const activeSoul = soulDraft !== null ? soulDraft : (pData?.soul_md ?? '');
  const soulLimit = pData?.soul_usage.limit ?? 8000;
  const userEntries = pData?.user_entries ?? [];
  const memoryEntries = pData?.memory_entries ?? [];
  const userUsage = pData?.user_usage ?? { current: 0, limit: 1500 };
  const memoryUsage = pData?.memory_usage ?? { current: 0, limit: 2200 };

  const handleSaveSoul = () => {
    if (!activeSoul.trim()) return;
    updatePersonalization.mutate(
      {
        body: { soul_md: activeSoul },
        scope: `personalization:soul:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setSoulDraft(null);
          setModalDoc(null);
          setFeedback('Saved SOUL.md persona. Active on the next turn.');
          setTimeout(() => setFeedback(null), 4000);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleResetSoul = () => {
    updatePersonalization.mutate(
      {
        body: { reset_soul: true },
        scope: `personalization:soul:reset:${Date.now()}`,
      },
      {
        onSuccess: (updated) => {
          setSoulDraft(updated.soul_md);
          setFeedback('Reset SOUL.md to the default Vigil persona.');
          setTimeout(() => setFeedback(null), 4000);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleSaveUserEntries = (nextEntries: string[]) => {
    updatePersonalization.mutate(
      {
        body: { user_entries: nextEntries },
        scope: `memory:user:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setFeedback('Updated USER.md profile & opinion store.');
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const handleSaveMemoryEntries = (nextEntries: string[]) => {
    updatePersonalization.mutate(
      {
        body: { memory_entries: nextEntries },
        scope: `memory:notes:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setFeedback('Updated MEMORY.md agent notes.');
          setTimeout(() => setFeedback(null), 3500);
        },
        onError: (err) => setFeedback(userMessageOf(err)),
      },
    );
  };

  const docCards = [
    {
      id: 'soul' as const,
      name: 'SOUL.md',
      subtitle: 'Persona, tone, and principles',
      current: activeSoul.length,
      limit: soulLimit,
    },
    {
      id: 'user' as const,
      name: 'USER.md',
      subtitle: 'Profile facts and preferences',
      current: userUsage.current,
      limit: userUsage.limit,
    },
    {
      id: 'memory' as const,
      name: 'MEMORY.md',
      subtitle: 'Durable notes and conventions',
      current: memoryUsage.current,
      limit: memoryUsage.limit,
    },
  ];

  // Re-rank semantic matches: sort by final_score, keep top 50% (max 5) above 50% of top score.
  const rawSearchHits = searchResults.data?.results ?? [];
  const rerankedHits = (() => {
    if (rawSearchHits.length === 0) return [];
    const sorted = [...rawSearchHits].sort((a, b) => b.final_score - a.final_score);
    const topScore = sorted[0]!.final_score;
    const cap = Math.min(5, Math.max(1, Math.ceil(sorted.length * 0.5)));
    return sorted
      .filter((item) => topScore <= 0 || item.final_score >= topScore * 0.5)
      .slice(0, cap);
  })();

  const totalChunks = chunks.data?.total ?? 0;

  return (
    <div className="space-y-6">
      <SectionHeading title="Memory & Identity" />

      {feedback ? (
        <p className="rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-2.5 text-[12.5px] text-[var(--text)]">
          {feedback}
        </p>
      ) : null}

      {/* Top Grid: Curated Markdown (click opens modal) + Semantic Recall Summary */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
        <div className="hark-card rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between pb-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
              Curated Markdown
            </span>
            <span className="text-[11.5px] text-[var(--text-muted)]">Tap to edit</span>
          </div>

          <div className="space-y-2.5">
            {docCards.map((doc) => {
              const pct = Math.min(100, Math.round((doc.current / Math.max(1, doc.limit)) * 100));
              const nearCap = pct >= 70;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => setModalDoc(doc.id)}
                  className="w-full rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-left transition-all hover:bg-[var(--card-hover)] active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-[var(--text)]">{doc.name}</span>
                      <span className="block text-[11.5px] text-[var(--text-muted)]">{doc.subtitle}</span>
                    </div>
                    <ChevronRight size={15} className="shrink-0 text-[var(--text-muted)]" />
                  </div>
                  <div className="mt-2.5 flex items-center gap-3">
                    <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(4, pct)}%`,
                          background: nearCap ? 'var(--signal-vermilion)' : 'var(--text)',
                        }}
                      />
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-medium tabular ${
                        nearCap ? 'text-[var(--signal-vermilion)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {doc.current.toLocaleString()} / {doc.limit.toLocaleString()}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Semantic Recall Summary Card */}
        <div className="hark-card rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between pb-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
              Semantic Recall
            </span>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
          </div>

          <div className="grid grid-cols-2 gap-2.5 rounded-[16px] bg-[var(--panel-inset-strong)] p-4">
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Indexed Chunks</div>
              <div className="mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                {chunks.data ? totalChunks.toLocaleString() : '—'}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Time Decay</div>
              <div className="mt-1.5 text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text)]">
                30d half
              </div>
            </div>
          </div>
          <p className="mt-3.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
            Completed conversations are chunked and embedded locally with pgvector. Search below to inspect top matches.
          </p>
        </div>
      </div>

      {/* Streamlined Long-Term Semantic Memory: count + search-only top 50% re-rank */}
      <div className="hark-card space-y-4 rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              Long-Term Semantic Memory
            </h3>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              Search indexed memory by semantic similarity and time-decay.
            </p>
          </div>
          <span className="rounded-full bg-[var(--panel-inset-strong)] px-3 py-1 text-[12px] font-medium tabular text-[var(--text)]">
            {chunks.isLoading ? 'Loading...' : `${totalChunks.toLocaleString()} chunks`}
          </span>
        </div>

        <SearchPill
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search long-term semantic memory (min 2 chars)..."
          ariaLabel="Search long-term semantic memory"
        />

        {searchInput.trim().length >= 2 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
              <span>
                {searchResults.isLoading
                  ? 'Searching & re-ranking...'
                  : rerankedHits.length > 0
                    ? `Top ${rerankedHits.length} of ${rawSearchHits.length} matches (top 50% re-ranked)`
                    : 'No matching semantic chunks found.'}
              </span>
              {searchResults.data?.path ? (
                <span className="font-mono text-[11px]">{searchResults.data.path}</span>
              ) : null}
            </div>

            {rerankedHits.length > 0 ? (
              <ul className="space-y-2.5">
                {rerankedHits.map((item) => {
                  const expanded = expandedHitId === item.id;
                  return (
                    <li
                      key={item.id}
                      className="rounded-[18px] bg-[var(--panel-inset-strong)] p-4 text-[12.5px]"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-[var(--text-muted)]">
                          <span className="rounded-full bg-[var(--surface-solid)] px-2.5 py-0.5 font-semibold text-[var(--text)]">
                            {(item.final_score * 100).toFixed(0)}% match
                          </span>
                          <span>sim {item.similarity.toFixed(2)}</span>
                          <span>·</span>
                          <span>{item.age_days.toFixed(1)}d ago</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={excludeChunk.isPending}
                            onClick={() =>
                              excludeChunk.mutate({
                                chunkId: item.id,
                                excluded: true,
                                scope: `memory:exclude:${item.id}:${Date.now()}`,
                              })
                            }
                            className="rounded-full bg-[var(--surface-solid)] px-3 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                          >
                            Exclude
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete chunk ${item.id}`}
                            disabled={deleteChunk.isPending}
                            onClick={() =>
                              deleteChunk.mutate({
                                chunkId: item.id,
                                scope: `memory:delete:${item.id}:${Date.now()}`,
                              })
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--tag-urgent-bg)] hover:text-[var(--signal-vermilion)]"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                      {item.summary ? (
                        <p className="mb-1 font-medium text-[var(--text)]">{item.summary}</p>
                      ) : null}
                      <p
                        className={`whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)] ${
                          expanded ? '' : 'line-clamp-3'
                        }`}
                      >
                        {item.content}
                      </p>
                      {item.content.length > 180 ? (
                        <button
                          type="button"
                          onClick={() => setExpandedHitId(expanded ? null : item.id)}
                          className="mt-1.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          {expanded ? 'Show less' : 'Show full chunk'}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : (
          <p className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3 text-[12.5px] text-[var(--text-muted)]">
            {totalChunks > 0
              ? 'Type at least 2 characters above to search. Only the top 50% re-ranked matches (up to 5) are displayed.'
              : 'No semantic memory chunks indexed yet. Completed chat sessions are chunked automatically.'}
          </p>
        )}
      </div>

      {/* Full-Screen Document Editor Modal for SOUL.md, USER.md, MEMORY.md */}
      <DocumentModal
        open={Boolean(modalDoc)}
        onClose={() => setModalDoc(null)}
        ariaLabel={
          modalDoc === 'soul' ? 'Edit SOUL.md' : modalDoc === 'user' ? 'Edit USER.md' : 'Edit MEMORY.md'
        }
        title={
          <span className="block truncate text-[14px] font-semibold uppercase tracking-[0.04em] text-white">
            {modalDoc === 'soul' ? 'SOUL.md' : modalDoc === 'user' ? 'USER.md' : 'MEMORY.md'}
          </span>
        }
        maxWidthClass="max-w-3xl"
        action={
          modalDoc === 'soul' ? (
            <button
              type="button"
              disabled={updatePersonalization.isPending || !activeSoul.trim()}
              onClick={handleSaveSoul}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[13.5px] font-semibold text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-45"
            >
              <Check size={15} strokeWidth={2} />
              {updatePersonalization.isPending ? 'Saving...' : 'Save'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setModalDoc(null)}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[13.5px] font-semibold text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.02] active:scale-95"
            >
              <Check size={15} strokeWidth={2} />
              Done
            </button>
          )
        }
      >
        <div className="hark-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[26px] bg-[var(--surface-solid)] p-5 sm:p-8">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                  {modalDoc === 'soul' ? 'SOUL.md' : modalDoc === 'user' ? 'USER.md' : 'MEMORY.md'}
                </h3>
                <span className="rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  {modalDoc === 'soul'
                    ? '~/.vigil/SOUL.md'
                    : modalDoc === 'user'
                      ? '~/.vigil/memories/USER.md'
                      : '~/.vigil/memories/MEMORY.md'}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                {modalDoc === 'soul'
                  ? 'Agent persona, tone, and principles.'
                  : modalDoc === 'user'
                    ? 'Your profile and preferences.'
                    : 'Durable notes and environment facts.'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span className="font-mono text-[11.5px] font-medium tabular text-[var(--text-muted)]">
                {modalDoc === 'soul'
                  ? `${activeSoul.length.toLocaleString()} / ${soulLimit.toLocaleString()} chars`
                  : modalDoc === 'user'
                    ? `${userUsage.current.toLocaleString()} / ${userUsage.limit.toLocaleString()} chars`
                    : `${memoryUsage.current.toLocaleString()} / ${memoryUsage.limit.toLocaleString()} chars`}
              </span>
              {modalDoc === 'soul' ? (
                <button
                  type="button"
                  disabled={updatePersonalization.isPending}
                  onClick={handleResetSoul}
                  className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          {modalDoc === 'soul' ? (
            <textarea
              aria-label="SOUL.md Personality Markdown"
              autoFocus
              value={activeSoul}
              onChange={(e) => setSoulDraft(e.target.value)}
              placeholder="# Vigil Persona..."
              className="scroll-soft min-h-0 w-full flex-1 resize-none bg-transparent text-[14.5px] leading-[1.75] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
            />
          ) : modalDoc === 'user' ? (
            <div className="scroll-soft min-h-0 flex-1 overflow-y-auto">
              <MemoryEntriesEditor
                entries={userEntries}
                usage={userUsage}
                placeholder="e.g. Name: Nas, or Prefers direct architectural trade-offs..."
                isSaving={updatePersonalization.isPending}
                onSaveEntries={handleSaveUserEntries}
              />
            </div>
          ) : (
            <div className="scroll-soft min-h-0 flex-1 overflow-y-auto">
              <MemoryEntriesEditor
                entries={memoryEntries}
                usage={memoryUsage}
                placeholder="e.g. Backend tests run with uv run pytest..."
                isSaving={updatePersonalization.isPending}
                onSaveEntries={handleSaveMemoryEntries}
              />
            </div>
          )}
        </div>
      </DocumentModal>
    </div>
  );
}


export function SkillsSection() {
  const { data: skills, isLoading, error } = useSkills();
  const toggleSkill = useToggleSkill();
  const installSkill = useInstallSkill();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [showInstall, setShowInstall] = useState(false);
  const [repoUrl, setRepoUrl] = useState('');
  const [commitSha, setCommitSha] = useState('');
  const [installError, setInstallError] = useState<string | null>(null);
  const installErrorId = useId();

  const list = skills ?? [];
  const enabledCount = list.filter((s) => s.enabled).length;
  const filtered = list.filter((skill) => {
    if (filter === 'enabled' && !skill.enabled) return false;
    if (filter === 'disabled' && skill.enabled) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      skill.name.toLowerCase().includes(q) ||
      skill.description.toLowerCase().includes(q) ||
      skill.source.toLowerCase().includes(q)
    );
  });

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    setInstallError(null);
    if (!repoUrl.trim() || !commitSha.trim()) {
      setInstallError('Provide both a Git repository URL and a pinned commit SHA.');
      return;
    }
    try {
      await installSkill.mutateAsync({
        repo_url: repoUrl.trim(),
        commit: commitSha.trim(),
        scope: `skill:install:${Date.now()}`,
      });
      setRepoUrl('');
      setCommitSha('');
      setShowInstall(false);
    } catch (err) {
      setInstallError(userMessageOf(err));
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeading
        title="Skills"
        action={
          <button
            type="button"
            onClick={() => {
              setShowInstall((prev) => !prev);
              setInstallError(null);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.02] active:scale-95"
          >
            {showInstall ? <X size={14} /> : <Plus size={14} />}
            <span>{showInstall ? 'Cancel' : 'Install from Git'}</span>
          </button>
        }
      />
      <p className="-mt-3 text-[13px] text-[var(--text-muted)]">
        {list.length > 0
          ? `${enabledCount} of ${list.length} skills enabled. Disabled skills are hidden from the agent and blocked from loading.`
          : 'Configure which bundled and installed skills Vigil can load during runs.'}
      </p>

      {showInstall ? (
        <form
          onSubmit={handleInstall}
          className="hark-card space-y-3 rounded-[24px] p-5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField
              label="Repository URL"
              required
              invalid={Boolean(installError)}
              describedBy={installError ? installErrorId : undefined}
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="url"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/skill-repo.git"
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
                />
              )}
            </FormField>
            <FormField
              label="Pinned Commit SHA"
              required
              invalid={Boolean(installError)}
              describedBy={installError ? installErrorId : undefined}
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={commitSha}
                  onChange={(e) => setCommitSha(e.target.value)}
                  placeholder="40-character commit SHA"
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--border-strong)]"
                />
              )}
            </FormField>
          </div>
          {installError ? (
            <FormFeedback id={installErrorId} tone="error" className="text-xs font-medium">
              {installError}
            </FormFeedback>
          ) : null}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={installSkill.isPending}
              className="h-9 rounded-full bg-[var(--btn-primary-bg)] px-4 text-xs font-semibold text-[var(--btn-primary-ink)] disabled:opacity-50"
            >
              {installSkill.isPending ? 'Installing...' : 'Install skill'}
            </button>
          </div>
        </form>
      ) : null}

      <div className="space-y-3">
        <SearchPill
          value={query}
          onChange={setQuery}
          placeholder="Search skills..."
          ariaLabel="Search skills"
        />
        <SegmentedTabs
          value={filter}
          onChange={setFilter}
          options={
            [
              ['all', 'All'],
              ['enabled', 'Enabled'],
              ['disabled', 'Disabled'],
            ] as const
          }
        />
      </div>

      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading skills...</p>
      ) : error ? (
        <p className="text-sm text-[var(--signal-vermilion)]">{userMessageOf(error)}</p>
      ) : filtered.length === 0 ? (
        <div className="hark-card rounded-[24px] px-6 py-10 text-center">
          <p className="text-sm font-medium text-[var(--text)]">No matching skills found.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {filtered.map((skill) => {
            const isToggling =
              toggleSkill.isPending && toggleSkill.variables?.skill.id === skill.id;
            return (
              <li
                key={skill.id}
                className="hark-card flex items-start justify-between gap-4 rounded-[24px] p-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[var(--text)]">{skill.name}</span>
                    <span className="rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                      v{skill.version}
                    </span>
                    <span className="rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {skill.source === 'builtin' ? 'Built-in' : skill.source}
                    </span>
                  </div>
                  <p className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                    {skill.description}
                  </p>
                </div>
                <div className="mt-0.5 shrink-0">
                  <ToggleSwitch
                    checked={skill.enabled}
                    disabled={isToggling}
                    ariaLabel={`${skill.enabled ? 'Disable' : 'Enable'} ${skill.name}`}
                    onToggle={() =>
                      toggleSkill.mutate({
                        skill,
                        scope: `skill:toggle:${skill.id}:${Date.now()}`,
                      })
                    }
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
