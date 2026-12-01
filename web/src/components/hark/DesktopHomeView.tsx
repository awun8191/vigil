import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HarkProactivityPill } from './HarkProactivityPill';
import WidgetsRail from '@/components/home/WidgetsRail';
import { useCards } from '@/queries/cards';
import { useContextUsage } from '@/queries/runs';
import { useLimits, useMCPServers, useMemoryChunks, useModelCatalog, useUserSettings } from '@/queries/settings';
import {
  useAcceptTaskRecommendation,
  useDismissTaskRecommendation,
  useToday,
} from '@/queries/tasks';
import { useSession } from '@/store/useSession';
import { compareCards, timeOfDayGreeting } from '@/lib/format';
import type { Card } from '@/types';

function formatTokenCount(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return '-';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
  return tokens.toLocaleString();
}

function formatTtlCompact(seconds: number): string {
  if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds >= 60) return `${Math.round(seconds / 60)}m`;
  return `${seconds}s`;
}

function ConfigRow({
  label,
  value,
  dotColor,
  onClick,
}: {
  label: string;
  value: string;
  dotColor?: string;
  onClick?: () => void;
}) {
  const rightContent = (
    <span className="flex min-w-0 items-center gap-2 text-[var(--text)]">
      {dotColor ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: dotColor }}
        />
      ) : null}
      <span className="truncate tabular">{value}</span>
      {onClick ? <ChevronRight size={13} className="shrink-0 text-[var(--text-muted)]" /> : null}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-[12px] px-2 py-2.5 text-left transition-colors hover:bg-[var(--panel-inset)]"
      >
        <span className="text-[var(--text-muted)]">{label}</span>
        {rightContent}
      </button>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-[var(--text-muted)]">{label}</span>
      {rightContent}
    </div>
  );
}

interface Props {
  onCard: (card: Card) => void;
  onCardVerb: (card: Card) => void;
  onCreatePanel: () => void;
  onOpenTasks?: () => void;
}

