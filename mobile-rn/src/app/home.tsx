/**
 * Home screen: greeting, always-visible cost strip, then panels and usage
 * stacked on one scroll (no view switcher).
 * Copy and card markup from docs/mobile-rn-ui-inventory/home.md; live data
 * arrives through src/lib/api.ts and flows down as typed props. Fixtures in
 * ./fixtures.ts are read-only fallbacks used only when a query fails or a
 * response shape mismatches (mismatches are console-reported, never reshaped).
 */
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';

import { GreetingRow } from '@/components/home/GreetingRow';
import { PanelsGroup } from '@/components/home/PanelsGroup';
import { CostStrip } from '@/components/home/CostStrip';
import { UsageGroup, type ProviderSummary, type UsageSummary } from '@/components/home/UsageGroup';
import {
  HOME_FIXTURES,
  dateKicker,
  firstNameOf,
  timeOfDayGreeting,
  type ConfigRowFixture,
  type PanelFixture,
  type ProactivityFixture,
  type StatFixture,
} from '@/components/home/fixtures';
import { SectionEntrance } from '@/components/home/motion';
import { HomeCard } from '@/components/home/surfaces';
import {
  apiRequest,
  getContextUsage,
  getLimits,
  getMonthlySpend,
  getSettings,
  getToday,
  isAuthError,
  listCards,
  listMcpServers,
  listMemoryChunks,
  type Card,
  type TodayBucket,
} from '@/lib/api';
import { useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';

/** GET /widgets row: title lives on the row; data_payload is free-form. */
interface WidgetRow {
  id: string;
  title: string;
  widget_type: string;
  data_payload: unknown;
  version?: number;
  updated_at?: string;
}

/** GET /settings/models with the full provider fields from the contract. */
interface ModelCatalogRichProvider {
  slug: string;
  display_name?: string;
  has_key?: boolean;
  supports_public_access?: boolean;
  default_model_id?: string | null;
}

interface ModelCatalogRich {
  active_provider: string;
  active_model_id?: string | null;
  providers: ModelCatalogRichProvider[];
}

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

function isWidgetRow(value: unknown): value is WidgetRow {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.title === 'string' &&
    typeof v.widget_type === 'string' &&
    typeof v.data_payload === 'object' &&
    v.data_payload !== null
  );
}

const PANEL_TITLE_KEYS = ['title', 'name', 'label', 'heading', 'headline', 'subject'];
const PANEL_DETAIL_KEYS = [
  'detail',
  'summary',
  'description',
  'value',
  'text',
  'content',
  'subtitle',
  'caption',
  'message',
  'preview',
];

function firstDisplayString(payload: unknown, keys: string[]): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  for (const key of keys) {
    const v = record[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

/**
 * Summarize an a2ui_surface payload (the only DB-allowed widget_type; see
 * web/src/components/widgets/registry.tsx): prefer a display string from the
 * root component's props, else the first display string in any component or
 * the data_model, else a component count.
 */
function summarizeA2UI(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  const components = record.components;
  if (!Array.isArray(components) || components.length === 0) return null;
  const nodes = components.filter(
    (c): c is Record<string, unknown> => typeof c === 'object' && c !== null,
  );
  if (nodes.length === 0) return null;
  const rootId = typeof record.root === 'string' ? record.root : null;
  const ordered = rootId
    ? [...nodes].sort((a, b) => (a.id === rootId ? -1 : b.id === rootId ? 1 : 0))
    : nodes;
  for (const node of ordered) {
    if (typeof node.props !== 'object' || node.props === null || Array.isArray(node.props)) {
      continue;
    }
    const hit = firstDisplayString(node.props, [
      'text',
      'value',
      'label',
      'title',
      'content',
      'message',
      'heading',
      'description',
    ]);
    if (hit) return hit;
  }
  if (typeof record.data_model === 'object' && record.data_model !== null) {
    const hit = firstDisplayString(record.data_model, [...PANEL_TITLE_KEYS, ...PANEL_DETAIL_KEYS]);
    if (hit) return hit;
  }
  return `${nodes.length} item${nodes.length === 1 ? '' : 's'}`;
}

/**
 * Defensive tile detail for a free-form data_payload: try the most plausible
 * plain-object keys, then legacy worker list shapes (data_table rows,
 * status_feed entries, task_list items), then the A2UI surface summary.
 */
function widgetDetail(widgetType: string, payload: unknown): string {
  const direct = firstDisplayString(payload, [...PANEL_TITLE_KEYS, ...PANEL_DETAIL_KEYS]);
  if (direct) return direct;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    for (const [key, unit] of [
      ['rows', 'rows'],
      ['entries', 'entries'],
      ['items', 'items'],
    ] as const) {
      const list = record[key];
      if (Array.isArray(list)) return `${list.length} ${unit}`;
    }
  }
  return summarizeA2UI(payload) ?? widgetType.replace(/_/g, ' ');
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

function errorMessage(error: unknown): string | null {
  if (error === null || error === undefined) return null;
  if (isAuthError(error)) return null; // 401 flows through the session store.
  return error instanceof Error ? error.message : 'Request failed';
}

function HomeErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.errorWrap}>
      <HomeCard>
        <Text style={[styles.errorText, { color: colors['text-muted'] }]}>
          Couldn&apos;t reach Vigil. {message}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading Home"
          onPress={onRetry}
          style={[styles.errorRetry, { backgroundColor: colors['chrome-active-bg'] }]}
        >
          <Text style={[styles.errorRetryText, { color: colors['chrome-active-ink'] }]}>Retry</Text>
        </Pressable>
      </HomeCard>
    </View>
  );
}

