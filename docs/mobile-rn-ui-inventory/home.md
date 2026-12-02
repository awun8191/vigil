# VIGIL Web Home Screen — Exhaustive UI Inventory (React Native build spec)

Repo: `~/projects/virgil-agent` · Web client: React + Tailwind 4 · Tokens: `web/src/styles/tokens.css`
Generated read-only; no repo file was modified.

## 0. Files read & which component actually renders Home

| File | Lines | Role |
|---|---|---|
| `web/src/components/hark/DesktopHomeView.tsx` | 826 | **The live Home screen.** Rendered by `HarkUnifiedApp` when `activeTab === 'home'`. |
| `web/src/components/hark/HarkUnifiedApp.tsx` | 520 | Shell: mounts `HarkTopChrome`, `HarkLeftRail`, `<main>` scroll host, search modal. |
| `web/src/components/hark/HarkTopChrome.tsx` | 163 | Top chrome: brand, Home/Chat/Tasks pill tabs, Search pill, avatar. |
| `web/src/components/hark/HarkLeftRail.tsx` | 446 | Left rail — **chat-only, desktop-only** (see §1.3). |
| `web/src/components/hark/HarkProactivityPill.tsx` | 44 | Greeting-row right pill (verb + summary). |
| `web/src/components/hark/HarkSearchModal.tsx` | 92 | Modal opened by the Search pill. |
| `web/src/components/hark/RecommendationRow.tsx` | 112 | "Recommended move" footer inside the Today card. |
| `web/src/components/home/HomeView.tsx` | 84 | **Legacy/unused alternate Home** — no import anywhere in `web/src` (verified by grep for `home/HomeView`). Kept for reference. |
| `web/src/components/home/BriefingHeader.tsx` | 52 | Header + `EmptyState` for the legacy HomeView. |
| `web/src/components/home/TaskCard.tsx` | 271 | Briefing card built on `NotificationCard`. |
| `web/src/components/home/WidgetsRail.tsx` | 149 | "Your panels" + "Pinned" cards; used by **both** DesktopHomeView and HomeView. |
| `web/src/components/ui/NotificationCard.tsx` | 181 | Standardized collapsible notification shell. |
| `web/src/components/ui/SourceAvatar.tsx` | 60 | Circular source avatar. |
| `web/src/styles/tokens.css` | 735 | All CSS variables, surface classes, button system, animations. |

### Structure confirmation vs. the screenshot

* ✅ Top chrome: brand (`vigil agent`) + Home/Chat/Tasks pill nav + Search pill + avatar — `HarkTopChrome`, fixed, `z-40`.
* ✅ Main column with three stat cards (**For You**, **For Vigil**, **Blockers**) — but they are **three sub-buttons inside one "Today" card**, not standalone cards.
* ✅ **Memory & Compaction** card — left column, directly under the Today card.
* ✅ Right column with **Provider Context** and **Active Configs** cards — plus a **Usage & Model Spend** card above them (omitted from the screenshot note) and a `Usage & Runtime` section header.
* ⚠️ "Left rail": `HarkLeftRail` is mounted **only when `activeTab === 'chat'`** and wrapped in `hidden md:block`. **On Home there is no left rail.** The left column instead starts with a `Panels` header row + `WidgetsRail` ("Your panels" / "Pinned"). The mobile-only view switcher (`Panels` / `Usage & Runtime`) is `lg:hidden`.
* ⚠️ `HomeView`/`BriefingHeader` are not routed; the g/rule below documents them anyway because they are specified inputs.

---

## 1. Screen layout (exact Tailwind)

### 1.1 Shell DOM (`HarkUnifiedApp`)

```
div.relative.h-dvh.w-full.overflow-hidden
├── HarkTopChrome                       (fixed, z-40)
├── [chat only] div.hidden.md:block > HarkLeftRail
├── div.top-fade.pointer-events-none.fixed.inset-x-0.top-0.z-20.h-32   (aria-hidden gradient scrim)
├── main#main.scroll-soft.h-dvh.overflow-y-auto.overscroll-contain
│   └── [home] DesktopHomeView
└── HarkSearchModal                     (fixed inset-0 z-50 when open)
```

`top-fade` gradient (tokens.css): `linear-gradient(to bottom, var(--bg-from) 0%, var(--bg-from) 34%, color-mix(in srgb, var(--bg-from) 58%, transparent) 64%, transparent 100%)`.

### 1.2 Top chrome (`HarkTopChrome`)

* Header: `pointer-events-none fixed inset-x-0 top-0 z-40 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6 sm:py-5`. All three children re-enable `pointer-events-auto`.
* **Left cell**
  * Rail toggle (only when `showRailToggle` = chat tab): `chrome-pill hidden h-10 w-10 items-center justify-center rounded-full text-[var(--text)] transition-transform duration-200 hover:scale-105 active:scale-95 md:flex`, icon `PanelLeft` 16px / stroke 1.75. aria-label `Change side panel. Current view: Panels|Clock|Hidden`.
  * Brand button: `hidden items-baseline gap-1 text-left transition-opacity hover:opacity-80 sm:inline-flex`, `style={{fontFamily:'var(--font-serif)'}}`.
* **Center cell**: `justify-self-center` > `nav[aria-label="Primary navigation"].chrome-pill.flex.h-[44px].items-center.rounded-full.p-1`.
  * Tab button: `relative z-10 flex h-9 items-center rounded-full px-3.5 text-[12.5px] font-medium transition-colors duration-200 sm:px-5 sm:text-[13px]`, `aria-pressed`.
  * Active indicator: `motion.span layoutId="hark-active-tab"` → `absolute inset-0 rounded-full bg-[var(--chrome-active-bg)] shadow-sm`, spring `TAB_SPRING`.
  * Active text `text-[var(--chrome-active-ink)]`; inactive `text-[var(--chrome-inactive)] transition-colors hover:text-[var(--text)]`.
  * Tasks badge (when `activeBackgroundCount > 0`): wrapper `inline-flex items-center gap-1 text-[10.5px] font-medium`, dot `h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber)]`, count `tabular-nums opacity-80`. Title: `{n} background job(s) running`.
* **Right cell**: `flex items-center justify-end gap-2 sm:gap-2.5`.
  * Search pill: `chrome-pill flex h-[42px] items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[var(--text)] transition-transform duration-200 hover:scale-[1.02] active:scale-95 sm:px-4`; `Search` icon 14/1.75 in `text-[var(--text-muted)]`; label `Search` `hidden sm:inline`; kbd `⌘K` `hidden rounded bg-transparent font-sans text-[11px] font-medium text-[var(--text-muted)] sm:inline`; sr-only `Search` below sm.
  * Avatar: `flex h-[42px] w-[42px] items-center justify-center overflow-hidden rounded-full border border-[var(--chrome-control-border)] bg-[var(--avatar-bg)] text-[12.5px] font-semibold tracking-[0.02em] text-[var(--avatar-fg)] shadow-[var(--shadow)] transition-transform duration-200 hover:scale-105 active:scale-95`. Content = `initialsFor(user_display_name)` (first two initials uppercased; single word → first 2 chars) or `UserRound` 16 / 1.6. aria-label `Profile and settings`.

### 1.3 Left rail (`HarkLeftRail`) — chat-only, desktop-only

Mounted as `{activeTab === 'chat' ? <div className="hidden md:block"><HarkLeftRail …/></div> : null}`. Modes: `widgets | clock | collapsed` (cycle on chrome toggle; `collapsed` returns `null`).

