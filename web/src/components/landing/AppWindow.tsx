import type { ReactNode } from 'react';
import { ArrowUp, Check, Mic, Plus, Search } from 'lucide-react';
import { BLOB_ROWS, BLOB_TILES, Blob, VigilMark } from './Marks';

/* The Vigil product window: a static, faithful mock of the app surface.
   Sidebar of identity blobs, a working chat, an approval card and a composer.
   Everything decorative is aria-hidden; nothing here is a fake control. */

function Bubble({ children, user = false }: { children: ReactNode; user?: boolean }) {
  return (
    <div
      className={
        user
          ? 'ml-auto w-fit max-w-[85%] rounded-[12px] bg-[var(--v-porcelain-fill)] px-4 py-3 text-[14.5px] leading-[1.58] text-[var(--v-on-porcelain)] sm:max-w-[560px]'
          : 'w-fit max-w-[92%] rounded-[12px] bg-[var(--v-bubble)] px-4 py-3 text-[14.5px] leading-[1.58] text-[var(--v-bubble-ink)] sm:max-w-[560px]'
      }
    >
      {children}
    </div>
  );
}

function TickLine({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-baseline gap-2.5">
      <Check size={14} strokeWidth={2.4} className="shrink-0 translate-y-0.5 text-[var(--v-teal)]" />
      <span>{children}</span>
    </span>
  );
}

export function AppWindow() {
  return (
    <div className="overflow-hidden rounded-[16px] border border-[var(--v-border-strong)] bg-[var(--v-window)] shadow-[var(--v-shadow-deep)] md:grid md:grid-cols-[272px_minmax(0,1fr)]">
      {/* Sidebar */}
      <aside
        aria-hidden="true"
        className="hidden flex-col border-r border-white/[0.06] bg-[var(--v-side)] md:flex"
      >
        <div className="flex h-14 items-center gap-2 px-4">
          <span className="mr-auto flex gap-2">
            <i className="block h-3 w-3 rounded-full" style={{ background: 'var(--v-light-red)' }} />
            <i className="block h-3 w-3 rounded-full" style={{ background: 'var(--v-light-yellow)' }} />
            <i className="block h-3 w-3 rounded-full" style={{ background: 'var(--v-light-green)' }} />
          </span>
          <span className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[var(--v-border-strong)] text-[var(--v-text-secondary)]">
            <Search size={14} strokeWidth={2} />
          </span>
          <span className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[var(--v-border-strong)] text-[var(--v-text-secondary)]">
            <Plus size={14} strokeWidth={2} />
          </span>
        </div>

        <div className="flex gap-2 px-4 pb-2 pt-2">
          {BLOB_TILES.map((tile, index) => (
            <div
              key={tile.label}
              className={`flex flex-1 flex-col items-center gap-2.5 rounded-[10px] px-2 pb-2.5 pt-3 text-[12px] font-semibold ${
                index === 0
                  ? 'bg-[var(--v-surface-2)] text-[var(--v-porcelain)]'
                  : 'text-[var(--v-text-secondary)]'
              }`}
            >
              <Blob bg={tile.bg} radius={tile.radius} rotate={tile.rotate} />
              {tile.label}
            </div>
          ))}
        </div>

        <div className="flex flex-col px-2.5 pb-4 pt-2">
          {BLOB_ROWS.map((row) => (
            <div key={row.label} className="flex items-center gap-3 rounded-[10px] px-2.5 py-2.5">
              <Blob bg={row.bg} radius={row.radius} rotate={row.rotate} size={36} />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold leading-tight text-[var(--v-porcelain)]">
                  {row.label}
                </div>
                <div className="mt-0.5 truncate text-[12.5px] text-[var(--v-text-muted)]">{row.text}</div>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Chat surface */}
      <div className="flex min-w-0 flex-col">
        <div className="relative flex h-14 items-center justify-end px-4">
          <span className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-[8px] border border-[var(--v-border-strong)] bg-white/[0.03] px-3 py-1.5 text-[13px] font-semibold text-[var(--v-porcelain)]">
            <VigilMark size={16} />
            Vigil
          </span>
          <span
            aria-hidden="true"
            className="rounded-[8px] border border-[var(--v-border-strong)] px-3 py-1.5 text-[13px] font-semibold text-[var(--v-porcelain)]"
          >
            Details
          </span>
        </div>

        <div className="flex flex-col gap-3 px-5 pb-2 pt-1 sm:px-7">
          <div className="text-center text-[12.5px] text-[var(--v-text-muted)]">Today 9:41 AM</div>

          <Bubble>
            Morning! Heads up on the Q3 board deck. Finance moved contractor spend up 12% this
            week, but the deck still uses last month&apos;s sheet.
          </Bubble>

          <Bubble user>oh no, good catch. rebuild it from the friday export?</Bubble>

          <Bubble>
            Yes, Friday&apos;s export reconciles cleanly. I rebuilt the appendix and flagged{' '}
            <span className="font-medium text-[var(--v-mention)]">@Mara</span> and{' '}
            <span className="font-medium text-[var(--v-mention)]">@Theo</span> on the two slides
            that changed.
          </Bubble>

          <Bubble>
            <span className="flex flex-col gap-1.5">
              <TickLine>
                <b className="font-bold text-[var(--v-porcelain)]">Finance appendix</b> → rebuilt
                from Friday export
              </TickLine>
              <TickLine>
                <b className="font-bold text-[var(--v-porcelain)]">Contractor totals</b> → now
                match the pinned sheet
              </TickLine>
            </span>
          </Bubble>

          <Bubble>
            Your original layout is untouched, and the vendor hold is still on. The deck is ready
            whenever you are.
          </Bubble>

          <div className="w-full max-w-[440px] rounded-[12px] border border-[var(--v-border-strong)] bg-[var(--v-surface)] p-[18px]">
            <div className="mb-1.5 text-[12px] font-semibold text-[var(--v-text-muted)]">
              Needs your OK
            </div>
            <h3 className="text-[15.5px] font-bold text-[var(--v-porcelain)]">Q3 board deck · v3</h3>
            <p className="mb-3.5 mt-1 text-[13px] leading-relaxed text-[var(--v-text-muted)]">
              Finance appendix rebuilt · vendor hold still on
            </p>
            <div aria-hidden="true" className="flex flex-wrap items-center gap-2">
              <span className="rounded-[8px] bg-[var(--v-porcelain-fill)] px-[19px] py-2.5 text-[13.5px] font-bold text-[var(--v-on-porcelain)]">
                Approve
              </span>
              <span className="rounded-[8px] border border-[var(--v-border-strong)] px-[19px] py-2.5 text-[13.5px] font-semibold text-[var(--v-porcelain)]">
                View diff
              </span>
            </div>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="mx-5 mb-5 mt-4 flex items-center gap-2 rounded-[12px] border border-[var(--v-border-strong)] bg-[var(--v-surface)] py-2 pl-5 pr-2 sm:mx-7"
        >
          <span className="flex-1 truncate text-[14px] text-[var(--v-text-muted)]">Message Vigil</span>
          <span className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-[var(--v-text-secondary)]">
            <Plus size={15} strokeWidth={2} />
          </span>
          <span className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-[var(--v-text-secondary)]">
            <Mic size={15} strokeWidth={1.8} />
          </span>
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[8px] bg-[var(--v-porcelain-fill)] text-[var(--v-on-porcelain)]">
            <ArrowUp size={15} strokeWidth={2.4} />
          </span>
        </div>
      </div>
    </div>
  );
}

export default AppWindow;
