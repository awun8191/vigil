// Explicit fallback values for the Home screen when a live query fails or a
// response shape mismatches (held fixtures are reported, never reshaped).
// Values mirror docs/mobile-rn-ui-inventory/home.md so layout can build with
// no network. This module never mutates at runtime: home.tsx reads these as
// read-only fallbacks and passes live data down as typed props.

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

export interface MemoryTileFixture {
  kicker: string;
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
  dot?: 'emerald' | 'amber' | 'muted';
  navigable: boolean;
}

export const HOME_FIXTURES = {
  // Identity endpoint; hidden when empty or 'Paired user' / 'Simulation'
  // per home.md §1.6.
  userDisplayName: 'Alex Rivera',
  // Device endpoint; kicker omits it when absent.
  deviceName: 'Pixel 9',
  // Top non-done/dismissed/expired card sorted by compareCards.
  proactivity: {
    summary: '2 items need your review',
    verb: 'Review',
  } as ProactivityFixture,
  // Fallback while the widgets query is held (free-form data_payload).
  panels: [
    { id: 'morning-brief', title: 'Morning brief', detail: '3 tracked threads' },
    { id: 'ship-list', title: 'Ship list', detail: '5 waiting' },
  ] as PanelFixture[],
  // Fallback while useToday buckets are unresolved.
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
      { kicker: 'Indexed Chunks', value: '1', caption: 'Synced to PostgreSQL' },
    ] as MemoryTileFixture[],
    embedder: 'Embedder: bge-small-en-v1.5',
  },
  usage: {
    spent: '$0.50',
    capSuffix: 'per-run cap · $15.00 monthly cap',
    progressPct: 8,
    monthlyCap: '$15.00 / mo',
    runLimits: 'Main 40 · Sub 15',
  },
  provider: {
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
export function firstNameOf(displayName: string | null | undefined): string | null {
  if (!displayName) return null;
  const trimmed = displayName.trim();
  if (!trimmed || trimmed === 'Paired user' || trimmed === 'Simulation') return null;
  const first = trimmed.split(/[\s@._-]+/)[0];
  if (!first) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** Clean date kicker e.g. 'THURSDAY, DEC 3' — never appends raw device/Supabase ids. */
export function dateKicker(now: Date): string {
  return now
    .toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .toUpperCase();
}