* Rail aside: `scroll-soft fixed left-4 top-[76px] z-30 flex max-h-[calc(100dvh-11rem)] w-[300px] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto pb-2 pr-1 md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]`.
* Section label row: `flex items-center justify-between px-1.5` — kicker `Your Panels` `text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]` + status dot `h-1.5 w-1.5 rounded-full bg-[var(--text)]`.
* Built-in panels (localStorage key `vigil.rail.panels`, default `['today','usage','agenda']`, optional `waiting`; labels `Today`, `Usage`, `Calendar`, `Needs you`):
  * Card shell: `hark-card cursor-pointer rounded-[26px] p-4 transition-transform hover:scale-[1.005]`.
  * PanelHeader title `truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text)]` + optional dot `h-1.5 w-1.5 rounded-full bg-[var(--text)]`.
  * **Today panel**: date header (`Tue, Dec 2` style) + inner `mt-2.5 flex items-baseline justify-between rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3`; time `text-[22px] font-semibold leading-none tracking-[-0.03em] tabular`; right `text-[12px] font-medium text-[var(--text-muted)]` = `{n} waiting` else `{n} synced`.
  * **Usage panel**: row `flex items-center justify-between gap-2 text-[12.5px]` — host name `truncate font-semibold text-[var(--text)]` (fallback `vigil-host`), right `shrink-0 font-semibold tabular text-[var(--signal-vermilion)]` = `$0.50 / $15.00`; bar `mt-2.5 h-[5px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]` with vermilion fill `transition-all duration-300`, width `min(100, max(10, round(daily/monthly*100*6)))%`; footer `mt-2.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]` = `{n} steps / run` / `{docker_memory_limit}`.
  * **Calendar panel**: rows `rounded-[14px] bg-[var(--panel-inset-strong)] px-3 py-2 hover:bg-[var(--card-hover)]`, title `text-[12px] font-medium`, time `text-[11px] text-[var(--text-muted)]` relative time.
  * **Needs you panel**: `ProactivityRow` = `flex w-full items-center justify-between gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] py-1.5 pl-3 pr-1.5 hover:border-[var(--border-strong)]`, title `text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text)]`, verb chip `inline-flex h-6 rounded-full bg-[var(--chrome-active-bg)] px-2.5 text-[11px] font-semibold text-[var(--chrome-active-ink)]` (verb fallbacks `Draft`/`Clear`/`Review`).
  * Custom widget sections: `hark-card rounded-[26px] p-4` + same trailing buttons as WidgetsRail.
  * Footer button: `chrome-pill flex h-11 w-full items-center justify-center gap-2 rounded-full px-4 text-[13px] font-medium text-[var(--text)] transition-transform duration-200 hover:scale-[1.01] active:scale-[0.99]` — `Plus` 14/1.75 + `New panel`.
  * Menu popover: `hark-card absolute bottom-full left-0 right-0 z-40 mb-2 overflow-hidden rounded-[22px] p-1.5`; item `flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--panel-inset)] hover:text-[var(--text)]` — `Track something new` (Sparkles 14/1.6); checkbox rows for Today/Usage/Calendar/Needs you with `Check` 13/2; divider `mx-2 my-1 border-t border-[var(--border)]`; footer `mt-1 flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5 text-[10.5px] text-[var(--text-muted)]` = `Saved locally` (LayoutGrid 11/1.6) / `Done`.
* **Clock mode**: `fixed left-6 top-24 z-30 hidden select-none md:block`; time block `text-[36px] font-light leading-[1.14] tracking-[-0.03em] text-[var(--text)]` with three lines: weekday short, `Mon, Dec 2`, then `mt-1 font-normal tabular` time `h:mm AM/PM`.

### 1.4 Home container & columns (`DesktopHomeView`)

* Root: `mx-auto w-full max-w-[1180px] px-4 pb-12 pt-24 sm:px-6 sm:pt-28` (content max-width **1180px**, top padding clears the fixed chrome: 96px → 112px at sm).
* Greeting row: `flex flex-wrap items-end justify-between gap-4 pb-7`.
* Mobile view switcher: `relative mb-4 lg:hidden`.
* Grid: `grid gap-6 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.92fr)] lg:items-start` → **left 1.28fr / right 0.92fr, gap 24px**.
* Left `<section>`: `space-y-4 lg:block ${mobileView==='panels' ? '' : 'hidden'}` (cards stack at **16px** gap).
* Right `<section>`: `space-y-4 lg:block ${mobileView==='usage' ? '' : 'hidden'}`.
* Section header rows: `flex items-center justify-between px-1`.
  * Left: label `Panels` — `hidden text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)] lg:inline`; button `chrome-pill hidden h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text)] transition-transform hover:scale-[1.02] active:scale-95 lg:inline-flex` = `Plus` 13/1.75 + `Create a new panel`.
  * Right: label `Usage & Runtime` — `text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)] max-lg:invisible` (keeps space, hides below lg); button `text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]` = `Settings` → `/agent/settings/usage`.

### 1.5 Mobile-only view switcher (`lg:hidden`)

* Trigger: `chrome-pill inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold text-[var(--text)]`, label `Panels` or `Usage & Runtime`, `ChevronDown` 15 / 1.75 rotating 180° (`transition-transform`).
* Menu: `hark-card absolute left-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-[18px] bg-[var(--surface-solid)] p-1.5`, `role="listbox"` `aria-label="Home view"`.
* Option: `flex h-10 w-full items-center justify-between rounded-[12px] px-3 text-[13.5px] font-medium text-[var(--text)] hover:bg-[var(--panel-inset-strong)]`; selected shows `Check` 14.

### 1.6 Greeting row copy & type

* Kicker `<p>`: `text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]`.
  Content = `new Date().toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'}).toUpperCase()` (e.g. `WEDNESDAY, DEC 2`), plus ` · ${device_name.toUpperCase()}` when a device name exists.
* H1: `mt-2 text-[38px] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--text)]` with inline `fontFamily: 'var(--font-serif)'` (Newsreader).
  Content = `timeOfDayGreeting()` → `<05:00` `Late night`, `<12:00` `Good morning`, `<17:00` `Good afternoon`, else `Good evening`; plus `, ${firstName}` when `user_display_name` is non-empty and not `Paired user`/`Simulation` (first whitespace token).
* Right: `HarkProactivityPill` (only when a non-done/dismissed/expired card exists; sorted by `compareCards` = urgency → due → newest).
  * Shell: `hark-card group my-2 flex max-w-xl cursor-pointer items-center justify-between gap-4 rounded-full py-2 pl-5 pr-2 transition-all duration-200 hover:border-[var(--border-strong)]`.
  * Summary: `truncate text-[13.5px] font-medium text-[var(--text)]`.
  * Verb button: `flex h-[34px] shrink-0 items-center rounded-full bg-[var(--chrome-active-bg)] px-[18px] text-[12.5px] font-medium text-[var(--chrome-active-ink)] transition-transform hover:scale-[1.03] active:scale-95`.
  * Verb resolution: `card.verb || actions[0].verb || (action_type==='reply' ? 'Send' : 'Review')`.

---

## 2. Cards in detail

Common outer shell for every DesktopHomeView card: **`hark-card rounded-[26px] p-5 sm:p-6`** (26px radius; 20px padding → 24px at ≥640px). All section spacing inside a column is `space-y-4` (16px).

### 2.1 "Your panels" (WidgetsRail section 1, entrance delay 0.04s)

