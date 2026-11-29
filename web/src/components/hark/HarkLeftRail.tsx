import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, LayoutGrid, MessageSquarePlus, Plus, Sparkles, X } from 'lucide-react';

import { WidgetView } from '@/components/widgets/registry';
import { compareCards, relativeTime } from '@/lib/format';
import { useCards } from '@/queries/cards';
import { useConnectors, useLimits, useUserSettings } from '@/queries/settings';
import { useDeleteWidget, useWidgets, useWidgetsStream } from '@/queries/widgets';
import { useSession } from '@/store/useSession';
import type { Card } from '@/types';

interface Props {
  mode: 'widgets' | 'clock' | 'collapsed';
}

type PanelId = 'today' | 'usage' | 'agenda' | 'waiting';

const PANEL_KEY = 'vigil.rail.panels';
const DEFAULT_PANELS: PanelId[] = ['today', 'usage', 'agenda'];
const ALL_PANELS: PanelId[] = ['today', 'usage', 'agenda', 'waiting'];

const PANEL_META: Record<PanelId, { label: string }> = {
  today: { label: 'Today' },
  usage: { label: 'Usage' },
  agenda: { label: 'Calendar' },
  waiting: { label: 'Needs you' },
};

function readPanels(): PanelId[] {
  try {
    const raw = window.localStorage.getItem(PANEL_KEY);
    if (!raw) return DEFAULT_PANELS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PANELS;
    const valid = parsed.filter((value): value is PanelId =>
      ALL_PANELS.includes(value as PanelId),
    );
    return valid.length > 0 ? valid : DEFAULT_PANELS;
  } catch {
    return DEFAULT_PANELS;
  }
}

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function PanelHeader({
  title,
  trailing,
  dot = false,
}: {
  title: string;
  trailing?: ReactNode;
  dot?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text)]">
        {title}
      </span>
      <div className="flex shrink-0 items-center gap-2">
        {trailing}
        {dot ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" /> : null}
      </div>
    </div>
  );
}

/** A compact proactivity observation row sized for the rail. */
function ProactivityRow({ card, onClick }: { card: Card; onClick: () => void }) {
  const verb =
    card.verb?.trim() ||
    card.actions[0]?.verb?.trim() ||
    (card.actions[0]?.action_type === 'reply'
      ? 'Draft'
      : card.actions[0]?.action_type === 'dismiss'
        ? 'Clear'
        : 'Review');

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center justify-between gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] py-1.5 pl-3 pr-1.5 text-left transition-colors hover:border-[var(--border-strong)]"
    >
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text)]">
        {card.title}
      </span>
      <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-[var(--chrome-active-bg)] px-2.5 text-[11px] font-semibold text-[var(--chrome-active-ink)]">
        {verb}
      </span>
    </button>
  );
}

