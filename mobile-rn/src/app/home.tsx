/**
 * Home screen: greeting, mobile view switcher, panels / usage groups.
 * Copy and card markup from docs/mobile-rn-ui-inventory/home.md; live data
 * from the backend with the fixture path held behind per-section HELD flags
 * when a response shape mismatches (mismatches are reported, never reshaped
 * server-side).
 *
 * Panels/Usage groups read the mutable HOME_FIXTURES object directly, so
 * live values are written into it after validation; the fixture file keeps
 * the initial mock fallback untouched.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import { GreetingRow } from '@/components/home/GreetingRow';
import { PanelsGroup } from '@/components/home/PanelsGroup';
import { UsageGroup } from '@/components/home/UsageGroup';
import { ViewSwitcher } from '@/components/home/ViewSwitcher';
import {
  HOME_FIXTURES,
  applyLiveHome,
  dateKicker,
  firstNameOf,
  getLiveHomeTick,
  subscribeLiveHome,
  timeOfDayGreeting,
  type HomeView,
} from '@/components/home/fixtures';
import { SectionEntrance } from '@/components/home/motion';
import {
  getContextUsage,
  getLimits,
  getModelCatalog,
  getSettings,
  getToday,
  listCards,
  listMcpServers,
  listMemoryChunks,
  type Card,
  type TodayBucket,
} from '@/lib/api';
import { useSessionStore } from '@/store/session';

const HELD_PANELS = true; // widgets data_payload is free-form: no detail contract.

const URGENCY_RANK: Record<Card['urgency'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function isCard(value: unknown): value is Card {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.title === 'string' &&
    typeof v.status === 'string' &&
    typeof v.urgency === 'string' &&
    Array.isArray(v.actions)
  );
}

function pickTopCard(items: unknown): Card | null {
  if (!Array.isArray(items)) return null;
  const live = items.filter(isCard).filter((c) => !['done', 'dismissed', 'expired'].includes(c.status));
  if (live.length === 0) return null;
  if (live.length !== items.length) return null; // shape mismatch: hold fixtures.
  live.sort((a, b) => {
    const urgency = (URGENCY_RANK[a.urgency] ?? 9) - (URGENCY_RANK[b.urgency] ?? 9);
    if (urgency !== 0) return urgency;
    if (a.due_at && b.due_at) return a.due_at < b.due_at ? -1 : 1;
    if (a.due_at) return -1;
    if (b.due_at) return 1;
    return a.created_at < b.created_at ? 1 : -1;
  });
  return live[0];
}

function topVerb(card: Card): string {
  return (
    card.verb ||
    card.actions[0]?.verb ||
    (card.actions[0]?.action_type === 'reply' ? 'Send' : 'Review')
  );
}

function isBucket(value: unknown): value is TodayBucket {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

function formatTokenCount(t: number | null | undefined): string {
  if (t === null || t === undefined || Number.isNaN(t)) return '-';
  if (t >= 1000) return `${(t / 1000).toFixed(1)}k`;
  return t.toLocaleString();
}

function formatTtlCompact(s: number): string {
  if (s >= 3600 && s % 3600 === 0) return `${s / 3600}h`;
  if (s >= 60) return `${Math.round(s / 60)}m`;
  return `${s}s`;
}

export default function HomeScreen() {
  const [view, setView] = useState<HomeView>('panels');
  const authed = useSessionStore((s) => s.status === 'authed');
  const userDisplayName = useSessionStore((s) => s.userDisplayName);
  const deviceName = useSessionStore((s) => s.deviceName);

  const cardsQuery = useQuery({
    queryKey: ['cards'],
    queryFn: () => listCards(50, 0),
    enabled: authed,
  });
  const todayQuery = useQuery({
    queryKey: ['tasks', 'today'],
    queryFn: getToday,
    enabled: authed,
  });
  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: getSettings, enabled: authed });
  const limitsQuery = useQuery({ queryKey: ['settings', 'limits'], queryFn: getLimits, enabled: authed });
  const catalogQuery = useQuery({
    queryKey: ['settings', 'models'],
    queryFn: getModelCatalog,
    enabled: authed,
  });
  const mcpQuery = useQuery({
    queryKey: ['connectors', 'mcp'],
    queryFn: listMcpServers,
    enabled: authed,
  });
  const chunksQuery = useQuery({
    queryKey: ['memory', 'chunks'],
    queryFn: () => listMemoryChunks(1, 0),
    enabled: authed,
  });
  const contextQuery = useQuery({
    queryKey: ['runs', 'context'],
    queryFn: getContextUsage,
    enabled: authed,
  });

  const live = useMemo(() => {
    const mismatches: string[] = [];
    const out: {
      proactivity: { summary: string; verb: string } | null;
      userDisplayName: string | null;
      deviceName: string | null;
      statsHeld: boolean;
      stats: { label: 'For You' | 'For Vigil' | 'Blockers'; value: string; caption: string }[];
      indexedChunks: string | null;
      usage: typeof HOME_FIXTURES.usage | null;
      provider: typeof HOME_FIXTURES.provider | null;
      configs: typeof HOME_FIXTURES.configs | null;
    } = {
      proactivity: null,
      userDisplayName: null,
      deviceName: null,
      statsHeld: true,
      stats: HOME_FIXTURES.stats,
      indexedChunks: null,
      usage: null,
      provider: null,
      configs: null,
    };

    // Identity comes validated from GET /auth/me at boot.
    if (userDisplayName) out.userDisplayName = userDisplayName;
    if (deviceName) out.deviceName = deviceName;

    // Cards → proactivity pill.
    if (cardsQuery.data) {
      if (!Array.isArray(cardsQuery.data.items)) {
        mismatches.push('cards: items is not an array');
      } else {
        const top = pickTopCard(cardsQuery.data.items);
        if (top) out.proactivity = { summary: top.title, verb: topVerb(top) };
        else if (cardsQuery.data.items.length === 0) out.proactivity = null;
        else mismatches.push('cards: item shape mismatch (expected id/title/status/urgency/actions)');
      }
    }

    // Today → stat cards.
    if (todayQuery.data) {
      const t = todayQuery.data;
      if (isBucket(t.for_you) && isBucket(t.for_vigil) && isBucket(t.blockers)) {
        const running = t.for_vigil.items.filter(
          (i) => i.status === 'in_progress' || i.status === 'awaiting_approval',
        ).length;
        out.stats = [
          {
            label: 'For You',
            value: String(t.for_you.items.length),
            caption:
              t.for_you.meta?.calendar_status === 'ok' ? 'Calendar connected · Inspect' : 'Open personal items',
          },
          {
            label: 'For Vigil',
            value: String(t.for_vigil.items.length),
            caption:
              running > 0
                ? `${running} running · Inspect`
                : t.for_vigil.items.length > 0
                  ? 'Autonomous jobs · Inspect'
                  : 'No jobs queued',
          },
          {
            label: 'Blockers',
            value: String(t.blockers.items.length),
            caption: t.blockers.items.length > 0 ? 'Needs attention · Inspect' : 'All clear',
          },
        ];
        out.statsHeld = false;
      } else {
        mismatches.push('tasks/today: bucket shape mismatch (expected for_you/for_vigil/blockers.items)');
      }
    }

    // Memory chunks → Indexed Chunks tile.
    if (chunksQuery.data) {
      if (typeof chunksQuery.data.total === 'number') {
        out.indexedChunks = chunksQuery.data.total.toLocaleString();
      } else {
        mismatches.push('memory/chunks: total is not a number');
      }
    }

    // Settings + limits → usage card + configs.
    const s = settingsQuery.data;
    const l = limitsQuery.data;
    if (s && l) {
      if (typeof s.spending_cap_usd_monthly !== 'number' || typeof l.max_cost_usd_per_run !== 'number') {
        mismatches.push('settings/limits: cap fields are not numbers');
      } else {
        const monthlyCap = s.spending_cap_usd_monthly ?? 15;
        const dailyCap = l.max_cost_usd_per_run ?? 0.5;
        const maxSteps = s.main_agent_max_iterations ?? l.max_steps_per_run ?? 40;
        const subMaxSteps = s.subagent_max_iterations ?? 15;
        out.usage = {
          spent: `$${dailyCap.toFixed(2)}`,
          capSuffix: `/ $${monthlyCap.toFixed(2)} monthly cap`,
          progressPct: Math.min(100, Math.max(8, Math.round((dailyCap / Math.max(1, monthlyCap)) * 100 * 6))),
          monthlyCap: `$${monthlyCap.toFixed(2)} / mo`,
          runLimits: `Main ${maxSteps} · Sub ${subMaxSteps}`,
        };
        const providers = catalogQuery.data?.providers;
        const activeSlug = catalogQuery.data?.active_provider;
        const activeProv = Array.isArray(providers) ? providers.find((p) => p.slug === activeSlug) : undefined;
        const modelValue = s.preferred_model_id || s.preferred_model_tier || 'balanced';
        const mcp = mcpQuery.data;
        const mcpCount = Array.isArray(mcp) ? mcp.filter((srv) => srv.enabled).length : null;
        if (mcp !== undefined && !Array.isArray(mcp)) {
          mismatches.push('connectors/mcp-servers: expected an array');
        }
        const bgTtl = s.background_task_ttl_seconds ?? 1800;
        const subTtl = s.subagent_ttl_seconds ?? 900;
        const dockerMem = l.docker_memory_limit ?? '512m';
        out.configs = [
          {
            label: 'Reasoning Model',
            value: modelValue,
            dot: activeProv && (activeProv.has_key || activeProv.supports_public_access) ? 'emerald' : undefined,
            navigable: true,
          },
          { label: 'Loop Limits', value: `${maxSteps} main · ${subMaxSteps} sub`, navigable: true },
          {
            label: 'Task TTLs',
            value: `${formatTtlCompact(bgTtl)} bg · ${formatTtlCompact(subTtl)} sub`,
            navigable: true,
          },
          { label: 'Sandbox Memory', value: dockerMem, navigable: true },
          {
            label: 'Sandbox Internet',
            value: s.sandbox_internet_enabled ? 'Enabled' : 'Isolated',
            dot: s.sandbox_internet_enabled ? 'emerald' : 'muted',
            navigable: true,
          },
          { label: 'Browser Driver', value: s.default_browser_driver ?? 'auto', navigable: true },
          {
            label: 'MCP Connectors',
            value: mcpCount === null ? HOME_FIXTURES.configs[6].value : `${mcpCount} connected`,
            dot: mcpCount !== null && mcpCount > 0 ? 'emerald' : undefined,
            navigable: true,
          },
          { label: 'Embedding Model', value: 'bge-small-en-v1.5', navigable: false },
        ];
      }
    }

    // Runs context → provider card.
    const ctx = contextQuery.data;
    if (ctx) {
      if (typeof ctx.estimated_tokens !== 'number' || typeof ctx.model !== 'string') {
        mismatches.push('runs/context: estimated_tokens/model shape mismatch');
      } else {
        const limit = ctx.context_limit_tokens ?? 64000;
        const used = ctx.estimated_tokens;
        const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
        const history = (ctx.history_tokens ?? 0) + (ctx.rolling_summary_tokens ?? 0);
        out.provider = {
          model: ctx.model,
          used: formatTokenCount(used),
          limitSuffix: `/ ${formatTokenCount(limit)} tokens (${pct}%)`,
          progressPct: Math.max(4, pct),
          tiles: [
            { kicker: 'System & Memory', value: `${formatTokenCount(ctx.system_prompt_tokens)} tok`, caption: 'SOUL, USER & skills' },
            {
              kicker: 'Tool Schemas',
              value: formatTokenCount(ctx.tool_schemas_tokens) === '-' ? '- tok' : `${formatTokenCount(ctx.tool_schemas_tokens)} tok`,
              caption: `${ctx.tool_count ?? 0} tools declared`,
            },
            {
              kicker: 'Session History',
              value: formatTokenCount(history) === '-' ? '- tok' : `${formatTokenCount(history)} tok`,
              caption: `${ctx.uncompacted_turns ?? 0} turns${(ctx.rolling_summary_tokens ?? 0) > 0 ? ' + summary' : ''}`,
            },
          ],
          compactLeft: `Compacts at ${Math.min(100, Math.round(((ctx.compaction_threshold_tokens ?? limit * 0.7) / Math.max(1, limit)) * 100))}% (${formatTokenCount(ctx.compaction_threshold_tokens)} tok)`,
          lastCall:
            ctx.last_provider_prompt_tokens != null
              ? `Last provider call: ${ctx.last_provider_prompt_tokens.toLocaleString()} tok`
              : HOME_FIXTURES.provider.lastCall,
        };
      }
    }

    if (process.env.NODE_ENV !== 'production') {
      for (const m of mismatches) console.warn(`[home] HELD fixture: ${m}`);
    }
    return { ...out, mismatches };
  }, [
    cardsQuery.data,
    todayQuery.data,
    settingsQuery.data,
    limitsQuery.data,
    catalogQuery.data,
    mcpQuery.data,
    chunksQuery.data,
    contextQuery.data,
    userDisplayName,
    deviceName,
  ]);

  // Re-render when validated live values land in the fixtures.
  useSyncExternalStore(subscribeLiveHome, getLiveHomeTick);

  // Push validated live values into the fixture object the groups render.
  // HELD sections keep their fixture values.
  const cardsEmpty = cardsQuery.data?.items?.length === 0;
  useEffect(() => {
    applyLiveHome({
      ...(live.proactivity !== null || cardsEmpty
        ? { proactivity: live.proactivity, clearProactivity: cardsEmpty && live.proactivity === null }
        : null),
      ...(live.userDisplayName ? { userDisplayName: live.userDisplayName } : null),
      ...(live.deviceName ? { deviceName: live.deviceName } : null),
      ...(!live.statsHeld ? { stats: live.stats } : null),
      ...(live.indexedChunks !== null ? { indexedChunks: live.indexedChunks } : null),
      ...(live.usage ? { usage: live.usage } : null),
      ...(live.provider ? { provider: live.provider } : null),
      ...(live.configs ? { configs: live.configs } : null),
    });
    void HELD_PANELS;
    void live.mismatches;
  }, [live, cardsEmpty]);

  const now = new Date();
  const firstName = firstNameOf(HOME_FIXTURES.userDisplayName);
  const greeting = firstName
    ? `${timeOfDayGreeting(now.getHours())}, ${firstName}`
    : timeOfDayGreeting(now.getHours());

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <SectionEntrance delay={40}>
        <GreetingRow
          kicker={dateKicker(now, HOME_FIXTURES.deviceName)}
          greeting={greeting}
          proactivity={HOME_FIXTURES.proactivity}
        />
      </SectionEntrance>
      {/* Mobile view switcher on its own row (home.md §1.5), above the
          section header rows. */}
      <View style={styles.switcherRow}>
        <ViewSwitcher value={view} onChange={setView} />
      </View>
      {view === 'panels' ? (
        <SectionEntrance delay={40}>
          <PanelsGroup />
        </SectionEntrance>
      ) : (
        <SectionEntrance delay={80}>
          <UsageGroup />
        </SectionEntrance>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 112,
    paddingBottom: 48,
  },
  switcherRow: {
    // Own row for the mobile view switcher: keeps the trigger clear of the
    // greeting pill above and the section kicker row below.
    marginBottom: 16,
    zIndex: 10,
  },
});
