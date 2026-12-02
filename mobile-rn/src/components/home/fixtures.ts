// TODO(api): replace every fixture in this file with live queries
// (identity/device, proactivity cards, panels, today buckets, memory,
// spending, provider context, configs). Values below mirror
// docs/mobile-rn-ui-inventory/home.md so layout can be built with no network.

export type HomeView = 'panels' | 'usage';

export interface ProactivityFixture {
  summary: string;
  verb: string;
}

export interface PanelFixture {
  id: string;
  title: string;
  detail: string;
}

export interface StatFixture {
  label: 'For You' | 'For Vigil' | 'Blockers';
  value: string;
  caption: string;
}

export interface ProviderTileFixture {
  kicker: string;
  value: string;
  caption: string;
}

export interface ConfigRowFixture {
  label: string;
  value: string;
  dot?: 'emerald' | 'muted';
  navigable: boolean;
}

export const HOME_FIXTURES = {
  // TODO(api): read from the identity endpoint; hidden when empty or
  // 'Paired user' / 'Simulation' per home.md §1.6.
  userDisplayName: 'Alex Rivera',
  // TODO(api): read from the device endpoint; kicker omits it when absent.
  deviceName: 'Pixel 9',
  // TODO(api): top non-done/dismissed/expired card sorted by compareCards.
  proactivity: {
    summary: '2 items need your review',
    verb: 'Review',
  } as ProactivityFixture,
  // TODO(api): replace with the panels query (WidgetsRail §2.1).
  panels: [
    { id: 'morning-brief', title: 'Morning brief', detail: '3 tracked threads' },
    { id: 'ship-list', title: 'Ship list', detail: '5 waiting' },
  ] as PanelFixture[],
  // TODO(api): replace with useToday buckets (§2.3).
  stats: [
    { label: 'For You', value: '0', caption: 'Open personal items' },
    { label: 'For Vigil', value: '0', caption: 'No jobs queued' },
    { label: 'Blockers', value: '0', caption: 'All clear' },
  ] as StatFixture[],
  memory: {
    meta: '30d half-life · Local ONNX',
    tiles: [
      { kicker: 'Rolling Window', value: '8 turns', caption: 'Verbatim retention' },
      { kicker: 'Vector Index', value: '384d', caption: 'int8 quantized' },
      // TODO(api): total.toLocaleString() from the memory endpoint.
      { kicker: 'Indexed Chunks', value: '1', caption: 'Synced to PostgreSQL' },
    ],
    embedder: 'Embedder: bge-small-en-v1.5',
  },
  usage: {
    spent: '$0.50',
    capSuffix: '/ $15.00 monthly cap',
    // TODO(api): min(100, max(8, round(dailyCap/max(1,monthlyCap)*100*6)))%.
    progressPct: 20,
    monthlyCap: '$15.00 / mo',
    runLimits: 'Main 40 · Sub 15',
  },
  provider: {
    // TODO(api): replace with live provider-context values.
    model: 'sonnet-4-5',
    used: '13.4k',
    limitSuffix: '/ 64.0k tokens (21%)',
    progressPct: 21,
    tiles: [
      { kicker: 'System & Memory', value: '980 tok', caption: 'SOUL, USER & skills' },
      { kicker: 'Tool Schemas', value: '8.7k tok', caption: '24 tools declared' },
      { kicker: 'Session History', value: '3.7k tok', caption: '18 turns + summary' },
    ] as ProviderTileFixture[],
    compactLeft: 'Compacts at 70% (44.8k tok)',
    lastCall: 'Last provider call: 13,890 tok',
  },
  configs: [
    { label: 'Reasoning Model', value: 'balanced', dot: 'emerald', navigable: true },
    { label: 'Loop Limits', value: '40 main · 15 sub', navigable: true },
    { label: 'Task TTLs', value: '30m bg · 15m sub', navigable: true },
    { label: 'Sandbox Memory', value: '1024m', navigable: true },
    { label: 'Sandbox Internet', value: 'Isolated', dot: 'muted', navigable: true },
    { label: 'Browser Driver', value: 'auto', navigable: true },
    { label: 'MCP Connectors', value: '1 connected', dot: 'emerald', navigable: true },
    { label: 'Embedding Model', value: 'bge-small-en-v1.5', navigable: false },
  ] as ConfigRowFixture[],
};

export function timeOfDayGreeting(hour: number): string {
  if (hour < 5) return 'Late night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** 'ALEX RIVERA' -> 'Alex'; hidden for placeholder identities (§1.6). */
export function firstNameOf(displayName: string): string | null {
  const trimmed = displayName.trim();
  if (!trimmed || trimmed === 'Paired user' || trimmed === 'Simulation') return null;
  const first = trimmed.split(/\s+/)[0];
  return first || null;
}

/** 'WEDNESDAY, DEC 2' plus ' · PIXEL 9' when a device name exists (§1.6). */
export function dateKicker(now: Date, deviceName: string | null): string {
  const date = now
    .toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .toUpperCase();
  return deviceName ? `${date} · ${deviceName.toUpperCase()}` : date;
}

export interface LiveHomePatch {
  proactivity?: ProactivityFixture | null;
  clearProactivity?: boolean;
  userDisplayName?: string;
  deviceName?: string;
  stats?: StatFixture[];
  indexedChunks?: string;
  usage?: typeof HOME_FIXTURES.usage;
  provider?: typeof HOME_FIXTURES.provider;
  configs?: ConfigRowFixture[];
}

let liveTick = 0;
const liveListeners = new Set<() => void>();

export function subscribeLiveHome(listener: () => void): () => void {
  liveListeners.add(listener);
  return () => {
    liveListeners.delete(listener);
  };
}

export function getLiveHomeTick(): number {
  return liveTick;
}

/**
 * Write validated live values into the fixture object the groups render.
 * HELD sections are simply absent from the patch and keep fixture values.
 * Notifies subscribers so screens re-render once live values land.
 */
export function applyLiveHome(patch: LiveHomePatch): void {
  if (patch.proactivity !== undefined || patch.clearProactivity) {
    HOME_FIXTURES.proactivity = (patch.proactivity ?? null) as ProactivityFixture;
  }
  if (patch.userDisplayName !== undefined) HOME_FIXTURES.userDisplayName = patch.userDisplayName;
  if (patch.deviceName !== undefined) HOME_FIXTURES.deviceName = patch.deviceName;
  if (patch.stats !== undefined) HOME_FIXTURES.stats = patch.stats;
  if (patch.indexedChunks !== undefined) {
    const value = patch.indexedChunks;
    HOME_FIXTURES.memory.tiles = HOME_FIXTURES.memory.tiles.map((tile) =>
      tile.kicker === 'Indexed Chunks' ? { ...tile, value } : tile,
    );
  }
  if (patch.usage !== undefined) HOME_FIXTURES.usage = patch.usage;
  if (patch.provider !== undefined) HOME_FIXTURES.provider = patch.provider;
  if (patch.configs !== undefined) HOME_FIXTURES.configs = patch.configs;
  liveTick += 1;
  liveListeners.forEach((listener) => listener());
}