* Header: `flex items-center justify-between` — title `Your panels` `text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]`; right dot `h-1.5 w-1.5 rounded-full bg-[var(--text)]`.
* List: `scroll-soft mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5`.
* Item shell: `overflow-hidden rounded-[16px] bg-[var(--panel-inset-strong)] p-4` hosting `WidgetView` (`hideIcon`), with trailing buttons:
  * Ask: `rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]`, `MessageSquarePlus` 13 / 1.75, aria `Ask Vigil about {title}`, title `Ask Vigil about this panel` → navigates to `/agent/chat` with seed `About my "{title}" panel: `.
  * Remove: same classes + `disabled:cursor-default disabled:opacity-50`, `X` 13 / 1.75, aria `Remove {title}`, title `Remove panel`.
* States (each is a `rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5` block, text `text-[13px] leading-relaxed text-[var(--text-muted)]`):
  * Pending → `Loading panels...`
  * Error → `Panels are unavailable right now.` + `Retry` button `mt-1.5 cursor-pointer text-[13px] font-medium text-[var(--text)] hover:underline`
  * Empty → `No panels yet. Ask Vigil to track something from chat.`

### 2.2 "Pinned" (WidgetsRail section 2, delay 0.08s, only if pinned widgets exist)

* Header: `Pinned` (16px/semibold/tracking -0.015em) + count `text-[12px] font-medium tabular text-[var(--text-muted)]`.
* Body: `mt-2 -mb-2` list of `<ArtifactCard compact>`.

### 2.3 "Today" card (the three stat cards)

* Header `flex items-baseline justify-between gap-2`: h2 `Today` `text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]`; trailing button `Open Tasks` `text-[12.5px] font-medium text-[var(--text)] transition-opacity hover:opacity-70` (switches shell to Tasks tab).
* Stat grid: `mt-4 grid gap-3 sm:grid-cols-3` (three equal sub-cards ≥640px; 12px gap).
* Each stat is a `<button>` `rounded-[18px] px-4 py-4 text-left transition-colors`:
  * default `bg-[var(--panel-inset-strong)] hover:bg-[var(--panel-inset)]`
  * expanded `bg-[var(--panel-inset)] ring-1 ring-[var(--border-strong)]`
* Anatomy per stat:
  * Row 1: label `text-[11.5px] font-medium text-[var(--text-muted)]` + `ChevronDown` 13 `text-[var(--text-muted)] transition-transform` (rotate 180 when open).
  * Value: `mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]`; while loading = `—`.
  * Caption: `mt-2 block text-[11.5px] text-[var(--text-muted)]` (For Vigil uses `mt-2 flex items-center gap-1.5`).
* **Copy matrix**

| Stat | Value | Caption |
|---|---|---|
| `For You` | `today.for_you.items.length` | calendar ok → `Calendar connected · Inspect`; else → `Open personal items` |
| `For Vigil` | `today.for_vigil.items.length` | running>0 → pulsing dot `h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber)]` + `{n} running · Inspect`; else items>0 → `Autonomous jobs · Inspect`; else → `No jobs queued` |
| `Blockers` | `today.blockers.items.length`, colored `text-[var(--signal-vermilion)]` when >0 else `text-[var(--text)]` | >0 → `Needs attention · Inspect`; else → `All clear` |

(running = status `in_progress` or `awaiting_approval`.)

* **Expanded bucket panel** (shown when a bucket is open and data loaded): `mt-3.5 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5`.
  * Header: `flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5`; kicker `text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]` = `For You · {n} Open` | `For Vigil · {n} Jobs` | `Blockers · {n}`; action `Open in Tasks →` `text-[12px] font-medium text-[var(--text)] transition-opacity hover:opacity-75`.
  * Empty copy (paragraph `py-3 text-[12.5px] text-[var(--text-muted)]`):
    * For You → `No open tasks in your personal queue right now.`
    * For Vigil → `No autonomous background jobs scheduled yet.`
    * Blockers → `No stalled approvals, failed tasks, or unhealthy pollers.`
  * List: `scroll-soft mt-1 max-h-60 overflow-y-auto pr-1` > `ul.divide-y.divide-[var(--border)]`; row button `w-full py-3 text-left transition-opacity hover:opacity-80`:
    * dot `h-1.5 w-1.5 shrink-0 rounded-full` (+ `animate-pulse` when `in_progress`); color: completed → `var(--signal-emerald)`, failed → `var(--signal-vermilion)`, in_progress/awaiting_approval → `var(--signal-amber)`, else `var(--text-muted)`.
    * title `truncate text-[13px] font-medium text-[var(--text)]` (fallback `Untitled`).
    * status `shrink-0 text-[11px] capitalize text-[var(--text-muted)]` (underscores → spaces).
    * subtext `mt-1 pl-3.5 text-[12px] leading-relaxed text-[var(--text-muted)]` chosen from `notes` → `instruction` → `last_error` → `Schedule: {recurrence_rule}` → none.
* **Recommended move** (only when `recommended_move_status === 'ok'` with an id): wrapper `mt-3.5`; label `mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]` = `Recommended move`; then `RecommendationRow`:
  * Shell `squircle-row border border-[var(--border)] bg-[var(--panel-inset-strong)]/50`; row `flex flex-wrap items-center gap-2 px-2.5 py-2`.
  * Title button `flex min-w-0 flex-1 items-center gap-2 text-left` → `truncate text-[13px] font-medium text-[var(--text)]` + `ChevronDown` 13 (rotate 180 when open; opacity 0.8 with detail, 0.35 without).
  * Buttons base `squircle-control inline-flex h-7 shrink-0 items-center justify-center border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-45`:
    * `You` — `border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--text)] hover:bg-[var(--panel-inset)]`
    * `Vigil` — `border-transparent bg-[var(--chrome-active-bg)] text-[var(--chrome-active-ink)]`
    * `Dismiss` — `border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]`
  * Detail (open): `border-t border-[var(--border)] px-3 py-2.5`; hint `text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]` = `Suggested for Vigil` | `Suggested for you`; rationale `mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]`; evidence `mt-1.5 text-[12px] italic leading-relaxed text-[var(--text-muted)]` wrapped in `“ ”`; no detail → `No extra detail on this suggestion.` (12.5px muted).
  * Title fallback: `Untitled suggestion`. Pending states disable the buttons (`assignPending` / `dismissPending`).

### 2.4 "Memory & Compaction" card

* Header: h2 `Memory & Compaction` (16px/semibold/-0.015em) + right `30d half-life · Local ONNX` `text-[12px] font-medium text-[var(--text-muted)]`.
* Grid `mt-4 grid gap-2.5 sm:grid-cols-3` — subcards `rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5`, kicker `text-[11.5px] font-medium text-[var(--text-muted)]`, value `mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-[var(--text)]`, caption `mt-1.5 block text-[11.5px] text-[var(--text-muted)]`:

| Kicker | Value | Caption |
|---|---|---|
| `Rolling Window` | `8 turns` | `Verbatim retention` |
| `Vector Index` | `384d` | `int8 quantized` |
| `Indexed Chunks` | `{total.toLocaleString()}` or `—` | `Synced to PostgreSQL` |

* Footer: `mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3.5`; left `Embedder: bge-small-en-v1.5` `text-[12px] text-[var(--text-muted)]`; right `Inspect Memory` `text-[12.5px] font-medium text-[var(--text)] transition-opacity hover:opacity-70` → `/agent/settings/memory`.

### 2.5 "Usage & Model Spend" card (right column)