export function DesktopHomeView({ onCard, onCardVerb, onCreatePanel, onOpenTasks }: Props) {
  const navigate = useNavigate();
  const [mobileView, setMobileView] = useState<'panels' | 'usage'>('panels');
  const [menuOpen, setMenuOpen] = useState(false);
  const [openTodayBucket, setOpenTodayBucket] = useState<'for_you' | 'for_vigil' | 'blockers' | null>(
    null,
  );
  const device = useSession((state) => state.device);
  const cardsQuery = useCards();
  const todayQuery = useToday();
  const acceptRec = useAcceptTaskRecommendation();
  const dismissRec = useDismissTaskRecommendation();
  const limitsQuery = useLimits();
  const settingsQuery = useUserSettings();
  const modelCatalogQuery = useModelCatalog();
  const mcpQuery = useMCPServers();
  const memoryChunksQuery = useMemoryChunks(1, 0);
  const contextQuery = useContextUsage();

  const topCard = [...(cardsQuery.data?.items ?? [])]
    .filter((card) => !['done', 'dismissed', 'expired'].includes(card.status))
    .sort(compareCards)[0];

  const limits = limitsQuery.data;
  const userSettings = settingsQuery.data;
  const modelCatalog = modelCatalogQuery.data;
  const activeProvSpec = modelCatalog?.providers.find((p) => p.slug === modelCatalog.active_provider);
  const activeModelDot =
    activeProvSpec && (activeProvSpec.has_key || activeProvSpec.supports_public_access)
      ? 'var(--signal-emerald)'
      : activeProvSpec
        ? 'var(--signal-amber)'
        : undefined;
  const connectedMcpCount = (mcpQuery.data ?? []).filter((s) => s.enabled).length;
  const indexedChunks = memoryChunksQuery.data?.total;

  const monthlyCap = userSettings?.spending_cap_usd_monthly ?? 15;
  const dailyCap = limits?.max_cost_usd_per_run ?? 0.5;
  const maxSteps = userSettings?.main_agent_max_iterations ?? limits?.max_steps_per_run ?? 40;
  const subMaxSteps = userSettings?.subagent_max_iterations ?? 15;
  const bgTtlSec = userSettings?.background_task_ttl_seconds ?? 1800;
  const subTtlSec = userSettings?.subagent_ttl_seconds ?? 900;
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

      {/* Mobile-only view switcher: one section at a time instead of a long scroll */}
      <div className="relative mb-4 lg:hidden">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          className="chrome-pill inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold text-[var(--text)]"
        >
          {mobileView === 'panels' ? 'Panels' : 'Usage & Runtime'}
          <ChevronDown
            size={15}
            strokeWidth={1.75}
            className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`}
          />
        </button>
        {menuOpen ? (
          <ul
            role="listbox"
            aria-label="Home view"
            className="hark-card absolute left-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-[18px] bg-[var(--surface-solid)] p-1.5"
          >
            {(
              [
                ['panels', 'Panels'],
                ['usage', 'Usage & Runtime'],
              ] as const
            ).map(([id, label]) => (
              <li key={id} role="option" aria-selected={mobileView === id}>
                <button
                  type="button"
                  onClick={() => {
                    setMobileView(id);
                    setMenuOpen(false);
                  }}
                  className="flex h-10 w-full items-center justify-between rounded-[12px] px-3 text-[13.5px] font-medium text-[var(--text)] hover:bg-[var(--panel-inset-strong)]"
                >
                  {label}
                  {mobileView === id ? <Check size={14} /> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Option B Asymmetric 2-Column Grid: Panels + Memory (Left) | Usage + Active Configs (Right) */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.92fr)] lg:items-start">
        {/* Left Column: Panels & Memory */}
        <section className={`space-y-4 lg:block ${mobileView === 'panels' ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between px-1">
            <span className="hidden text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)] lg:inline">
              Panels
            </span>
            <button
              type="button"
              onClick={onCreatePanel}
              className="chrome-pill hidden h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text)] transition-transform hover:scale-[1.02] active:scale-95 lg:inline-flex"
            >
              <Plus size={13} strokeWidth={1.75} />
              <span>Create a new panel</span>
            </button>
          </div>

          <WidgetsRail />

          {/* Honest Today Panel (PULSE/today.ts contract) */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Today
              </h2>
              {onOpenTasks ? (
                <button
                  type="button"
                  onClick={onOpenTasks}
                  className="text-[12.5px] font-medium text-[var(--text)] transition-opacity hover:opacity-70"
                >
                  Open Tasks
                </button>
              ) : null}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() =>
                  setOpenTodayBucket((prev) => (prev === 'for_you' ? null : 'for_you'))
                }
                aria-expanded={openTodayBucket === 'for_you'}
                className={`rounded-[18px] px-4 py-4 text-left transition-colors ${
                  openTodayBucket === 'for_you'
                    ? 'bg-[var(--panel-inset)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--panel-inset-strong)] hover:bg-[var(--panel-inset)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                    For You
                  </span>
                  <ChevronDown
                    size={13}
                    className={`text-[var(--text-muted)] transition-transform ${
                      openTodayBucket === 'for_you' ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                  {todayQuery.data ? todayQuery.data.for_you.items.length : '—'}
                </div>
                <span className="mt-2 block text-[11.5px] text-[var(--text-muted)]">
                  {todayQuery.data?.for_you.meta?.calendar_status === 'ok'
                    ? 'Calendar connected · Inspect'
                    : 'Open personal items'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenTodayBucket((prev) => (prev === 'for_vigil' ? null : 'for_vigil'))
                }
                aria-expanded={openTodayBucket === 'for_vigil'}
                className={`rounded-[18px] px-4 py-4 text-left transition-colors ${
                  openTodayBucket === 'for_vigil'
                    ? 'bg-[var(--panel-inset)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--panel-inset-strong)] hover:bg-[var(--panel-inset)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                    For Vigil
                  </span>
                  <ChevronDown
                    size={13}
                    className={`text-[var(--text-muted)] transition-transform ${
                      openTodayBucket === 'for_vigil' ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]">
                  {todayQuery.data ? todayQuery.data.for_vigil.items.length : '—'}
                </div>
                {(() => {
                  const runningCount = (todayQuery.data?.for_vigil.items ?? []).filter(
                    (it) => it.status === 'in_progress' || it.status === 'awaiting_approval',
                  ).length;
                  return (
                    <span className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                      {runningCount > 0 ? (
                        <>
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber,#d97706)]" />
                          <span>{runningCount} running · Inspect</span>
                        </>
                      ) : (
                        <span>
                          {(todayQuery.data?.for_vigil.items.length ?? 0) > 0
                            ? 'Autonomous jobs · Inspect'
                            : 'No jobs queued'}
                        </span>
                      )}
                    </span>
                  );
                })()}
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenTodayBucket((prev) => (prev === 'blockers' ? null : 'blockers'))
                }
                aria-expanded={openTodayBucket === 'blockers'}
                className={`rounded-[18px] px-4 py-4 text-left transition-colors ${
                  openTodayBucket === 'blockers'
                    ? 'bg-[var(--panel-inset)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--panel-inset-strong)] hover:bg-[var(--panel-inset)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                    Blockers
                  </span>
                  <ChevronDown
                    size={13}
                    className={`text-[var(--text-muted)] transition-transform ${
                      openTodayBucket === 'blockers' ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <div
                  className={`mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular ${
                    (todayQuery.data?.blockers.items.length ?? 0) > 0
                      ? 'text-[var(--signal-vermilion)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {todayQuery.data ? todayQuery.data.blockers.items.length : '—'}
                </div>
                <span className="mt-2 block text-[11.5px] text-[var(--text-muted)]">
                  {(todayQuery.data?.blockers.items.length ?? 0) > 0
                    ? 'Needs attention · Inspect'
                    : 'All clear'}
                </span>
              </button>
            </div>

            {openTodayBucket && todayQuery.data ? (
              <div className="mt-3.5 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    {openTodayBucket === 'for_you'
                      ? `For You · ${todayQuery.data.for_you.items.length} Open`
                      : openTodayBucket === 'for_vigil'
                        ? `For Vigil · ${todayQuery.data.for_vigil.items.length} Jobs`
                        : `Blockers · ${todayQuery.data.blockers.items.length}`}
                  </span>
                  {onOpenTasks ? (
                    <button
                      type="button"
                      onClick={onOpenTasks}
                      className="text-[12px] font-medium text-[var(--text)] transition-opacity hover:opacity-75"
                    >
                      Open in Tasks →
                    </button>
                  ) : null}
                </div>
                {(todayQuery.data[openTodayBucket]?.items ?? []).length === 0 ? (
                  <p className="py-3 text-[12.5px] text-[var(--text-muted)]">
                    {openTodayBucket === 'for_you'
                      ? 'No open tasks in your personal queue right now.'
                      : openTodayBucket === 'for_vigil'
                        ? 'No autonomous background jobs scheduled yet.'
                        : 'No stalled approvals, failed tasks, or unhealthy pollers.'}
                  </p>
                ) : (
                  <div className="scroll-soft mt-1 max-h-60 overflow-y-auto pr-1">
                    <ul className="divide-y divide-[var(--border)]">
                      {todayQuery.data[openTodayBucket].items.map((item, idx) => {
                        const title = String(item.title ?? 'Untitled');
                        const itemStatus = typeof item.status === 'string' ? item.status : null;
                        const subtext =
                          (typeof item.notes === 'string' && item.notes.trim()) ||
                          (typeof item.instruction === 'string' && item.instruction.trim()) ||
                          (typeof item.last_error === 'string' && item.last_error.trim()) ||
                          (typeof item.recurrence_rule === 'string' && `Schedule: ${item.recurrence_rule}`) ||
                          '';
                        const dotBg =
                          itemStatus === 'completed'
                            ? 'var(--signal-emerald, #16a34a)'
                            : itemStatus === 'failed'
                              ? 'var(--signal-vermilion)'
                              : itemStatus === 'in_progress' || itemStatus === 'awaiting_approval'
                                ? 'var(--signal-amber, #d97706)'
                                : 'var(--text-muted)';
                        return (
                          <li key={String(item.id ?? idx)}>
                            <button
                              type="button"
                              onClick={() => onOpenTasks?.()}
                              className="w-full py-3 text-left transition-opacity hover:opacity-80"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    aria-hidden="true"
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                      itemStatus === 'in_progress' ? 'animate-pulse' : ''
                                    }`}
                                    style={{ background: dotBg }}
                                  />
                                  <span className="truncate text-[13px] font-medium text-[var(--text)]">
                                    {title}
                                  </span>
                                </div>
                                {itemStatus ? (
                                  <span className="shrink-0 text-[11px] capitalize text-[var(--text-muted)]">
                                    {itemStatus.replace(/_/g, ' ')}
                                  </span>
                                ) : null}
                              </div>
                              {subtext ? (
                                <p className="mt-1 pl-3.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                                  {subtext}
                                </p>
                              ) : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}

            {todayQuery.data?.recommended_move_status === 'ok' &&
            todayQuery.data.recommended_move ? (
              <div className="mt-3.5 space-y-3 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      <span>Recommended Move</span>
                      <span>·</span>
                      <span>
                        Suggested {todayQuery.data.recommended_move.assignee === 'vigil' ? 'For Vigil' : 'For You'}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[14px] font-medium leading-snug text-[var(--text)]">
                      {String(todayQuery.data.recommended_move.title ?? '')}
                    </div>
                  </div>
                </div>
                {todayQuery.data.recommended_move.rationale ? (
                  <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {String(todayQuery.data.recommended_move.rationale)}
                  </p>
                ) : null}
                {todayQuery.data.recommended_move.evidence_quote ? (
                  <p className="line-clamp-2 text-[11.5px] italic text-[var(--text-muted)]">
                    &ldquo;{String(todayQuery.data.recommended_move.evidence_quote)}&rdquo;
                  </p>
                ) : null}
                {typeof todayQuery.data.recommended_move.id === 'string' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={acceptRec.isPending}
                      onClick={() =>
                        acceptRec.mutate({
                          recId: String(todayQuery.data?.recommended_move?.id),
                          scope: `rec:accept:user:${Date.now()}`,
                          body: { assignee: 'user' },
                        })
                      }
                      className="chrome-pill h-7 rounded-full px-3.5 text-[11.5px] font-medium text-[var(--text)]"
                    >
                      Assign to You
                    </button>
                    <button
                      type="button"
                      disabled={acceptRec.isPending}
                      onClick={() =>
                        acceptRec.mutate({
                          recId: String(todayQuery.data?.recommended_move?.id),
                          scope: `rec:accept:vigil:${Date.now()}`,
                          body: { assignee: 'vigil', run_now: false },
                        })
                      }
                      className="rounded-full bg-[var(--chrome-active-bg)] px-3.5 py-1 text-[11.5px] font-medium text-[var(--chrome-active-ink)]"
                    >
                      Assign to Vigil
                    </button>
                    <button
                      type="button"
                      disabled={dismissRec.isPending}
                      onClick={() =>
                        dismissRec.mutate({
                          recId: String(todayQuery.data?.recommended_move?.id),
                          scope: `rec:dismiss:${Date.now()}`,
                        })
                      }
                      className="rounded-full px-2.5 py-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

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
        <section className={`space-y-4 lg:block ${mobileView === 'usage' ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between px-1">
            <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)] max-lg:invisible">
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
                  Main {maxSteps} · Sub {subMaxSteps}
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

          {/* Active Configs: unified, navigable runtime configuration summary */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                Active Configs
              </h2>
              <button
                type="button"
                onClick={() => navigate('/agent/settings/usage')}
                className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                Configure
              </button>
            </div>

            <div className="mt-3 divide-y divide-[var(--border)] text-[13px] font-medium">
              <ConfigRow
                label="Reasoning Model"
                value={
                  modelCatalog?.active_model_id ||
                  userSettings?.preferred_model_id ||
                  ctx?.model ||
                  userSettings?.preferred_model_tier ||
                  'balanced'
                }
                dotColor={activeModelDot}
                onClick={() => navigate('/agent/settings/usage')}
              />
              <ConfigRow
                label="Loop Limits"
                value={`${maxSteps} main · ${subMaxSteps} sub`}
                onClick={() => navigate('/agent/settings/agents')}
              />
              <ConfigRow
                label="Task TTLs"
                value={`${formatTtlCompact(bgTtlSec)} bg · ${formatTtlCompact(subTtlSec)} sub`}
                onClick={() => navigate('/agent/settings/agents')}
              />
              <ConfigRow
                label="Sandbox Memory"
                value={dockerMem}
                onClick={() => navigate('/agent/settings/security')}
              />
              <ConfigRow
                label="Sandbox Internet"
                value={userSettings?.sandbox_internet_enabled ? 'Enabled' : 'Isolated'}
                dotColor={
                  userSettings?.sandbox_internet_enabled
                    ? 'var(--signal-emerald)'
                    : 'var(--text-muted)'
                }
                onClick={() => navigate('/agent/settings/security')}
              />
              <ConfigRow
                label="Browser Driver"
                value={userSettings?.default_browser_driver || 'auto'}
                onClick={() => navigate('/agent/settings/connectors')}
              />
              <ConfigRow
                label="MCP Connectors"
                value={`${connectedMcpCount} connected`}
                dotColor={connectedMcpCount > 0 ? 'var(--signal-emerald)' : undefined}
                onClick={() => navigate('/agent/settings/connectors')}
              />
              <ConfigRow label="Embedding Model" value="bge-small-en-v1.5" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default DesktopHomeView;
