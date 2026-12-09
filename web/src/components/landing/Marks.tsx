/**
 * Vigil's brand mark, drawn from the favicon: a dark disc with two
 * porcelain rounded bars. No star. Sizes with the `size` prop.
 */
export function VigilMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path
        d="M60 5 C97 5 115 23 115 60 C115 97 97 115 60 115 C23 115 5 97 5 60 C5 23 23 5 60 5 Z"
        fill="#14292d"
        stroke="#2c666e"
        strokeWidth="2.5"
      />
      <rect x="35.5" y="36" width="17" height="44" rx="8.5" fill="#f0edee" />
      <rect x="67.5" y="36" width="17" height="44" rx="8.5" fill="#f0edee" />
    </svg>
  );
}

/** Serif wordmark: `vigil` roman, `agent` italic muted. */
export function Wordmark({ markSize = 26 }: { markSize?: number }) {
  return (
    <span className="inline-flex select-none items-center gap-2.5">
      <VigilMark size={markSize} />
      <span
        className="text-[21px] leading-none text-[var(--v-porcelain)]"
        style={{ fontFamily: 'var(--font-serif)' }}
      >
        vigil <em className="text-[var(--v-text-muted)]">agent</em>
      </span>
    </span>
  );
}

export const BLOB_TILES = [
  { label: 'Inbox', bg: 'var(--v-blob-inbox)', radius: '50%', rotate: 0 },
  { label: 'Today', bg: 'var(--v-blob-today)', radius: '15px', rotate: -8 },
  {
    label: 'Approvals',
    bg: 'var(--v-blob-approvals)',
    radius: '46% 54% 52% 48% / 48% 46% 54% 52%',
    rotate: 0,
  },
] as const;

export const BLOB_ROWS = [
  {
    label: 'Calendar',
    bg: 'var(--v-blob-calendar)',
    radius: '42% 58% 55% 45% / 52% 44% 56% 48%',
    rotate: 0,
    text: 'Two events overlap at 10:00. I kept the board prep and flagged the design review.',
  },
  {
    label: 'Mail',
    bg: 'var(--v-blob-mail)',
    radius: '15px',
    rotate: -8,
    text: 'I drafted replies to Mara and Theo. Both are waiting on your OK.',
  },
  {
    label: 'Spend',
    bg: 'var(--v-blob-spend)',
    radius: '999px',
    rotate: 0,
    text: 'Contractor spend is up 12% this week. The deck still shows last month.',
  },
] as const;

/** Identity disc carrying the favicon's two-bars motif. */
export function Blob({
  bg,
  radius,
  rotate = 0,
  size = 52,
}: {
  bg: string;
  radius: string;
  rotate?: number;
  size?: number;
}) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: bg,
        transform: rotate ? `rotate(${rotate}deg)` : undefined,
      }}
    >
      <span className="vigil-blob-bars">
        <i />
        <i />
      </span>
    </span>
  );
}

export default Wordmark;