* Header: h2 `Usage & Model Spend` + `Run Budget` `text-[12px] font-medium text-[var(--text-muted)]`.
* Big value row `mt-4 flex items-baseline gap-2`: serif (`var(--font-serif)`) `$0.50` `text-[38px] font-normal leading-none tracking-[-0.02em] tabular text-[var(--text)]` + `/ $15.00 monthly cap` `text-[13px] font-medium text-[var(--text-muted)]` (both `toFixed(2)`).
* Progress: `mt-4 h-[6px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]`; fill `h-full rounded-full transition-all duration-300` `background: var(--signal-vermilion)`, width = `min(100, max(8, round(dailyCap/max(1,monthlyCap)*100*6)))%` (defaults 0.5 / 15 → **20%**).
* Subcards `mt-4 grid grid-cols-2 gap-2.5`, shell `rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5`, kicker 11.5px medium muted, value `mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]`:
  * `Monthly Cap` → `$15.00 / mo`
  * `Run Limits` → `Main {maxSteps} · Sub {subMaxSteps}` (defaults 40 / 15).

### 2.6 "Provider Context" card (right column)

* Header: h2 `Provider Context` + model `truncate text-[12px] font-medium text-[var(--text-muted)]`, fallback `Loading...`.
* Big value row `mt-4 flex items-baseline gap-2`: serif `formatTokenCount(used)` (38px tabular) + `/ {limit} tokens ({pct}%)` `text-[13px] font-medium tabular text-[var(--text-muted)]`.
  * `formatTokenCount`: null/undefined/NaN → `-`; ≥1000 → `{(t/1000).toFixed(1)}k` (e.g. `64.0k`); else `toLocaleString()`.
  * `ctxLimit` default `64_000`; `ctxPct = min(100, round(used/limit*100))` or `-`.
* Progress wrapper `relative mt-4 h-[6px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]`:
  * fill `h-full rounded-full transition-all duration-300`, width `max(4, ctxPct)%` (0 when unloaded); color: **vermilion** if `used ≥ compaction_threshold_tokens`, **amber** if `pct ≥ 55`, else `var(--text)`.
  * threshold marker `absolute inset-y-0 w-[2px] bg-[color-mix(in_srgb,var(--text)_45%,transparent)]` at `left: {thresholdPct}%` (default 70%), `title="Compaction triggers at {n}%"`.
* Subcards `mt-4 grid gap-2.5 sm:grid-cols-3`, shell `rounded-[16px] bg-[var(--panel-inset-strong)] px-3.5 py-3` (note **px-3.5 py-3**), kicker 11.5px medium muted, value `mt-1.5 text-[14px] font-semibold tabular text-[var(--text)]`, caption `mt-1 block text-[11px] text-[var(--text-muted)]`:

| Kicker | Value | Caption |
|---|---|---|
| `System & Memory` | `{n} tok` (system_prompt_tokens) | `SOUL, USER & skills` |
| `Tool Schemas` | `{n} tok` | `{tool_count} tools declared` / loading `Active tools` |
| `Session History` | `{history+rollingSummary} tok` / loading `- tok` | `{n} turns` + ` + summary` if rolling>0 / loading `Active thread` |

* Footer: `mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3.5 text-[12px] text-[var(--text-muted)]` — left `Compacts at {n}% ({n} tok)`; right `tabular` = `Last provider call: {n} tok` else `{n} tok est.` else empty.

### 2.7 "Active Configs" card (right column)

* Header: h2 `Active Configs` + `Configure` button `text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]` → `/agent/settings/usage`.
* List: `mt-3 divide-y divide-[var(--border)] text-[13px] font-medium`.
* `ConfigRow`:
  * Non-clickable: `flex items-center justify-between gap-3 py-2.5`.
  * Clickable: `-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-[12px] px-2 py-2.5 text-left transition-colors hover:bg-[var(--panel-inset)]`.
  * Label `text-[var(--text-muted)]`; value cluster `flex min-w-0 items-center gap-2 text-[var(--text)]` = optional dot `h-1.5 w-1.5 shrink-0 rounded-full` (inline background) + `truncate tabular` value + `ChevronRight` 13 `text-[var(--text-muted)]` when navigable.

| Label | Value (exact format) | Dot | Destination |
|---|---|---|---|
| `Reasoning Model` | `active_model_id \|\| preferred_model_id \|\| ctx.model \|\| preferred_model_tier \|\| 'balanced'` | emerald if provider `has_key \|\| supports_public_access`, else amber, else none | `/agent/settings/usage` |
| `Loop Limits` | `{maxSteps} main · {subMaxSteps} sub` (e.g. `40 main · 15 sub`) | — | `/agent/settings/agents` |
| `Task TTLs` | `{bg} bg · {sub} sub` via `formatTtlCompact` (defaults 1800→`30m`, 900→`15m`) | — | `/agent/settings/agents` |
| `Sandbox Memory` | `{docker_memory_limit}` (default `512m`) | — | `/agent/settings/security` |
| `Sandbox Internet` | `Enabled` / `Isolated` | emerald / muted | `/agent/settings/security` |
| `Browser Driver` | `{default_browser_driver}` (default `auto`) | — | `/agent/settings/connectors` |
| `MCP Connectors` | `{n} connected` | emerald if n>0 else none | `/agent/settings/connectors` |
| `Embedding Model` | `bge-small-en-v1.5` | — | none (static) |

`formatTtlCompact(s)`: `s%3600===0 && s≥3600` → `{h}h`; `s≥60` → `{round(s/60)}m`; else `{s}s`.

### 2.8 Defaults & derived values used across the card (for RN parity)

`monthlyCap = spending_cap_usd_monthly ?? 15` · `dailyCap = max_cost_usd_per_run ?? 0.5` · `maxSteps = main_agent_max_iterations ?? max_steps_per_run ?? 40` · `subMaxSteps = subagent_max_iterations ?? 15` · `bgTtlSec = background_task_ttl_seconds ?? 1800` · `subTtlSec = subagent_ttl_seconds ?? 900` · `dockerMem = docker_memory_limit ?? '512m'`.

---

## 3. Notification / briefing family (HomeView · TaskCard · NotificationCard · SourceAvatar)

### 3.1 `HomeView` (legacy, unrouted) — layout & states

* Main: `relative mx-auto w-full max-w-5xl overflow-x-clip px-6 pb-36 md:pb-24 md:pl-24` (max-width **1024px**, left pad 96px at md to clear a rail).
* Grid: `grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start`; right rail `lg:sticky lg:top-8`.
* Left stack: `flex flex-col gap-4` (16px).
* **Loading skeletons**: `card rounded-squircle-card h-44 animate-pulse` and `card rounded-squircle-card h-40 animate-pulse` (176px / 160px tall pulse blocks).
* **Query error banner**: `card rounded-squircle-card flex items-center gap-3 px-4 py-3.5` → `Couldn't reach Vigil. {userMessageOf(error)}` at `text-[14px] leading-relaxed text-[var(--text-muted)]` + `btn btn-ghost` with `RotateCw` 14/1.5 (`animate-spin` while `isFetching`) + `Retry`.
* **Action error banner**: `card rounded-squircle-card mb-4 flex items-start gap-3 px-4 py-3`, `role="alert"`, message `text-[13px] leading-relaxed text-[var(--text-muted)]`, dismiss button `grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]` with `X` 14/1.5, aria `Dismiss error`.
* **Empty state** (`EmptyState`): `animate-rise flex flex-col items-center py-20 text-center`; h2 `text-xl font-semibold tracking-heading` = `You're all caught up.`; p `mt-2 max-w-xs text-[15px] leading-relaxed text-[var(--text-muted)]` = `Vigil is monitoring in the background.`

### 3.2 `BriefingHeader` (legacy)

