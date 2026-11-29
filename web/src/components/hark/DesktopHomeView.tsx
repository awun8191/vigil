import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { HarkProactivityPill } from './HarkProactivityPill';
import WidgetsRail from '@/components/home/WidgetsRail';
import { useCards } from '@/queries/cards';
import { useLimits, useMCPServers, useUserSettings } from '@/queries/settings';
import { compareCards, timeOfDayGreeting } from '@/lib/format';
import type { Card } from '@/types';

interface Props {
  onCard: (card: Card) => void;
  onCardVerb: (card: Card) => void;
  onCreatePanel: () => void;
}

export function DesktopHomeView({ onCard, onCardVerb, onCreatePanel }: Props) {
  const navigate = useNavigate();
  const cardsQuery = useCards();
  const limitsQuery = useLimits();
  const settingsQuery = useUserSettings();
  const mcpQuery = useMCPServers();

  const topCard = [...(cardsQuery.data?.items ?? [])]
    .filter((card) => !['done', 'dismissed', 'expired'].includes(card.status))
    .sort(compareCards)[0];

  const limits = limitsQuery.data;
  const userSettings = settingsQuery.data;
  const connectedMcpCount = (mcpQuery.data ?? []).filter((s) => s.enabled).length;

  const monthlyCap = userSettings?.spending_cap_usd_monthly ?? 15;
  const dailyCap = limits?.max_cost_usd_per_run ?? 0.5;
  const maxSteps = limits?.max_steps_per_run ?? 25;
  const timeoutSec = limits?.run_timeout_seconds ?? 300;
  const dockerMem = limits?.docker_memory_limit ?? '512m';

  const todayLabel = new Date()
    .toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .toUpperCase();

  const topVerb = topCard
    ? topCard.verb ||
      topCard.actions[0]?.verb ||
      (topCard.actions[0]?.action_type === 'reply' ? 'Send' : 'Review')
    : 'Review';

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-10 pt-24 sm:px-6 sm:pt-28">
      {/* Greeting Row: serif greeting left, one-word proactive pill right */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
            {todayLabel}
          </p>
          <h1
            className="mt-2 text-[38px] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--text)]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            {timeOfDayGreeting()}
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
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)]"
            >
              <Plus size={13} />
              <span>Create a new panel</span>
            </button>
          </div>

          <WidgetsRail />

          {/* Memory & Compaction: three sub-metrics and a footer action */}
          <div className="hark-card rounded-[24px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">
                Memory &amp; Compaction
              </h2>
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                30d half-life · Local ONNX
              </span>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Rolling Window
                </span>
                <div className="mt-2 text-[24px] font-normal leading-none text-[var(--text)]">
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
                <div className="mt-2 text-[24px] font-normal leading-none text-[var(--text)]">
                  384d
                </div>
                <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
                  int8 quantized
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Embedder
                </span>
                <div className="mt-2 truncate text-[14px] font-medium text-[var(--text)]">
                  bge-small-en-v1.5
                </div>
                <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
                  pgvector store
                </span>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end border-t border-[var(--border)] pt-3.5">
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

          {/* Usage & Model Spend: the daily figure leads, month to date follows */}
          <div className="hark-card rounded-[24px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">
                Usage &amp; Model Spend
              </h2>
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                Daily Cap
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span
                className="text-[38px] font-normal leading-none tracking-[-0.02em] text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                ${dailyCap.toFixed(2)}
              </span>
              <span className="text-[13px] font-medium text-[var(--text-muted)]">
                / ${dailyCap.toFixed(2)} today
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Month to date
                </span>
                <div className="mt-1.5 text-[14px] font-medium text-[var(--text)]">
                  ${(monthlyCap * 0.27).toFixed(2)} / ${monthlyCap.toFixed(2)}
                </div>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Run Limits
                </span>
                <div className="mt-1.5 text-[14px] font-medium text-[var(--text)]">
                  {maxSteps} steps · {timeoutSec}s
                </div>
              </div>
            </div>
          </div>

          {/* Active Configs: the canonical key-value list */}
          <div className="hark-card rounded-[24px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">Active Configs</h2>
              <button
                type="button"
                onClick={() => navigate('/agent/settings/skills')}
                className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                Skills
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
