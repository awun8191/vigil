import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { HarkProactivityPill } from './HarkProactivityPill';
import WidgetsRail from '@/components/home/WidgetsRail';
import { useCards } from '@/queries/cards';
import { useContextUsage } from '@/queries/runs';
import { useLimits, useMCPServers, useMemoryChunks, useUserSettings } from '@/queries/settings';
import { useSession } from '@/store/useSession';
import { compareCards, timeOfDayGreeting } from '@/lib/format';
import type { Card } from '@/types';

function formatTokenCount(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return '-';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
  return tokens.toLocaleString();
}

interface Props {
  onCard: (card: Card) => void;
  onCardVerb: (card: Card) => void;
  onCreatePanel: () => void;
}

export function DesktopHomeView({ onCard, onCardVerb, onCreatePanel }: Props) {
  const navigate = useNavigate();
  const device = useSession((state) => state.device);
  const cardsQuery = useCards();
  const limitsQuery = useLimits();
  const settingsQuery = useUserSettings();
  const mcpQuery = useMCPServers();
  const memoryChunksQuery = useMemoryChunks(1, 0);
  const contextQuery = useContextUsage();

  const topCard = [...(cardsQuery.data?.items ?? [])]
    .filter((card) => !['done', 'dismissed', 'expired'].includes(card.status))
    .sort(compareCards)[0];

  const limits = limitsQuery.data;
  const userSettings = settingsQuery.data;
  const connectedMcpCount = (mcpQuery.data ?? []).filter((s) => s.enabled).length;
  const indexedChunks = memoryChunksQuery.data?.total;

  const monthlyCap = userSettings?.spending_cap_usd_monthly ?? 15;
  const dailyCap = limits?.max_cost_usd_per_run ?? 0.5;
  const maxSteps = limits?.max_steps_per_run ?? 25;
  const timeoutSec = limits?.run_timeout_seconds ?? 300;
  const dockerMem = limits?.docker_memory_limit ?? '512m';

  const rawDisplayName = (device?.user_display_name ?? '').trim();
  const firstName =
    rawDisplayName && rawDisplayName !== 'Paired user' && rawDisplayName !== 'Simulation'
      ? rawDisplayName.split(/\s+/)[0]
      : '';

  const todayLabel = new Date()
    .toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .toUpperCase();

  const topVerb = topCard
    ? topCard.verb ||
      topCard.actions[0]?.verb ||
      (topCard.actions[0]?.action_type === 'reply' ? 'Send' : 'Review')
    : 'Review';

  const capRatioPct = Math.min(100, Math.max(8, Math.round((dailyCap / Math.max(1, monthlyCap)) * 100 * 6)));

  const ctx = contextQuery.data;
  const ctxLimit = ctx?.context_limit_tokens ?? 64_000;
  const ctxUsed = ctx ? ctx.estimated_tokens : null;
  const ctxPct =
    ctxUsed !== null ? Math.min(100, Math.round((ctxUsed / Math.max(1, ctxLimit)) * 100)) : 0;
  const ctxThresholdPct = ctx
    ? Math.min(100, Math.round((ctx.compaction_threshold_tokens / Math.max(1, ctxLimit)) * 100))
    : 70;
  const ctxBarColor =
    ctxUsed !== null && ctx && ctxUsed >= ctx.compaction_threshold_tokens
      ? 'var(--signal-vermilion)'
      : ctxPct >= 55
        ? 'var(--signal-amber, #d97706)'
        : 'var(--text)';

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-12 pt-24 sm:px-6 sm:pt-28">
      {/* Greeting Row: serif greeting left, one-word proactive pill right */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-7">
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
            {todayLabel}
            {device?.device_name ? ` · ${device.device_name.toUpperCase()}` : ''}
          </p>
          <h1
            className="mt-2 text-[38px] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--text)]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            {timeOfDayGreeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
        </div>

        {topCard ? (
          <HarkProactivityPill
            verb={topVerb}
            summary={topCard.title}
            onVerbClick={() => onCardVerb(topCard)}
            onPillClick={() => onCard(topCard)}
          />
        ) : null}
      </div>

      {/* Option B Asymmetric 2-Column Grid: Panels + Memory (Left) | Usage + Active Configs (Right) */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.92fr)] lg:items-start">
        {/* Left Column: Panels & Memory */}
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
              Panels
            </span>
            <button
              type="button"
              onClick={onCreatePanel}
              className="chrome-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text)] transition-transform hover:scale-[1.02] active:scale-95"
            >
              <Plus size={13} strokeWidth={1.75} />
              <span>Create a new panel</span>
            </button>
          </div>

          <WidgetsRail />

          {/* Memory & Compaction: 26px outer shell, 16px inner subcards, typographic */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Memory &amp; Compaction
              </h2>
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                30d half-life · Local ONNX
              </span>
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Rolling Window
                </span>
                <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                  8 turns
                </div>
                <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
                  Verbatim retention
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Vector Index
                </span>
                <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                  384d
                </div>
                <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
                  int8 quantized
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Indexed Chunks
                </span>
                <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                  {indexedChunks !== undefined ? indexedChunks.toLocaleString() : '—'}
                </div>
                <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
                  Synced to PostgreSQL
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3.5">
              <span className="text-[12px] text-[var(--text-muted)]">
                Embedder: bge-small-en-v1.5
              </span>
              <button
                type="button"
                onClick={() => navigate('/agent/settings/memory')}
                className="text-[12.5px] font-medium text-[var(--text)] transition-opacity hover:opacity-70"
              >
                Inspect Memory
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: Usage & Active Configs */}
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
              Usage &amp; Runtime
            </span>
            <button
              type="button"
              onClick={() => navigate('/agent/settings/usage')}
              className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
            >
              Settings
            </button>
          </div>

          {/* Usage & Model Spend: Signal Vermilion progress bar per Kite 00a/D01b */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Usage &amp; Model Spend
              </h2>
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                Run Budget
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span
                className="text-[38px] font-normal leading-none tracking-[-0.02em] tabular text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                ${dailyCap.toFixed(2)}
              </span>
              <span className="text-[13px] font-medium text-[var(--text-muted)]">
                / ${monthlyCap.toFixed(2)} monthly cap
              </span>
            </div>

            <div className="mt-4 h-[6px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${capRatioPct}%`, background: 'var(--signal-vermilion)' }}
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Monthly Cap
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  ${monthlyCap.toFixed(2)} / mo
                </div>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Run Limits
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {maxSteps} steps · {timeoutSec}s
                </div>
              </div>
            </div>
          </div>

          {/* Provider Context Window Tracker */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Provider Context
              </h2>
              <span className="truncate text-[12px] font-medium text-[var(--text-muted)]">
                {ctx?.model ?? 'Loading...'}
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span
                className="text-[38px] font-normal leading-none tracking-[-0.02em] tabular text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                {formatTokenCount(ctxUsed)}
              </span>
              <span className="text-[13px] font-medium tabular text-[var(--text-muted)]">
                / {formatTokenCount(ctxLimit)} tokens ({ctxUsed !== null ? `${ctxPct}%` : '-'})
              </span>
            </div>

            <div className="relative mt-4 h-[6px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${ctxUsed !== null ? Math.max(4, ctxPct) : 0}%`,
                  background: ctxBarColor,
                }}
              />
              <span
                title={`Compaction triggers at ${ctxThresholdPct}%`}
                aria-hidden="true"
                className="absolute inset-y-0 w-[2px] bg-[color-mix(in_srgb,var(--text)_45%,transparent)]"
                style={{ left: `${ctxThresholdPct}%` }}
              />
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  System &amp; Memory
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {formatTokenCount(ctx?.system_prompt_tokens)} tok
                </div>
                <span className="mt-1 block text-[11px] text-[var(--text-muted)]">
                  SOUL, USER &amp; skills
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Tool Schemas
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {formatTokenCount(ctx?.tool_schemas_tokens)} tok
                </div>
                <span className="mt-1 block text-[11px] text-[var(--text-muted)]">
                  {ctx ? `${ctx.tool_count} tools declared` : 'Active tools'}
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Session History
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {ctx
                    ? `${formatTokenCount(ctx.history_tokens + ctx.rolling_summary_tokens)} tok`
                    : '- tok'}
                </div>
                <span className="mt-1 block text-[11px] text-[var(--text-muted)]">
                  {ctx
                    ? `${ctx.uncompacted_turns} turns${ctx.rolling_summary_tokens > 0 ? ' + summary' : ''}`
                    : 'Active thread'}
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3.5 text-[12px] text-[var(--text-muted)]">
              <span>
                Compacts at {ctxThresholdPct}% ({formatTokenCount(ctx?.compaction_threshold_tokens)} tok)
              </span>
              <span className="tabular">
                {ctx?.last_provider_prompt_tokens != null
                  ? `Last provider call: ${ctx.last_provider_prompt_tokens.toLocaleString()} tok`
                  : ctx
                    ? `${ctx.estimated_tokens.toLocaleString()} tok est.`
                    : ''}
              </span>
            </div>
          </div>

          {/* Active Configs: the canonical key-value list */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Active Configs
              </h2>
              <button
                type="button"
                onClick={() => navigate('/agent/settings/skills')}
                className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                Runtime
              </button>
            </div>

            <div className="mt-3 divide-y divide-[var(--border)] text-[13px] font-medium">
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">Reasoning Model</span>
                <span className="truncate text-[var(--text)]">
                  {userSettings?.preferred_model_tier || 'balanced'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">Embedding Model</span>
                <span className="truncate text-[var(--text)]">bge-small-en-v1.5</span>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">Sandbox Memory</span>
                <span className="truncate text-[var(--text)]">{dockerMem}</span>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">Browser Driver</span>
                <span className="truncate text-[var(--text)]">
                  {userSettings?.default_browser_driver || 'auto'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 pt-3">
                <span className="text-[var(--text-muted)]">MCP Connectors</span>
                <span className="text-[var(--text)]">{connectedMcpCount} connected</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default DesktopHomeView;