* Header `animate-rise relative pb-10 pt-24 md:pb-14 md:pt-32`.
* Date kicker `text-[12px] font-medium uppercase tracking-[0.18em] text-[var(--text-muted)]` = `toLocaleDateString({weekday:'long',month:'long',day:'numeric'})`.
* H1 `mt-3 max-w-3xl text-[clamp(2.3rem,5.5vw,3.75rem)] font-semibold leading-[1.04] tracking-[-0.03em] text-[var(--text)]` = `Good morning` (<12) / `Good afternoon` (<18) / `Good evening`.
* Sub `mt-3 max-w-sm text-[15px] leading-relaxed text-[var(--text-muted)] md:text-base`:
  * not loaded → `Gathering your briefing...`
  * 1 → `One thing is waiting for you below.`
  * n → `{n} things are waiting for you below.`
  * 0 → `Nothing needs you right now.`

### 3.3 `NotificationCard` shell

* Outer: `card rounded-squircle-card overflow-hidden` + urgency rail: `border-l-[3px] !border-l-[var(--urgency-critical|high|medium|low)]` (3px left border; none for other urgency).
* Header padding `px-4 py-3.5 md:px-5`; row `flex w-full items-center gap-3.5`.
* Meta line: `flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]`; separators `·`.
* Proactivity tag (if any): `rounded-full border border-[var(--tag-proactive-border)] bg-[var(--tag-proactive-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--tag-proactive-text)]`.
* Title: `mt-0.5 block truncate text-[15px] font-semibold leading-snug tracking-[-0.01em] text-[var(--text)]`.
* Collapse button: `grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--card-hover)] hover:text-[var(--text)]`, `ChevronDown` 16/1.5 rotating with spring `{stiffness:400, damping:30}`; aria `Collapse notification` / `Expand notification`.
* **Verb pill** (`mt-3 flex min-h-[44px] w-full items-center justify-between gap-3 rounded-full border border-[var(--border)] bg-[var(--verb-pill-secondary-bg)] p-[6px] pl-[6px] pr-4 shadow-[var(--shadow-rim)] backdrop-blur-md transition-all hover:border-[var(--border-strong)] hover:bg-[var(--verb-pill-secondary-hover-bg)]`):
  * verb button `inline-flex h-[32px] shrink-0 items-center justify-center rounded-full bg-[var(--verb-pill-bg)] px-3.5 text-[13px] font-semibold text-[var(--verb-pill-text)] shadow-sm transition-all hover:bg-[var(--verb-pill-hover-bg)] active:scale-95`
  * text `truncate text-[13px] font-medium leading-normal text-[var(--text)]` (defaults to title)
  * notch `⌝` `shrink-0 p-1 font-mono text-[16px] font-light leading-none text-[var(--text-muted)] transition-colors hover:text-[var(--text)]`, title/aria `Deep-link to action`.
* Body: `border-t border-[var(--border)] px-4 pb-4 pt-4 md:px-5`, revealed by height/opacity animation (§6).

### 3.4 `TaskCard`

* Motion wrapper: `layout`, `transformOrigin: 'top center'`; initial `{opacity:0, y:18, scale:0.96}` (reduced-motion: `{opacity:0}`), animate `{opacity:1,y:0,scale:1}`, exit `{opacity:0, scale:0.96, transition:{duration:0.2}}`, transition spring `{stiffness:480, damping:20, mass:0.9}` + `delay: index * 0.07` (reduced: `{duration:0.2}`).
* Avatar `<SourceAvatar size={36}>`.
* Meta: `{source.name} · {statusLabel} · {due}` where statusLabel = `Waiting on you` (awaiting_approval) | `Gentle reminder` (has due_at) | `For the record`; `due = relativeTime(due_at)` (`in 2h`, `overdue 40m`, `in 3d`; `''` when none). Source names: `Email`, `Calendar`, `Chat`, `Vigil` (alert/fallback).
* Summary paragraph (expanded): `text-[14px] leading-relaxed text-[var(--text-muted)]`.
* Run strip (after a `run` action, while not finished): `mt-4 rounded-[var(--r-inner)] border border-[var(--border)] px-3 py-2.5`; row `flex items-center gap-2 text-[13px] font-medium` with `Loader2` 14 `animate-spin text-[var(--text-muted)]`, status text `Starting` (queued) else `Running`, `Stop` button `ml-auto inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]` + `Square` 11/1.75; steps `mt-2 space-y-1.5`, li `flex items-center gap-2 text-[13px] text-[var(--text-muted)]` with dot `h-1.5 w-1.5 rounded-full bg-[color-mix(in_srgb,var(--text)_25%,transparent)]`, last 3 steps via `stepLabel(step)`.
* Finished: `mt-4 text-[13px] text-[var(--text-muted)]` = `Ran to completion.` or `That run failed.`
* Actions row `mt-4 flex flex-wrap items-center gap-2.5`:
  * primary `btn btn-primary`, icon `Check` 16/1.75 (blocking) else `ArrowUpRight` 16/1.5; label `{verb} · {label}` (`verb` semibold, ` · {label}` `opacity-75 font-normal`) or plain `label`.
  * up to 2 secondary `btn btn-ghost`, same label format.
  * trailing `ml-auto inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]` = `Discuss with Vigil` + `ArrowUpRight` 14/1.5 → chat seeded `Tell me about: {card.title}`.
  * Busy state: `busy = dismissCard.isPending || runAction.isPending` disables all; unknown actions disabled. Config-not-ready error copy: `The agent configuration is not ready yet. Try again in a moment.`

### 3.5 `SourceAvatar`

`size` px square circle: inline styles `width/height: size`, `borderRadius: 50%`, `display:inline-flex`, center, `flexShrink:0`, `color: var(--text)`, `background: color-mix(in srgb, var(--text) 10%, transparent)`, `border: 1px solid color-mix(in srgb, var(--text) 14%, transparent)`; icon at `round(size*0.5)` px, stroke 1.5. Map: email→`Mail`/`Email`, calendar→`CalendarDays`/`Calendar`, chat→`MessageCircle`/`Chat`, alert→`ShieldAlert`/`Vigil`; fallback `Bell`/`Vigil`.

---

## 4. Typography reference (per element)