export function HarkLeftRail({ mode }: Props) {
  const navigate = useNavigate();
  const now = useMinuteClock();
  const device = useSession((state) => state.device);
  const connectors = useConnectors();
  const limits = useLimits();
  const settings = useUserSettings();
  const cardsQuery = useCards();
  const widgetsQuery = useWidgets();
  useWidgetsStream();
  const deleteWidget = useDeleteWidget();
  const customWidgets = widgetsQuery.data ?? [];

  const [panels, setPanels] = useState<PanelId[]>(readPanels);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_KEY, JSON.stringify(panels));
    } catch {
      // Panel choice is a convenience, not a requirement.
    }
  }, [panels]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const activeCards = useMemo(
    () =>
      (cardsQuery.data?.items ?? []).filter(
        (card) => !['done', 'dismissed', 'expired'].includes(card.status),
      ),
    [cardsQuery.data],
  );

  const waitingCards = useMemo(
    () =>
      [...activeCards]
        .filter((card) => card.status !== 'seen')
        .sort(compareCards)
        .slice(0, 3),
    [activeCards],
  );

  const agendaCards = useMemo(
    () =>
      [...activeCards]
        .filter((card) => card.type === 'calendar' && Boolean(card.due_at))
        .sort(
          (a, b) =>
            new Date(a.due_at as string).getTime() - new Date(b.due_at as string).getTime(),
        )
        .slice(0, 2),
    [activeCards],
  );

  const waitingCount = activeCards.filter(
    (card) => card.status === 'awaiting_approval' || card.status === 'new',
  ).length;

  const accountCount = connectors.data?.length ?? 0;

  if (mode === 'collapsed') return null;

  if (mode === 'clock') {
    return (
      <aside
        aria-label="Current time"
        className="fixed left-6 top-24 z-30 hidden select-none md:block"
      >
        <div className="text-[36px] font-light leading-[1.14] tracking-[-0.03em] text-[var(--text)]">
          <div>{now.toLocaleDateString(undefined, { weekday: 'short' })}</div>
          <div>{now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div>
          <div className="mt-1 font-normal tabular">
            {now.toLocaleTimeString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
            })}
          </div>
        </div>
      </aside>
    );
  }

  const togglePanel = (panel: PanelId) => {
    setPanels((current) =>
      current.includes(panel) ? current.filter((id) => id !== panel) : [...current, panel],
    );
  };

  const openCard = (card: Card) => {
    navigate('/agent/chat', {
      state: { seed: `Tell me about: ${card.title}`, cardId: card.id },
    });
  };

  const dailyCap = limits.data?.max_cost_usd_per_run ?? 0.5;
  const monthlyCap = settings.data?.spending_cap_usd_monthly ?? 15;
  const capPct = Math.min(100, Math.max(10, Math.round((dailyCap / Math.max(1, monthlyCap)) * 100 * 6)));

  return (
    <aside
      aria-label="Vigil panels"
      className="scroll-soft fixed left-4 top-[76px] z-30 flex max-h-[calc(100dvh-11rem)] w-[300px] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto pb-2 pr-1 md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]"
    >
      <div className="flex items-center justify-between px-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
          Your Panels
        </span>
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
      </div>

      {panels.includes('today') ? (
        <section
          onClick={() => navigate('/agent')}
          className="hark-card cursor-pointer rounded-[26px] p-4 transition-transform hover:scale-[1.005]"
        >
          <PanelHeader
            title={now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
            dot
          />
          <div className="mt-2.5 flex items-baseline justify-between rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3">
            <span className="text-[22px] font-semibold leading-none tracking-[-0.03em] tabular text-[var(--text)]">
              {now.toLocaleTimeString(undefined, {
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
              })}
            </span>
            <span className="text-[12px] font-medium text-[var(--text-muted)]">
              {waitingCount > 0 ? `${waitingCount} waiting` : `${accountCount} synced`}
            </span>
          </div>
        </section>
      ) : null}

      {panels.includes('usage') ? (
        <section
          onClick={() => navigate('/agent/settings/usage')}
          className="hark-card cursor-pointer rounded-[26px] p-4 transition-transform hover:scale-[1.005]"
        >
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="truncate font-semibold text-[var(--text)]">
              {device?.device_name || 'vigil-host'}
            </span>
            <span className="shrink-0 font-semibold tabular text-[var(--signal-vermilion)]">
              ${dailyCap.toFixed(2)} / ${monthlyCap.toFixed(2)}
            </span>
          </div>
          <div className="mt-2.5 h-[5px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${capPct}%`, background: 'var(--signal-vermilion)' }}
            />
          </div>
          {limits.data ? (
            <div className="mt-2.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>{limits.data.max_steps_per_run} steps / run</span>
              <span>{limits.data.docker_memory_limit}</span>
            </div>
          ) : null}
        </section>
      ) : null}

      {panels.includes('agenda') && agendaCards.length > 0 ? (
        <section className="hark-card rounded-[26px] p-4">
          <PanelHeader title="Calendar" dot />
          <ul className="mt-2.5 space-y-1.5">
            {agendaCards.map((card) => (
              <li key={card.id}>
                <button
                  type="button"
                  onClick={() => openCard(card)}
                  className="flex w-full items-center justify-between gap-2 rounded-[14px] bg-[var(--panel-inset-strong)] px-3 py-2 text-left transition-colors hover:bg-[var(--card-hover)]"
                >
                  <span className="truncate text-[12px] font-medium text-[var(--text)]">
                    {card.title}
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                    {relativeTime(card.due_at, now.getTime())}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {waitingCards.length > 0 && panels.includes('waiting') ? (
        <section className="hark-card rounded-[26px] p-4">
          <PanelHeader
            title="Needs you"
            trailing={
              <span className="text-[11px] font-semibold tabular text-[var(--text-muted)]">
                {waitingCards.length}
              </span>
            }
            dot
          />
          <div className="mt-2.5 space-y-1.5">
            {waitingCards.map((card) => (
              <ProactivityRow key={card.id} card={card} onClick={() => openCard(card)} />
            ))}
          </div>
        </section>
      ) : null}

      {customWidgets.map((panel) => (
        <section key={panel.id} className="hark-card rounded-[26px] p-4">
          <WidgetView
            widget={panel}
            hideIcon
            trailing={
              <>
                <button
                  type="button"
                  onClick={() =>
                    navigate('/agent/chat', {
                      state: { seed: `About my "${panel.title}" panel: ` },
                    })
                  }
                  aria-label={`Ask Vigil about ${panel.title}`}
                  title="Ask Vigil about this panel"
                  className="cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
                >
                  <MessageSquarePlus size={13} strokeWidth={1.7} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    deleteWidget.mutate({
                      widgetId: panel.id,
                      scope: `widget-delete:${panel.id}`,
                    })
                  }
                  disabled={deleteWidget.isPending}
                  aria-label={`Remove ${panel.title}`}
                  title="Remove panel"
                  className="cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-50"
                >
                  <X size={13} strokeWidth={1.7} />
                </button>
              </>
            }
            onAskVigil={(prompt) =>
              navigate('/agent/chat', {
                state: { seed: prompt || `About my "${panel.title}" panel: ` },
              })
            }
            onRefreshPanel={() => void widgetsQuery.refetch()}
          />
        </section>
      ))}

      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="chrome-pill flex h-11 w-full items-center justify-center gap-2 rounded-full px-4 text-[13px] font-medium text-[var(--text)] transition-transform duration-200 hover:scale-[1.01] active:scale-[0.99]"
        >
          <Plus size={14} strokeWidth={1.75} />
          New panel
        </button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Choose side panels"
            className="hark-card absolute bottom-full left-0 right-0 z-40 mb-2 overflow-hidden rounded-[22px] p-1.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                navigate('/agent/chat', {
                  state: { seed: 'I want to add a new panel to my dashboard. Ask me what I want to track.' },
                });
              }}
              className="flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
            >
              <Sparkles size={14} strokeWidth={1.6} className="text-[var(--text-muted)]" />
              Track something new
            </button>
            <div aria-hidden="true" className="mx-2 my-1 border-t border-[var(--border)]" />
            {ALL_PANELS.map((panel) => {
              const meta = PANEL_META[panel];
              const selected = panels.includes(panel);
              return (
                <button
                  key={panel}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={selected}
                  onClick={() => togglePanel(panel)}
                  className="flex w-full items-center justify-between gap-2 rounded-[14px] px-3 py-2 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
                >
                  <span>{meta.label}</span>
                  {selected ? (
                    <Check size={13} strokeWidth={2} className="text-[var(--text)]" />
                  ) : (
                    <span className="h-3 w-3" />
                  )}
                </button>
              );
            })}
            <div className="mt-1 flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5 text-[10.5px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <LayoutGrid size={11} strokeWidth={1.6} />
                Saved locally
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="font-medium text-[var(--text)]"
              >
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export default HarkLeftRail;
