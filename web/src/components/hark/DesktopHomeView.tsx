import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HarkProactivityPill } from './HarkProactivityPill';
import { RecommendationRow } from './RecommendationRow';
import WidgetsRail from '@/components/home/WidgetsRail';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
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
import type { Card, ModelCatalogResponse } from '@/types';

function resolveFriendlyModelName(
  rawModelId: string | null | undefined,
  catalog: ModelCatalogResponse | undefined,
): string {
  const id = (rawModelId ?? '').trim();
  if (!id) return 'Default';
  for (const prov of catalog?.providers ?? []) {
    const hit = prov.models.find((m) => m.id === id);
    if (hit?.display_name) {
      return hit.display_name.replace(/\s*\(free\)\s*$/i, '').trim();
    }
  }
  const stripped = id.includes('/') ? id.slice(id.indexOf('/') + 1) : id;
  return stripped.replace(/:free$/i, '').trim() || 'Default';
}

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

  const ctx = contextQuery.data;
  const activeModelId =
    modelCatalog?.active_model_id ||
    userSettings?.preferred_model_id ||
    ctx?.model ||
    userSettings?.preferred_model_tier ||
    'balanced';
  const activeModelLabel = resolveFriendlyModelName(activeModelId, modelCatalog);
  const contextModelLabel = ctx?.model
    ? resolveFriendlyModelName(ctx.model, modelCatalog)
    : activeModelLabel;

  const topVerb = topCard
    ? topCard.verb ||
      topCard.actions[0]?.verb ||
      (topCard.actions[0]?.action_type === 'reply' ? 'Send' : 'Review')
    : 'Review';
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
        ? 'var(--signal-amber)'
        : 'var(--text)';

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-24 pt-20 sm:px-6 sm:pb-12 sm:pt-28">
      {/* Greeting Row: serif greeting left, one-word proactive pill right */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 sm:pb-7">
        <div className="min-w-0">
          <h1
            className="text-[32px] font-normal leading-[1.08] tracking-[-0.02em] text-[var(--text)] sm:text-[38px]"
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

      {/* Mobile-only segmented view switcher + quick panel creation */}
      <div className="mb-4 flex items-center justify-between gap-2 lg:hidden">
        <div
          role="tablist"
          aria-label="Home view"
          className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] p-1"
        >
          {(
            [
              ['panels', 'Panels'],
              ['usage', 'Usage'],
            ] as const
          ).map(([id, label]) => {
            const active = mobileView === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileView(id)}
                className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {mobileView === 'panels' ? (
          <button
            type="button"
            onClick={onCreatePanel}
            className="chrome-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-[var(--text)] active:scale-95"
          >
            <Plus size={13} strokeWidth={1.75} />
            <span>New panel</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate('/agent/settings/usage')}
            className="chrome-pill inline-flex h-9 items-center rounded-full px-3.5 text-[12px] font-medium text-[var(--text)] active:scale-95"
          >
            Settings
          </button>
        )}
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

            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() =>
                  setOpenTodayBucket((prev) => (prev === 'for_you' ? null : 'for_you'))
                }
                aria-expanded={openTodayBucket === 'for_you'}
                className={`rounded-[18px] px-3 py-3 text-left transition-colors sm:px-4 sm:py-4 ${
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
                className={`rounded-[18px] px-3 py-3 text-left transition-colors sm:px-4 sm:py-4 ${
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
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber)]" />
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
                className={`rounded-[18px] px-3 py-3 text-left transition-colors sm:px-4 sm:py-4 ${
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
                            ? 'var(--signal-emerald)'
                            : itemStatus === 'failed'
                              ? 'var(--signal-vermilion)'
                              : itemStatus === 'in_progress' || itemStatus === 'awaiting_approval'
                                ? 'var(--signal-amber)'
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
            todayQuery.data.recommended_move &&
            typeof todayQuery.data.recommended_move.id === 'string' ? (
              <div className="mt-3.5">
                <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  Recommended move
                </p>
                <RecommendationRow
                  title={String(todayQuery.data.recommended_move.title ?? 'Untitled suggestion')}
                  hint={`Suggested ${
                    todayQuery.data.recommended_move.assignee === 'vigil' ? 'for Vigil' : 'for you'
                  }`}
                  rationale={
                    typeof todayQuery.data.recommended_move.rationale === 'string'
                      ? todayQuery.data.recommended_move.rationale
                      : null
                  }
                  evidence={
                    typeof todayQuery.data.recommended_move.evidence_quote === 'string'
                      ? todayQuery.data.recommended_move.evidence_quote
                      : null
                  }
                  assignPending={acceptRec.isPending}
                  dismissPending={dismissRec.isPending}
                  onAssignYou={() =>
                    acceptRec.mutate({
                      recId: String(todayQuery.data?.recommended_move?.id),
                      scope: `rec:accept:user:${Date.now()}`,
                      body: { assignee: 'user' },
                    })
                  }
                  onAssignVigil={() =>
                    acceptRec.mutate({
                      recId: String(todayQuery.data?.recommended_move?.id),
                      scope: `rec:accept:vigil:${Date.now()}`,
                      body: { assignee: 'vigil', run_now: false },
                    })
                  }
                  onDismiss={() =>
                    dismissRec.mutate({
                      recId: String(todayQuery.data?.recommended_move?.id),
                      scope: `rec:dismiss:${Date.now()}`,
                    })
                  }
                />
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

            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-2.5">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-4 sm:py-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  Rolling Window
                </span>
                <div className="mt-2 text-[19px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)] sm:mt-2.5 sm:text-[24px]">
                  8 turns
                </div>
                <span className="mt-1.5 hidden text-[11.5px] text-[var(--text-muted)] sm:block">
                  Verbatim retention
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-4 sm:py-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  Vector Index
                </span>
                <div className="mt-2 text-[19px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)] sm:mt-2.5 sm:text-[24px]">
                  384d
                </div>
                <span className="mt-1.5 hidden text-[11.5px] text-[var(--text-muted)] sm:block">
                  int8 quantized
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-4 sm:py-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  Indexed
                </span>
                <div className="mt-2 text-[19px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)] sm:mt-2.5 sm:text-[24px]">
                  {indexedChunks !== undefined ? indexedChunks.toLocaleString() : '—'}
                </div>
                <span className="mt-1.5 hidden text-[11.5px] text-[var(--text-muted)] sm:block">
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
          <div className="hidden items-center justify-between px-1 lg:flex">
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

          {/* Run limits */}
          <div className="hark-card rounded-[26px] p-5 sm:p-6">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
              Run limits
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">Main agent</span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {maxSteps} steps
                </div>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">Sub-agents</span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {subMaxSteps} steps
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
                {contextModelLabel}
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

            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-2.5">
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  System
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {formatTokenCount(ctx?.system_prompt_tokens)} tok
                </div>
                <span className="mt-1 hidden text-[11px] text-[var(--text-muted)] sm:block">
                  SOUL, USER &amp; skills
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  Tools
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {formatTokenCount(ctx?.tool_schemas_tokens)} tok
                </div>
                <span className="mt-1 hidden text-[11px] text-[var(--text-muted)] sm:block">
                  {ctx ? `${ctx.tool_count} tools declared` : 'Active tools'}
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-3 py-3 sm:px-3.5">
                <span className="block truncate text-[11px] font-medium text-[var(--text-muted)] sm:text-[11.5px]">
                  History
                </span>
                <div className="mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]">
                  {ctx
                    ? `${formatTokenCount(ctx.history_tokens + ctx.rolling_summary_tokens)} tok`
                    : '- tok'}
                </div>
                <span className="mt-1 hidden text-[11px] text-[var(--text-muted)] sm:block">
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
              <button
                type="button"
                onClick={() => navigate('/agent/settings/usage')}
                className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-[12px] px-2 py-2.5 text-left transition-colors hover:bg-[var(--panel-inset)]"
              >
                <span className="text-[var(--text-muted)]">Reasoning Model</span>
                <span className="flex min-w-0 items-center gap-2 text-[var(--text)]">
                  {activeProvSpec ? (
                    <ProviderLogo slug={activeProvSpec.slug} size={14} className="text-[var(--text-muted)]" />
                  ) : null}
                  {activeModelDot ? (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: activeModelDot }}
                    />
                  ) : null}
                  <span className="truncate tabular">{activeModelLabel}</span>
                  <ChevronRight size={13} className="shrink-0 text-[var(--text-muted)]" />
                </span>
              </button>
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