| Element | Font token | Size | Weight | Tracking | Line-height |
|---|---|---|---|---|---|
| Brand `vigil` | `var(--font-serif)` | 22px | 500 | -0.02em | 1 (leading-none) |
| Brand `agent` | `var(--font-serif)` italic | 21px | 400 | -0.02em | 1 |
| Nav tab label | sans (default) | 12.5px → 13px sm | 500 | normal | — |
| Nav badge count | sans | 10.5px | 500 | tabular-nums | — |
| Search pill label / kbd | sans | 13px / 11px | 500 | normal | — |
| Avatar initials | sans | 12.5px | 600 | 0.02em | — |
| Home date kicker | sans | 11.5px | 500 | 0.08em, uppercase | — |
| Home greeting h1 | `var(--font-serif)` | 38px | 400 | -0.02em | 1.1 |
| Proactivity pill summary / verb | sans | 13.5px / 12.5px | 500 | normal | — |
| Section label (`Panels`, `Usage & Runtime`) | sans | 11.5px | 500 | 0.08em, uppercase | — |
| Section button (`Create a new panel`, `Settings`) | sans | 12px | 500 | normal | — |
| Card h2 (all cards) | sans | 16px | 600 | -0.015em | — |
| Card header right caption | sans | 12px | 500 | normal | — |
| Stat kicker | sans | 11.5px | 500 | normal | — |
| Stat value | sans + `tabular` | 24px | 600 | -0.02em | 1 (leading-none) |
| Stat caption | sans | 11.5px | 400 | normal | — |
| Bucket expanded kicker | sans | 11.5px | 600 | 0.06em, uppercase | — |
| Bucket row title / status / subtext | sans | 13px / 11px / 12px | 500 / 400 / 400 | normal | normal / normal / relaxed |
| Big metric (Usage, Provider) | `var(--font-serif)` + tabular | 38px | 400 | -0.02em | 1 |
| Metric suffix | sans + tabular | 13px | 500 | normal | — |
| Subcard value 14px | sans + tabular | 14px | 600 | normal | — |
| Subcard caption | sans | 11px–11.5px | 400 | normal | — |
| Config row | sans + tabular on value | 13px | 500 | normal | — |
| Footer text (12px) | sans | 12px | 400 (buttons 500) | normal | — |
| Notification meta | sans | 11px | 600 | 0.1em, uppercase | — |
| Notification title | sans | 15px | 600 | -0.01em | leading-snug (1.375) |
| Proactivity tag | sans | 10px | 600 | 0.06em, uppercase | — |
| Verb pill button / text | sans | 13px | 600 / 500 | normal | normal |
| Notch glyph `⌝` | `var(--font-mono)` | 16px | 300 | normal | 1 |
| Buttons `.btn` | sans | 14px | 600 | normal | 1 |
| Legacy BriefingHeader h1 | sans (no serif override) | clamp(2.3rem,5.5vw,3.75rem) | 600 | -0.03em | 1.04 |
| Legacy date kicker | sans | 12px | 500 | 0.18em, uppercase | — |

Global: body font `var(--font-sans)` = `Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`; serif = `Newsreader, Georgia, serif`; mono = `ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace`. `h1–h6` and `.tracking-heading` get `letter-spacing: var(--letter-spacing-heading)` = **-0.015em**. Utility `tabular` = `font-variant-numeric: tabular-nums`.

---

## 5. Surfaces (class → CSS var → radius / blur / border / shadow)

| Surface class | Background | Border | Radius | Blur | Shadow |
|---|---|---|---|---|---|
| `.hark-card` (all home cards, chrome dropdowns, rail cards, search pill) | `var(--hark-card-bg)` = rgba(21,23,28,.92) dark / rgba(255,255,255,.74) light | `1px solid var(--hark-card-border)` | from utility: `rounded-[26px]` (cards), `rounded-[18px]`/`[22px]` (menus), `rounded-full` (pills) | `blur(24px)` | `0 16px 40px rgba(9,12,20,0.16)` |
| `.chrome-pill` (nav bar, search pill, rail toggle, mobile switcher, create-panel, New panel) | `var(--chrome-pill-bg)` | `1px solid var(--chrome-pill-border)` | `rounded-full` | `blur(24px) saturate(150%)` | `var(--shadow), var(--shadow-rim)` |
| `.chrome-control` (defined, unused on home) | `var(--chrome-home-bg)` | `1px solid var(--chrome-control-border)` | — | — | `var(--shadow)` |
| `.card` (NotificationCard shell, legacy HomeView banners/skeletons) | `var(--card)` | `1px solid var(--border)` | `rounded-squircle-card` = `var(--r-card)` **28px** + `corner-shape: squircle` | `blur(30px) saturate(140%)` | `var(--shadow), var(--shadow-rim)`; hover bg → `var(--card-hover)` (transition 0.4s ease-spring) |
| inner stat/subcards | `var(--panel-inset-strong)` | none (selected stat: `ring-1 ring-[var(--border-strong)]`) | `rounded-[16px]` (subcards) / `rounded-[18px]` (stat buttons) | none | none |
| hover inset (ConfigRow, open menu options) | `var(--panel-inset)` | — | `rounded-[12px]` | — | — |
| bucket expanded panel | `var(--panel-inset-strong)` | `1px solid var(--border)` | `rounded-[18px]` | none | none |
| progress track | `color-mix(in srgb, var(--text) 10%, transparent)` | — | `rounded-full` (h-[6px]) | — | — |
| verb-pill secondary (NotificationCard) | `var(--verb-pill-secondary-bg)` | `1px solid var(--border)` → hover `var(--border-strong)` | `rounded-full`, `min-h-[44px]` | `backdrop-blur-md` | `var(--shadow-rim)` |
| solid verb/CTA fills | `var(--verb-pill-bg)` / `var(--btn-primary-bg)` / `var(--chrome-active-bg)` | transparent / `var(--border-strong)` (.btn-ghost) | `rounded-full` (pills) / 10px (.btn) / `var(--r-squircle-sm)` 18px (.verb-pill) | — | `shadow-sm` / `var(--shadow-rim)` |
| avatar (chrome) | `var(--avatar-bg)` | `1px solid var(--chrome-control-border)` | `rounded-full` 42px | — | `var(--shadow)` |
| SourceAvatar | `color-mix(in srgb, var(--text) 10%, transparent)` | `1px solid color-mix(in srgb, var(--text) 14%, transparent)` | 50% | — | — |
| top-fade scrim | gradient from `var(--bg-from)` | — | — | — | — |
| `.rail-card` (defined; rail actually uses `.hark-card`) | `var(--panel-bg)` | `1px solid var(--panel-border)` | 20px | `blur(22px) saturate(140%)` | `var(--shadow), var(--shadow-rim)` |
| `.scroll-soft` | — | — | — | — | thin scrollbar `color-mix(in srgb, var(--text) 18%, transparent)` |

Button system (`.btn`): `height:40px; border-radius:10px; padding:0 20px; font-size:14px; font-weight:600; line-height:1; gap:8px; border:1px solid transparent`; hover `scale(1.03)`, active `scale(0.96)`, disabled `opacity .6` + `pointer-events:none`. `.btn-primary` = `var(--btn-primary-bg)` / `var(--btn-primary-ink)`; `.btn-ghost` = transparent + `1px var(--border-strong)`, hover `color-mix(in srgb, var(--text) 6%, transparent)`.

Radii tokens: `--r-squircle-sm 18px`, `-md 20px`, `-lg 24px`, `-xl 28px`, `--r-inner 12px`, `--r-control 14px`, `--r-card 28px`.

---

## 6. Interactive, loading & empty states

| Surface | Loading | Error | Empty | Hover / active |
|---|---|---|---|---|
| Stat values (Today) | `—` until `useToday` resolves | n/a | value `0` with copy `Open personal items` / `No jobs queued` / `All clear` | `hover:bg-[var(--panel-inset)]`; open → `bg-[var(--panel-inset)] ring-1 ring-[var(--border-strong)]` + chevron rotate 180 |
| Expanded bucket list | panel hidden until data | — | bucket-specific sentence (§2.3) | row `hover:opacity-80` |
| Your panels | `Loading panels...` in inset block | `Panels are unavailable right now.` + `Retry` | `No panels yet. Ask Vigil to track something from chat.` | icon buttons hover bg `color-mix(text 8%)`; delete disabled `opacity-50` |
| Provider Context model | `Loading...` | — | token counts `-`, `- tok` | — |
| Provider progress | fill width 0 | — | — | fill `transition-all duration-300` |
| Today card skeleton (legacy) | `card rounded-squircle-card h-44/h-40 animate-pulse` | — | — | — |
| Query failure (legacy) | — | `Couldn't reach Vigil. {msg}` + `Retry` (spinning `RotateCw`) | — | — |
| Action failure (legacy) | — | banner with `Dismiss error` X | — | hover `color-mix(text 8%)` |
| HomeView empty | — | — | `You're all caught up.` / `Vigil is monitoring in the background.` | — |
| Cards (legacy) | pulse skeletons | banner | EmptyState | NotificationCard chevron/verb hovers |
| Tab nav | — | — | — | inactive `hover:text-[var(--text)]`; active pill slides (layout spring) |
| Tasks tab badge | `animate-pulse` amber dot | — | badge hidden when count 0 | — |
| Proactivity pill (For Vigil running) | `animate-pulse` dot | — | — | card `hover:border-[var(--border-strong)]` |