export default function HomeScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const authed = useSessionStore((s) => s.status === 'authed');
  const userDisplayName = useSessionStore((s) => s.userDisplayName);
  const email = useSessionStore((s) => s.email);

  const cardsQuery = useQuery({
    queryKey: ['cards'],
    queryFn: () => listCards(50, 0),
    enabled: authed,
  });
  const widgetsQuery = useQuery({
    queryKey: ['widgets'],
    queryFn: () => apiRequest<WidgetRow[]>('/widgets'),
    enabled: authed,
  });
  const todayQuery = useQuery({
    queryKey: ['tasks', 'today'],
    queryFn: getToday,
    enabled: authed,
  });
  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: getSettings, enabled: authed });
  const limitsQuery = useQuery({
    queryKey: ['settings', 'limits'],
    queryFn: getLimits,
    enabled: authed,
  });
  const catalogQuery = useQuery({
    queryKey: ['settings', 'models'],
    queryFn: () => apiRequest<ModelCatalogRich>('/settings/models'),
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
  const spendQuery = useQuery({
    queryKey: ['settings', 'spend'],
    queryFn: getMonthlySpend,
    enabled: authed,
  });

  const live = useMemo(() => {
    const mismatches: string[] = [];
    const out: {
      proactivity: ProactivityFixture | null;
      panels: PanelFixture[];
      panelsHeld: boolean;
      stats: StatFixture[];
      indexedChunks: string | null;
      usage: UsageSummary | null;
      provider: ProviderSummary | null;
      configs: ConfigRowFixture[] | null;
    } = {
      proactivity: null,
      panels: [],
      panelsHeld: false,
      stats: HOME_FIXTURES.stats,
      indexedChunks: null,
      usage: null,
      provider: null,
      configs: null,
    };

    // Cards → proactivity pill (null only when the server reports zero items).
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

    // Widgets → panels tiles via the defensive data_payload parser.
    if (widgetsQuery.data !== undefined) {
      if (!Array.isArray(widgetsQuery.data)) {
        mismatches.push('widgets: expected an array');
      } else if (!widgetsQuery.data.every(isWidgetRow)) {
        mismatches.push('widgets: item shape mismatch (expected id/title/widget_type/data_payload)');
      } else {
        out.panels = widgetsQuery.data.map((w) => ({
          id: w.id,
          title: w.title,
          detail: widgetDetail(w.widget_type, w.data_payload),
        }));
        out.panelsHeld = false;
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

    // Settings + limits + spend → usage card + configs.
    const s = settingsQuery.data;
    const l = limitsQuery.data;
    const spend = spendQuery.data;
    const spendValid =
      spend !== undefined &&
      typeof spend.spent_usd_monthly === 'number' &&
      Number.isFinite(spend.spent_usd_monthly) &&
      typeof spend.monthly_cap_usd === 'number' &&
      Number.isFinite(spend.monthly_cap_usd) &&
      spend.monthly_cap_usd > 0;
    if (spend !== undefined && !spendValid) {
      mismatches.push('settings/spend: shape mismatch (expected spent_usd_monthly/monthly_cap_usd numbers)');
    }
    if (s && l) {
      if (typeof s.spending_cap_usd_monthly !== 'number' || typeof l.max_cost_usd_per_run !== 'number') {
        mismatches.push('settings/limits: cap fields are not numbers');
      } else {
        const monthlyCap = spendValid && spend ? spend.monthly_cap_usd : (s.spending_cap_usd_monthly ?? 15);
        const dailyCap = l.max_cost_usd_per_run ?? 0.5;
        const maxSteps = s.main_agent_max_iterations ?? l.max_steps_per_run ?? 40;
        const subMaxSteps = s.subagent_max_iterations ?? 15;
        if (spendValid && spend) {
          const spent = Math.max(0, spend.spent_usd_monthly);
          out.usage = {
            spent: `$${spent.toFixed(2)}`,
            capSuffix: `spent this month of $${monthlyCap.toFixed(2)} cap`,
            progressPct:
              spent <= 0
                ? 0
                : Math.min(100, Math.max(4, Math.round((spent / monthlyCap) * 100))),
            monthlyCap: `$${monthlyCap.toFixed(2)} / mo`,
            runLimits: `Main ${maxSteps} · Sub ${subMaxSteps}`,
          };
        } else {
          out.usage = {
            // Fallback until the spend endpoint resolves: the value is the
            // per-run cap, not money gone. Bar pinned at the floor, no ratio.
            spent: `$${dailyCap.toFixed(2)}`,
            capSuffix: `per-run cap · $${monthlyCap.toFixed(2)} monthly cap`,
            progressPct: 8,
            monthlyCap: `$${monthlyCap.toFixed(2)} / mo`,
            runLimits: `Main ${maxSteps} · Sub ${subMaxSteps}`,
          };
        }
        const providers = catalogQuery.data?.providers;
        const activeSlug = catalogQuery.data?.active_provider;
        const activeProv = Array.isArray(providers) ? providers.find((p) => p.slug === activeSlug) : undefined;
        const hasKey = activeProv ? Boolean(activeProv.has_key || activeProv.supports_public_access) : null;
        const modelValue =
          catalogQuery.data?.active_model_id ||
          s.preferred_model_id ||
          contextQuery.data?.model ||
          s.preferred_model_tier ||
          'balanced';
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
            // Web home.md §2.7: emerald when the provider has a key (or public
            // access), amber when the provider resolves but has no key.
            dot: hasKey === null ? undefined : hasKey ? 'emerald' : 'amber',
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
    widgetsQuery.data,
    todayQuery.data,
    settingsQuery.data,
    limitsQuery.data,
    catalogQuery.data,
    mcpQuery.data,
    chunksQuery.data,
    contextQuery.data,
    spendQuery.data,
  ]);

  const panelsError = errorMessage(widgetsQuery.error);
  const panelsStatus = panelsError ? 'error' : widgetsQuery.data === undefined ? 'loading' : 'ready';

  // First non-401 failure outside the panels section (panels has its own
  // inline error state per home.md §2.1). 401s expire via the session store.
  const topError =
    errorMessage(cardsQuery.error) ??
    errorMessage(todayQuery.error) ??
    errorMessage(settingsQuery.error) ??
    errorMessage(limitsQuery.error) ??
    errorMessage(catalogQuery.error) ??
    errorMessage(mcpQuery.error) ??
    errorMessage(chunksQuery.error) ??
    errorMessage(contextQuery.error) ??
    errorMessage(spendQuery.error);

  const retryAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        cardsQuery.refetch(),
        widgetsQuery.refetch(),
        todayQuery.refetch(),
        settingsQuery.refetch(),
        limitsQuery.refetch(),
        catalogQuery.refetch(),
        mcpQuery.refetch(),
        chunksQuery.refetch(),
        contextQuery.refetch(),
        spendQuery.refetch(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const now = new Date();
  const firstName = firstNameOf(userDisplayName ?? email);
  const greeting = firstName
    ? `${timeOfDayGreeting(now.getHours())}, ${firstName}`
    : timeOfDayGreeting(now.getHours());

  const memoryTiles =
    live.indexedChunks === null
      ? HOME_FIXTURES.memory.tiles.map((tile) =>
          tile.kicker === 'Indexed Chunks' ? { ...tile, value: '—' } : tile,
        )
      : HOME_FIXTURES.memory.tiles.map((tile) =>
          tile.kicker === 'Indexed Chunks' ? { ...tile, value: live.indexedChunks as string } : tile,
        );

  const spendData = spendQuery.data;
  const spendOk =
    spendData !== undefined &&
    typeof spendData.spent_usd_monthly === 'number' &&
    Number.isFinite(spendData.spent_usd_monthly) &&
    typeof spendData.monthly_cap_usd === 'number' &&
    Number.isFinite(spendData.monthly_cap_usd) &&
    spendData.monthly_cap_usd > 0;
  const spendKicker = spendOk ? 'Spent this month' : 'Monthly cap';
  const spendValue = spendOk
    ? `$${Math.max(0, (spendData as { spent_usd_monthly: number }).spent_usd_monthly).toFixed(2)} of $${(spendData as { monthly_cap_usd: number }).monthly_cap_usd.toFixed(2)}`
    : (live.usage ?? HOME_FIXTURES.usage).monthlyCap;
  const spendRatio =
    spendOk && spendData
      ? Math.max(0, (spendData as { spent_usd_monthly: number }).spent_usd_monthly) /
        (spendData as { monthly_cap_usd: number }).monthly_cap_usd
      : null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 82, paddingBottom: Math.max(48, insets.bottom + 32) },
      ]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void retryAll()}
          tintColor={colors.text}
          progressViewOffset={insets.top + 64}
        />
      }
    >
      <SectionEntrance delay={40}>
        <GreetingRow
          kicker={dateKicker(now)}
          greeting={greeting}
          proactivity={live.proactivity}
          onPressProactivity={() => router.replace('/chat')}
        />
      </SectionEntrance>
      {topError ? <HomeErrorCard message={topError} onRetry={() => void retryAll()} /> : null}
      <SectionEntrance delay={40}>
        <CostStrip
          model={(live.provider ?? HOME_FIXTURES.provider).model}
          usageLabel={`${(live.provider ?? HOME_FIXTURES.provider).used} ${(live.provider ?? HOME_FIXTURES.provider).limitSuffix}`}
          usagePct={(live.provider ?? HOME_FIXTURES.provider).progressPct}
          lastCall={(live.provider ?? HOME_FIXTURES.provider).lastCall}
          compactLeft={(live.provider ?? HOME_FIXTURES.provider).compactLeft}
          spendKicker={spendKicker}
          spendValue={spendValue}
          spendRatio={spendRatio}
          runLimits={(live.usage ?? HOME_FIXTURES.usage).runLimits}
        />
      </SectionEntrance>
      <SectionEntrance delay={40}>
        <PanelsGroup
          panels={live.panels}
          panelsStatus={panelsStatus}
          panelsError={panelsError}
          onRetryPanels={() => void widgetsQuery.refetch()}
          stats={live.stats}
          memoryMeta={HOME_FIXTURES.memory.meta}
          memoryTiles={memoryTiles}
        />
      </SectionEntrance>
      <SectionEntrance delay={80}>
        <View style={styles.stackGap}>
          <Text style={[styles.sectionLabel, { color: colors['text-muted'] }]}>
            Usage and Runtime
          </Text>
        </View>
        <UsageGroup
          usage={live.usage ?? HOME_FIXTURES.usage}
          provider={live.provider ?? HOME_FIXTURES.provider}
          configs={live.configs ?? HOME_FIXTURES.configs}
        />
      </SectionEntrance>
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
  stackGap: {
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  errorWrap: {
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
  },
  errorRetry: {
    height: 36,
    marginTop: 12,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 20,
  },
  errorRetryText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