---

## 7. Animations (durations & springs)

| Where | Spec |
|---|---|
| Nav active-pill slide | `motion.span layoutId="hark-active-tab"`, spring `{type:'spring', stiffness:500, damping:35}` (`TAB_SPRING`); text color `transition-colors duration-200` |
| WidgetsRail sections | `slideIn`: initial `{opacity:0, y:12}` (reduced: `{opacity:0}`) → `{opacity:1, y:0}`, `transition {duration:0.4 (reduced 0.2), delay: 0.04 (Your panels) / 0.08 (Pinned), ease:'easeOut'}` |
| TaskCard entrance | spring `{stiffness:480, damping:20, mass:0.9}` + `delay: index*0.07`; initial `{opacity:0, y:18, scale:0.96}`, animate `{opacity:1,y:0,scale:1}`, exit `{opacity:0, scale:0.96}` over `0.2s`; `transformOrigin: top center`; reduced-motion → `{duration:0.2}` opacity only |
| NotificationCard expand | height/opacity `0 → auto`, `duration 0.28`, `ease [0.4,0,0.2,1]`; chevron rotate spring `{stiffness:400, damping:30}`; `layout="position"` on shell |
| Rise keyframe (`.animate-rise`) | `rise 0.6s linear(<custom overshoot curve>) both` — `opacity 0→1`, `translateY(12px)→0` (BriefingHeader, EmptyState) |
| `.btn` | `transform 0.45s var(--ease-spring)`, `background/color/opacity 0.3s`; hover `scale(1.03)`, active `scale(0.96)` |
| `.verb-pill` / `-secondary` | `transform 0.3s var(--ease-spring), background 0.2s`; hover `scale(1.02)`, active `scale(0.97)` |
| `.card` | `background 0.4s var(--ease-spring)` |
| Search modal | backdrop `opacity 0→1`; pill `{opacity, scale:0.95→1, y:-10→0}` spring `{stiffness:500, damping:35}` |
| Chrome controls | `transition-transform duration-200` hover `scale-105` / `scale-[1.02]`, active `scale-95` |
| Progress fills | `transition-all duration-300` |
| Status dots | `animate-pulse` (Tailwind default 2s ease-in-out infinite) |
| `--ease-spring` | CSS `linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 23.4%, 0.849 28%, 0.937 32.6%, 0.995 37.6%, 1.019 42.2%, 1.026 47.1%, 1.021 54%, 1.001 68.8%, 0.996 82.5%, 1)` — i.e. a spring with ~2.6% overshoot |
| Reduced motion | `@media (prefers-reduced-motion: reduce)`: all animations `0.01ms`, 1 iteration, transitions `0.01ms` |

---

## 8. Responsive classes that mark desktop-only pieces

Tailwind breakpoints: `sm 640px`, `md 768px`, `lg 1024px`, `xl 1280px`.

| Piece | Classes | Visible when |
|---|---|---|
| Left rail `HarkLeftRail` | wrapper `hidden md:block`; aside `… md:left-6 md:top-24 md:max-h-…`; clock `hidden md:block` | **≥768px AND chat tab only** |
| Rail toggle in chrome | `hidden … md:flex` | ≥768px, chat tab |
| Brand `vigil agent` | `hidden … sm:inline-flex` | ≥640px |
| Search label & ⌘K | `hidden sm:inline` (sr-only fallback below sm) | ≥640px (icon always) |
| Home container padding | `px-4 … sm:px-6 pt-24 … sm:pt-28` | pad grows at ≥640px |
| Two-column grid | `grid gap-6 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.92fr)] lg:items-start` | ≥1024px; below = single stacked column |
| `Panels` header label | `hidden … lg:inline` | ≥1024px |
| `Create a new panel` button | `hidden … lg:inline-flex` | ≥1024px |
| `Usage & Runtime` label | `max-lg:invisible` | ≥1024px (space reserved below) |
| Mobile view switcher | `relative mb-4 lg:hidden` | <1024px only |
| Column show/hide (mobile switcher) | sections carry `hidden` unless selected; `lg:block` restores | <1024px: one section at a time |
| Stat/subcard grids | `sm:grid-cols-3` | ≥640px: 3 across, else stacked |
| Card padding | `p-5 sm:p-6` | 24px ≥640px |
| Chrome padding/gaps | `gap-2 px-4 py-4 sm:gap-3 sm:px-6 sm:py-5` | grows ≥640px |
| Tab padding/size | `px-3.5 text-[12.5px] sm:px-5 sm:text-[13px]` | grows ≥640px |
| NotificationCard padding | `px-4 py-3.5 md:px-5` | 20px ≥768px |
| Legacy HomeView | `max-w-5xl px-6 pb-36 md:pb-24 md:pl-24`; grid `lg:grid-cols-[minmax(0,1fr)_300px]`; rail `lg:sticky lg:top-8` | rail column ≥1024px; left pad clears rail ≥768px |

---

## 9. Complete copy strings (home screen)

**Chrome:** `vigil` `agent` · tabs `Home` `Chat` `Tasks` · `Search` `⌘K` · rail labels `Panels` `Clock` `Hidden` · aria `Profile and settings`, `Primary navigation`, `Change side panel. Current view: …`.
**Search modal:** placeholder `Search conversations, memory, or commands...`, close aria `Close search` / `Close`, shortcut ⌘K / Esc.
**Greeting:** kicker `{WEEKDAY, MON D}` (+ ` · {DEVICE}`); h1 `{Late night|Good morning|Good afternoon|Good evening}{, FirstName}`.
**Section headers:** `Panels`, `Create a new panel`, `Usage & Runtime`, `Settings`.
**Cards:** `Your panels` · `Pinned` · `Today` + `Open Tasks` · `Memory & Compaction` + `30d half-life · Local ONNX` · `Usage & Model Spend` + `Run Budget` · `Provider Context` + `{model}` · `Active Configs` + `Configure`.
**Stats:** `For You`, `For Vigil`, `Blockers`; captions as in §2.3; expanded kickers `For You · {n} Open`, `For Vigil · {n} Jobs`, `Blockers · {n}`; `Open in Tasks →`; empties `No open tasks in your personal queue right now.`, `No autonomous background jobs scheduled yet.`, `No stalled approvals, failed tasks, or unhealthy pollers.`; `Recommended move`, `You`, `Vigil`, `Dismiss`, `No extra detail on this suggestion.`, hints `Suggested for Vigil` / `Suggested for you`.
**Memory card:** `Rolling Window`/`8 turns`/`Verbatim retention`, `Vector Index`/`384d`/`int8 quantized`, `Indexed Chunks`/`{n}`/`Synced to PostgreSQL`, `Embedder: bge-small-en-v1.5`, `Inspect Memory`.
**Usage card:** `${x.xx}` / `/ ${y.yy} monthly cap`, `Monthly Cap` → `${y.yy} / mo`, `Run Limits` → `Main {n} · Sub {n}`.
**Provider card:** `/ {n} tokens ({p}%)`, `System & Memory` → `{n} tok` / `SOUL, USER & skills`, `Tool Schemas` → `{n} tok` / `{n} tools declared`, `Session History` → `{n} tok` / `{n} turns{ + summary}`, `Compacts at {p}% ({n} tok)`, `Last provider call: {n} tok`, `{n} tok est.`, loading `Loading...`, `Active tools`, `Active thread`, `- tok`.
**Configs:** labels & values in §2.7; `Enabled`, `Isolated`, `auto`, `{n} connected`, `bge-small-en-v1.5`, `balanced`.
**Panels states:** `Loading panels...`, `Panels are unavailable right now.`, `Retry`, `No panels yet. Ask Vigil to track something from chat.`
**Empty briefing suggestions (chat tab):** `What needs me today?`, `Draft a reply to the last email`, `Summarise the open work`, `How can I help?`, `Ask below, or tap a verb to open a prepared conversation.`
**Legacy HomeView:** `Gathering your briefing...`, `One thing is waiting for you below.`, `{n} things are waiting for you below.`, `Nothing needs you right now.`, `You're all caught up.`, `Vigil is monitoring in the background.`, `Couldn't reach Vigil. …`, `Retry`; TaskCard: `Waiting on you`, `Gentle reminder`, `For the record`, `Starting`, `Running`, `Stop`, `Ran to completion.`, `That run failed.`, `Discuss with Vigil`, `The agent configuration is not ready yet. Try again in a moment.`

---

## 10. CSS variables consumed (with dark / light values)

Required files = `DesktopHomeView.tsx`, `home/{HomeView,BriefingHeader,TaskCard,WidgetsRail}.tsx`, `ui/NotificationCard.tsx`, `ui/SourceAvatar.tsx`. Shell files listed after.

| Variable | Consumed by (element) | Dark (`:root`/`[data-theme=dark]`) | Light (`[data-theme=light]`) |
|---|---|---|---|
| `--text` | nearly every text node, dots, color-mix fills | `#F5F7FA` | `#141517` |
| `--text-secondary` | RecommendationRow rationale | `#C6CDD8` | `#3B424E` |
| `--text-muted` | all kickers/captions/labels | `#9CA6BA` | `#515B6B` |
| `--font-serif` | greeting h1, big metric values (DesktopHomeView) | `Newsreader, Georgia, serif` | same |
| `--letter-spacing-heading` (via `tracking-heading`) | legacy EmptyState h2 | `-0.015em` | same |
| `--border` | card dividers, expanded panel, verb pill, urgency-free shells | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.84)` |
| `--border-strong` | selected stat ring, btn-ghost, pill hover border | `rgba(255,255,255,0.20)` | `rgba(20,21,23,0.18)` |
| `--card` (`.card`) | NotificationCard shell, legacy banners/skeletons | `rgba(21,23,28,0.92)` | `rgba(255,255,255,0.74)` |
| `--card-hover` | NotificationCard chevron hover | `rgba(31,35,42,0.95)` | `rgba(255,255,255,0.88)` |
| `--shadow` | `.card`, `.chrome-pill`, avatar | `0 20px 50px rgba(9,12,20,.55), 0 4px 14px rgba(9,12,20,.40)` | `0 20px 50px rgba(20,21,23,.06), 0 4px 14px rgba(20,21,23,.03)` |
| `--shadow-rim` | `.card`, `.chrome-pill`, verb pill | `inset 0 1px 0 0 rgba(255,255,255,0.09)` | `inset 0 1px 0 0 rgba(255,255,255,0.9)` |
| `--panel-inset` | hover states (ConfigRow, stat hover, menus) | `rgba(255,255,255,0.055)` | `rgba(255,255,255,0.56)` |
| `--panel-inset-strong` | all inner subcards, bucket panel, panels list items | `rgba(255,255,255,0.09)` | `rgba(255,255,255,0.78)` |
| `--surface-solid` | mobile switcher menu bg, RecommendationRow `You` button | `#15171C` | `#FFFFFF` |
| `--signal-vermilion` | Blockers value, spend/context bar fills | `#E5532D` | `#E5532D` |
| `--signal-emerald` | ok status dots (configs, bucket rows) | `#16A34A` | `#16A34A` |
| `--signal-amber` | running dots/bars | `#D97706` | `#D97706` |
| `--r-inner` | TaskCard run strip radius | `12px` | `12px` |
| `--r-card` (`.rounded-squircle-card`) | NotificationCard shell | `28px` | `28px` |
| `--hark-card-bg` / `--hark-card-border` (`.hark-card`) | every DesktopHomeView card, dropdowns, proactivity pill | `rgba(21,23,28,0.92)` / `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.74)` / `rgba(255,255,255,0.84)` |
| `--hark-card-fg` | search-modal close button (shell file) | `#F5F7FA` | `#141517` |
| `--chrome-pill-bg` / `--chrome-pill-border` (`.chrome-pill`) | nav bar, search pill, mobile switcher, create/new panel buttons | `rgba(24,30,44,0.56)` / `rgba(255,255,255,0.12)` | `rgba(255,255,255,0.54)` / `rgba(255,255,255,0.68)` |
| `--chrome-active-bg` / `--chrome-active-ink` | active tab pill, proactivity verb button, Vigil rec button | `#FFFFFF` / `#141517` | `#141517` / `#FFFFFF` |
| `--chrome-inactive` | inactive tab labels | `rgba(255,255,255,0.55)` | `#515B6B` |
| `--chrome-control-border` | avatar ring | `rgba(255,255,255,0.18)` | `rgba(255,255,255,0.80)` |
| `--avatar-bg` / `--avatar-fg` | chrome avatar disc | `#141517` / `#FFFFFF` | `#141517` / `#FFFFFF` |
| `--tag-proactive-bg/-text/-border` | NotificationCard proactivity tag | `rgba(255,255,255,0.08)` / `#e5e5e5` / `rgba(255,255,255,0.18)` | `rgba(0,0,0,0.05)` / `#262626` / `rgba(0,0,0,0.14)` |
| `--urgency-critical` | NotificationCard rail (critical) | `#E5532D` | `#E5532D` |
| `--urgency-high` | rail (high) | `#E5532D` | `#E5532D` |
| `--urgency-medium` | rail (medium) | `#9CA6BA` | `#646E7D` |
| `--urgency-low` | rail (low) | `#646E7D` | `#9CA6BA` |
| `--verb-pill-bg/-text/-hover-bg` | NotificationCard verb button | `#FFFFFF` / `#141517` / `#F5F5F7` | `#141517` / `#FFFFFF` / `#25282e` |
| `--verb-pill-secondary-bg` / `-hover-bg` | verb pill container | `rgba(255,255,255,0.08)` / `rgba(255,255,255,0.14)` | `rgba(20,21,23,0.05)` / `rgba(20,21,23,0.09)` |
| `--bg-from` (top-fade, shell) | chrome scrim gradient | `#212A40` | `#6991BB` |
| `--panel-bg` / `--panel-border` | `.rail-card` (defined; rail uses `.hark-card`) | `rgba(24,30,44,0.56)` / `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.50)` / `rgba(255,255,255,0.68)` |
| `--ease-spring` | `.btn`, `.card`, body transitions | custom `linear(...)` overshoot curve | same |

Inline `color-mix` expressions used instead of named vars (replicate literally in RN): `var(--text)` at **10%** (progress track, SourceAvatar bg), **14%** (SourceAvatar border), **8%** (icon-button hover), **25%** (run-step dots), **45%** (compaction threshold marker), **6%** (`.btn-ghost/quiet` hover).

Default theme in `web/index.html`: `<html lang="en" data-theme="dark">` (dark is the shipped look).
