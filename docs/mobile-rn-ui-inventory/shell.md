# VIGIL web UI inventory — build spec for the React Native app

Read-only inventory of the VIGIL web client shell, workspaces, landing and pair screens.
Repo: `~/projects/virgil-agent` (HEAD ~2621bd0). All paths below are relative to
`/root/projects/virgil-agent/web/src/` unless stated. Values are the literal Tailwind
classes / inline styles found in source — treat them as exact.

Files inventoried (17):

| File | Lines | Mounted where |
|---|---|---|
| `components/hark/HarkUnifiedApp.tsx` | 520 | `routes/HomeRoute.tsx` and `routes/ChatRoute.tsx` (both render `<HarkUnifiedApp/>`) at `/agent`, `/agent/chat`, `/agent/chat/:sessionId` |
| `components/hark/HarkTopChrome.tsx` | 163 | inside HarkUnifiedApp (header) |
| `components/hark/HarkLeftRail.tsx` | 446 | inside HarkUnifiedApp, chat tab, wrapped `hidden md:block` |
| `components/hark/HarkProactivityPill.tsx` | 44 | chat empty briefing, home view |
| `components/hark/HarkProfileSheet.tsx` | 114 | **orphaned** — exported, no importer in `web/src` |
| `components/hark/HarkSearchModal.tsx` | 92 | inside HarkUnifiedApp (⌘K / Search) |
| `components/hark/HarkLiveBrowserCard.tsx` | 106 | **orphaned** — chat uses `components/chat/LiveBrowserCard` instead |
| `components/hark/RecommendationRow.tsx` | 112 | `TasksWorkspaceView`, `DesktopHomeView` |
| `components/hark/TasksWorkspaceView.tsx` | 958 | HarkUnifiedApp `tasks` tab (any non-home/chat tab falls through to it) |
| `components/hark/ProjectsWorkspaceView.tsx` | 512 | **orphaned** — exported, no importer (project stream currently lives in the chat tab via `activeProjectId`) |
| `components/hark/HarkEmailCard.tsx` | 389 | `components/chat/InlineApprovalCard.tsx`, `components/chat/ThinkingCapsule.tsx` |
| `components/layout/AmbientBackground.tsx` | 63 | `App.tsx` — rendered once, unauthenticated routes too |
| `components/layout/FloatingDock.tsx` | 78 | **orphaned** — exported, no importer (superseded by HarkTopChrome tabs) |
| `components/layout/HeaderBrand.tsx` | 23 | **orphaned** — exported, no importer (superseded by the chrome wordmark) |
| `routes/LandingRoute.tsx` | 508 | `/landing` (note: `/` redirects to `/agent` when authed, `/pair` when not) |
| `routes/PairRoute.tsx` | 140 | `/pair` |
| `components/landing/HeroMockup.tsx` | 209 | inside LandingRoute hero |

Tokens live in `styles/tokens.css` (735 lines): `@theme` fonts + radii + keyframes, then
`:root,[data-theme='dark']` and `[data-theme='light']` palettes, then component classes.

---

## 1. Global canvas, theme and reusable class recipes

**Body background (tokens.css `body`)** — 4 stacked layers, `background-attachment: fixed`,
`transition: background 0.5s var(--ease-spring), color 0.4s`:

```
radial-gradient(ellipse 90% 45% at 18% 8%, color-mix(in srgb, var(--bg-from) 100%, transparent) 0%, transparent 70%),
radial-gradient(ellipse 85% 50% at 82% 62%, var(--cloud-1) 0%, var(--cloud-2) 48%, transparent 78%),
radial-gradient(ellipse 90% 45% at 24% 88%, color-mix(in srgb, var(--bg-to) 65%, transparent) 0%, transparent 70%),
linear-gradient(180deg, var(--bg-from) 0%, var(--bg-mid) 36%, var(--bg-to) 76%, var(--bg-to) 100%)
```
`font-family: var(--font-sans)`, `color: var(--text)`, `-webkit-font-smoothing: antialiased`,
`text-rendering: optimizeLegibility`.

**Theme** — `<html data-theme="light|dark">` set before first paint (inline bootstrap in
`index.html`); `:root` defaults to dark. Dark `--bg-from/mid/to` = `#212A40 / #455477 / #455477`;
light = `#6991BB / #9BB8D8 / #CFDCEB`. Background tokens: dark `--bg: #15171C`, light `--bg: #E8EEF5`.

**Class recipes the RN port must reproduce** (tokens.css):

| Class | Recipe |
|---|---|
| `.hark-card` | bg `var(--hark-card-bg)`; border `1px solid var(--hark-card-border)`; shadow `0 16px 40px rgba(9,12,20,0.16)`; backdrop-blur `24px` |
| `.chrome-pill` | bg `var(--chrome-pill-bg)`; border `1px solid var(--chrome-pill-border)`; shadow `var(--shadow), var(--shadow-rim)`; blur `24px saturate(150%)` |
| `.card` | bg `var(--card)`; border `1px solid var(--border)`; shadow `var(--shadow), var(--shadow-rim)`; blur `30px saturate(140%)`; hover bg `var(--card-hover)`; `transition background 0.4s var(--ease-spring)` |
| `.glass` (FloatingDock) | bg `var(--glass)`; blur `40px saturate(140%)`; border `1px solid color-mix(in srgb, var(--text) 10%, transparent)`; shadow `var(--shadow)` |
| `.top-fade` | `linear-gradient(to bottom, var(--bg-from) 0%, var(--bg-from) 34%, color-mix(in srgb, var(--bg-from) 58%, transparent) 64%, transparent 100%)` |
| `.squircle-control` | `border-radius: 10px; corner-shape: squircle` |
| `.squircle-row` | `border-radius: var(--r-squircle-sm)` = `18px`; `corner-shape: squircle` |
| `.scroll-soft` | `scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--text) 18%, transparent) transparent` |
| `.tabular` | `font-variant-numeric: tabular-nums` (utility `@utility tabular`) |
| `.tracking-heading` | `letter-spacing: var(--letter-spacing-heading)` = `-0.015em` (applied to all `h1..h6`) |
| `--r-squircle-*` | sm 18 / md 20 / lg 24 / xl 28 / `--r-inner` 12 / `--r-control` 14 / `--r-card` 28 px |
| `--ease-spring` | `linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 23.4%, 0.849 28%, 0.937 32.6%, 0.995 37.6%, 1.019 42.2%, 1.026 47.1%, 1.021 54%, 1.001 68.8%, 0.996 82.5%, 1)` |

Breakpoints: `sm` = 640px, `md` = 768px, `lg` = 1024px. Spacing unit = 0.25rem (so
`h-13` = 52px, `pb-44` = 176px, `pt-28` = 112px, …).

**Ambient background is global**: `App.tsx` renders `<AmbientBackground/>` above the router,
so every screen (landing, pair, agent shell) sits on the same canvas.

---

## 2. Ambient background construction (`components/layout/AmbientBackground.tsx`)

Root: `<div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none">`
— full-viewport, non-interactive, behind everything (`-z-10`).

Five layers:

1. **Upper-left cloud**: `animate-drift absolute -left-[15%] -top-[25%] h-[85vh] w-[85vw] rounded-full blur-[100px] transition-colors duration-700`,
   background inline: `radial-gradient(circle at 40% 40%, var(--cloud-1), transparent 70%)`.
2. **Center cloud**: `animate-drift absolute left-[20%] top-[15%] h-[75vh] w-[75vw] rounded-full blur-[120px] transition-colors duration-700`,
   `radial-gradient(circle at 50% 50%, var(--cloud-2), transparent 65%)`, `animationDelay: '-5s'`.
3. **Lower-right cloud**: `animate-drift absolute -right-[15%] -bottom-[20%] h-[80vh] w-[80vw] rounded-full blur-[110px] transition-colors duration-700`,
   `radial-gradient(circle at 60% 60%, var(--cloud-3), transparent 65%)`, `animationDelay: '-10s'`.
4. **Depth overlay**: `absolute inset-0 opacity-40 mix-blend-soft-light`,
   `radial-gradient(ellipse at 50% 50%, transparent 40%, var(--horizon) 100%)`.
5. **Grain**: `absolute inset-0` with `backgroundImage: GRAIN`, `opacity: 'var(--grain-opacity)'`,
   `mixBlendMode: 'overlay'`. GRAIN is an inline SVG data-URI:
   `width='220' height='220'`, `<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter>` on a `100%×100%` rect.

**Driving CSS variables**: `--cloud-1`, `--cloud-2`, `--cloud-3`, `--horizon`, `--grain-opacity`
(plus `--bg-from/--bg-mid/--bg-to` for the body gradient and `.top-fade`).

Values — dark: cloud-1 `rgba(255,255,255,0.10)`, cloud-2 `rgba(255,255,255,0.05)`,
cloud-3 `rgba(255,255,255,0.07)`, horizon `rgba(9,12,20,0.72)`, grain-opacity `0.04`.
Light: cloud-1 `rgba(255,255,255,0.94)`, cloud-2 `rgba(238,243,249,0.62)`,
cloud-3 `rgba(255,255,255,0.78)`, horizon `rgba(20,21,23,0.10)`, grain-opacity `0.025`.

Motion: `--animate-drift: drift 18s ease-in-out infinite`; keyframes `drift` =
`0%,100% { transform: translate3d(0,0,0) scale(1) } 50% { transform: translate3d(2%,-3%,0) scale(1.06) }`.
Cloud divs have `transition-colors duration-700` so theme flips tween.

RN notes: three radial-gradient blobs need blur — Expo `BlurView` won't give `blur-[100px]`;
practical match is pre-blurred radial gradients (no live blur) + a 220×220 tiled noise PNG at
opacity 0.04 (dark) / 0.025 (light) with overlay blend, or an `expo-blur` over a static
gradient image. Grain must tile seamlessly (`stitchTiles='stitch'`).

---

## 3. Shell (`HarkUnifiedApp` + `HarkTopChrome` + `HarkLeftRail`)

### 3.1 Root layout & scroll model

```
<div className="relative h-dvh w-full overflow-hidden">
  <HarkTopChrome …/>                                   // fixed header
  {chat && <div className="hidden md:block"><HarkLeftRail mode={leftRailMode}/></div>}
  <div aria-hidden className="top-fade pointer-events-none fixed inset-x-0 top-0 z-20 h-32" />
  <main id="main" className="scroll-soft h-dvh overflow-y-auto overscroll-contain" onScroll=…>
    …tab body…
  </main>
  …jump button (chat)…, …composer dock (chat)…, <HarkSearchModal …/>
</div>
```

* Header `z-40`, top fade `z-20 h-32` (52px of solid `--bg-from` then fade), rail `z-30`,
  jump/composer `z-40`, modals `z-50`.
* `STICK_THRESHOLD = 120` px — auto-stick to bottom when remaining gap < 120.
* Jump-to-latest button appears when `scrollHeight - top - clientHeight > 240`.
* Entering chat / switching session force-scrolls to bottom (rAF double jump).
* `ResizeObserver` on the first child keeps the view pinned while streaming.
* ⌘K / Ctrl+K toggles the search modal (`window.addEventListener('keydown')`).
* Left-rail mode state: `'widgets' | 'clock' | 'collapsed'`, initial `'widgets'` if
  `matchMedia('(min-width: 768px)')` else `'collapsed'`. Cycle (top-left button, chat tab only):
  desktop `widgets → clock → collapsed → widgets`; mobile `collapsed ⇄ widgets`.

### 3.2 Top chrome (`HarkTopChrome`)

```
<header className="pointer-events-none fixed inset-x-0 top-0 z-40 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6 sm:py-5">
```
Three slots: left cluster, centered nav pill, right cluster. Each cluster
`pointer-events-auto`.

**Left cluster** — `flex items-center gap-3`:
* Rail toggle button (only when `showRailToggle` = chat tab): `chrome-pill hidden h-10 w-10
  items-center justify-center rounded-full text-[var(--text)] transition-transform
  duration-200 hover:scale-105 active:scale-95 md:flex`; icon `PanelLeft size=16 strokeWidth=1.75`.
  `aria-label`/`title` = `Side panel: Panels | Clock | Hidden` (RAIL_LABEL map: widgets→"Panels",
  clock→"Clock", collapsed→"Hidden").
* Brand wordmark (click → home tab): `hidden items-baseline gap-1 text-left transition-opacity
  hover:opacity-80 sm:inline-flex`, `style={{ fontFamily: 'var(--font-serif)' }}`;
  `<span class="text-[22px] font-medium leading-none tracking-[-0.02em] text-[var(--text)]">vigil</span>`
  + `<span class="text-[21px] font-normal italic leading-none tracking-[-0.02em] text-[var(--text-muted)]">agent</span>`.

**Center nav** — `chrome-pill flex h-[44px] items-center rounded-full p-1`, `aria-label="Primary navigation"`.
Tabs `HarkNavTab = 'home' | 'chat' | 'tasks'` with labels **Home / Chat / Tasks**.
Per tab: `relative z-10 flex h-9 items-center rounded-full px-3.5 text-[12.5px] font-medium
transition-colors duration-200 sm:px-5 sm:text-[13px]`.
Active indicator: `<motion.span layoutId="hark-active-tab" transition={{type:'spring',
stiffness:500, damping:35}} className="absolute inset-0 rounded-full bg-[var(--chrome-active-bg)] shadow-sm" />`.
Label ink: active `text-[var(--chrome-active-ink)]`, inactive
`text-[var(--chrome-inactive)] transition-colors hover:text-[var(--text)]`.
**Tasks badge**: when tab is tasks and `activeBackgroundCount > 0` —
`inline-flex items-center gap-1 text-[10.5px] font-medium`, pulsing dot
`h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber)]`, count in
`tabular-nums opacity-80`, `title` = `` `${n} background job${n===1?'':'s'} running` ``.
`activeBackgroundCount` = tasks with `assignee==='vigil'` and status
`in_progress | awaiting_approval`.

**Right cluster** — `flex items-center justify-end gap-2 sm:gap-2.5`:
* Search: `chrome-pill flex h-[42px] items-center gap-2 rounded-full px-3 text-[13px]
  font-medium text-[var(--text)] transition-transform duration-200 hover:scale-[1.02]
  active:scale-95 sm:px-4`; `Search` icon `size=14 strokeWidth=1.75`
  `text-[var(--text-muted)]`; label `<span class="hidden sm:inline">Search</span>`;
  kbd `<kbd class="hidden rounded bg-transparent font-sans text-[11px] font-medium
  text-[var(--text-muted)] sm:inline">⌘K</kbd>`; mobile-only accessible label
  `<span class="sr-only sm:hidden">Search</span>`.
* Profile avatar (only when `onProfileClick`): `flex h-[42px] w-[42px] items-center
  justify-center overflow-hidden rounded-full border border-[var(--chrome-control-border)]
  bg-[var(--avatar-bg)] text-[12.5px] font-semibold tracking-[0.02em] text-[var(--avatar-fg)]
  shadow-[var(--shadow)] transition-transform duration-200 hover:scale-105 active:scale-95`;
  content = `initialsFor(user_display_name)` (first letters of first two words, uppercased,
  else first two chars) or `UserRound size=16 strokeWidth=1.6`. `aria-label="Profile and settings"`.
  In HarkUnifiedApp the click **navigates to `/agent/settings`** (the profile sheet component is unused).

### 3.3 Left rail (`HarkLeftRail`) — desktop only, chat tab only

Wrapper in HarkUnifiedApp: `hidden md:block` → never renders below 768px.

**Mode `collapsed`**: returns `null`.

**Mode `clock`** — `<aside aria-label="Current time" className="fixed left-6 top-24 z-30 hidden select-none md:block">`;
text block `text-[36px] font-light leading-[1.14] tracking-[-0.03em] text-[var(--text)]`, three lines:
weekday short (`toLocaleDateString(undefined,{weekday:'short'})`), `month short + day numeric`,
then `mt-1 font-normal tabular` time `hour:'numeric', minute:'2-digit', hour12:true`.
Clock ticks every 30 000 ms.

**Mode `widgets`** — `<aside aria-label="Vigil panels" className="scroll-soft fixed left-4
top-[76px] z-30 flex max-h-[calc(100dvh-11rem)] w-[300px] max-w-[calc(100vw-2rem)] flex-col
gap-3 overflow-y-auto pb-2 pr-1 md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]">`.
→ **Fixed 300px column**, its own scroll, gap-3 (12px).

Header row (`px-1.5`, `flex items-center justify-between`): label
`text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]` = **"Your Panels"**,
plus status dot `h-1.5 w-1.5 rounded-full bg-[var(--text)]`.

Panel selection persisted in `localStorage` key `vigil.rail.panels`;
defaults `['today','usage','agenda']`; all four `today, usage, agenda, waiting`.
Labels: today→**Today**, usage→**Usage**, agenda→**Calendar**, waiting→**Needs you**.

Panels (each `hark-card cursor-pointer rounded-[26px] p-4 transition-transform hover:scale-[1.005]`,
click-through navigation noted):

1. **Today** (→ `/agent`): `PanelHeader` title = `weekday short, month short, day numeric` with
   trailing dot (`h-1.5 w-1.5 bg-[var(--text)]`); header title class
   `truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text)]`.
   Body: `mt-2.5 flex items-baseline justify-between rounded-[16px] bg-[var(--panel-inset-strong)]
   px-3.5 py-3`; left time `text-[22px] font-semibold leading-none tracking-[-0.03em] tabular
   text-[var(--text)]`; right `text-[12px] font-medium text-[var(--text-muted)]` =
   `` `${waitingCount} waiting` `` or `` `${accountCount} synced` ``.
2. **Usage** (→ `/agent/settings/usage`): row `flex items-center justify-between gap-2 text-[12.5px]`;
   left device name `truncate font-semibold text-[var(--text)]` (fallback `'vigil-host'`);
   right `$${dailyCap} / $${monthlyCap}` `shrink-0 font-semibold tabular text-[var(--signal-vermilion)]`
   (defaults `max_cost_usd_per_run = 0.5`, `spending_cap_usd_monthly = 15`).
   Meter `mt-2.5 h-[5px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text)_10%,transparent)]`,
   fill `h-full rounded-full transition-all duration-300`, inline
   `width: capPct%`, `background: var(--signal-vermilion)`, where
   `capPct = min(100, max(10, round(daily/monthly * 100 * 6)))`.
   Footer `mt-2.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]`:
   `{max_steps_per_run} steps / run` and `{docker_memory_limit}`.
3. **Calendar / agenda** (shown only if calendar cards with `due_at` exist): `PanelHeader title="Calendar" dot`;
   `ul mt-2.5 space-y-1.5`; row button `flex w-full items-center justify-between gap-2
   rounded-[14px] bg-[var(--panel-inset-strong)] px-3 py-2 text-left hover:bg-[var(--card-hover)]`;
   title `truncate text-[12px] font-medium text-[var(--text)]`; right relative time
   `shrink-0 text-[11px] text-[var(--text-muted)]`. Max 2 items.
4. **Needs you / waiting** (max 3 non-`seen` active cards): `PanelHeader title="Needs you"`
   with trailing count `text-[11px] font-semibold tabular text-[var(--text-muted)]` + dot;
   rows are `ProactivityRow` (see §5.1), gap `space-y-1.5`.
5. **Custom widgets** (from `useWidgets`): each in `hark-card rounded-[26px] p-4`, header
   trailing buttons `rounded-full p-1 text-[var(--text-muted)]` — ask (`MessageSquarePlus 13/1.7`,
   `aria-label="Ask Vigil about {title}"`) and remove (`X 13/1.7`).
6. **New panel button**: `chrome-pill flex h-11 w-full items-center justify-center gap-2
   rounded-full px-4 text-[13px] font-medium text-[var(--text)] transition-transform
   duration-200 hover:scale-[1.01] active:scale-[0.99]`, `Plus size=14 strokeWidth=1.75`,
   label **"New panel"**.
7. **Panel menu** (opens above the button): `hark-card absolute bottom-full left-0 right-0
   z-40 mb-2 overflow-hidden rounded-[22px] p-1.5`, `role="menu"`, `aria-label="Choose side panels"`.
   Item 1: `flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-[12.5px]
   font-medium text-[var(--text-secondary)]`, `Sparkles 14/1.6`, **"Track something new"**.
   Divider `mx-2 my-1 border-t border-[var(--border)]`.
   Checkbox items: `rounded-[14px] px-3 py-2 text-[12.5px] text-[var(--text-secondary)]`,
   checked → `Check size=13 strokeWidth=2 text-[var(--text)]`, unchecked → placeholder `h-3 w-3`.
   Footer `mt-1 flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5
   text-[10.5px] text-[var(--text-muted)]`: left `LayoutGrid 11/1.6` + **"Saved locally"**,
   right button **"Done"** (`font-medium text-[var(--text)]`).

### 3.4 Workspace / tab switching

* Three top-chrome tabs: **Home**, **Chat**, **Tasks** (`HarkNavTab`). Initial tab: router
  `location.state.tab`, else `chat` when `sessionId` param or path starts `/agent/chat`,
  else `home`. Route changes re-sync the tab.
* Home body → `DesktopHomeView` (out of this inventory's file list; receives `onCard`,
  `onCardVerb`, `onCreatePanel`, `onOpenTasks`).
* Chat body → transcript (§3.5).
* Anything else → `TasksWorkspaceView` with `onSwitchToChat`.
* **Project/workspace scope in chat**: `activeProjectId` state; when set, a chip renders above
  the composer: `inline-flex items-center gap-2 rounded-full border border-[var(--border)]
  bg-[var(--panel-bg)] px-3 py-1 text-[11.5px] text-[var(--text)] shadow-[var(--shadow)]
  backdrop-blur-md`, `FolderKanban size=12 text-[var(--text-muted)]`, copy
  `Workspace: <strong>{name}</strong>`, clear `X size=12` button
  (`aria-label="Clear active project workspace"`).
* `ProjectsWorkspaceView` (orphaned) exposes the fuller workspace picker — spec in §4.2.

### 3.5 Chat tab geometry

```
<div className={railOpen ? 'md:pl-[324px] md:pr-6' : ''}>
  <div className="mx-auto w-full max-w-[760px] px-4 pb-44 pt-28 sm:px-6 sm:pt-32">
    <div className="space-y-4"> …MessageStream… </div>
  </div>
</div>
```
* **Content column: `max-w-[760px]` centered**; padding `px-4` (16px) → `sm:px-6` (24px);
  top padding `pt-28` (112px) → `sm:pt-32` (128px); bottom `pb-44` (176px) to clear composer.
* With rail open (md+): whole main gets `md:pl-[324px] md:pr-6` (300px rail + 24px gutter).
* `railOpen = activeTab === 'chat' && leftRailMode !== 'collapsed'`.
* Load-earlier button (only when ≥100 messages and `hasMore`), centered:
  `rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 text-[12px]
  font-medium text-[var(--text-muted)] hover:border-[var(--border-strong)]
  hover:text-[var(--text)] disabled:opacity-50`; copy **"Load earlier messages"** /
  **"Loading earlier turns..."**.
* Streaming tail: `w-full min-w-0 space-y-2` containing `ThinkingCapsule` and optionally the
  chat `LiveBrowserCard`.

**Jump-to-bottom button** (chat, visible when gap > 240):
`fixed bottom-28 z-40 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full
border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--text)] shadow-md
transition-transform hover:scale-105 active:scale-95 sm:bottom-32` +
(`railOpen ? 'left-1/2 md:left-[calc(50%+150px)]' : 'left-1/2'`) + `-translate-x-1/2`;
icon `ArrowDown size=16 strokeWidth=1.8`; `aria-label="Scroll to latest message"`.

**Composer dock** (chat):
```
pointer-events-none fixed bottom-4 z-40 flex flex-col items-center px-4 sm:bottom-6
  + (railOpen ? 'left-0 right-0 md:left-[324px] md:right-6' : 'inset-x-0')
```
Inner `pointer-events-auto w-full max-w-[740px]` → optional workspace chip (§3.4),
`SubagentTray`, then `flex items-center gap-2.5` wrapping `InputPill`
(props: `onSend`, `onSteer(text,'urgent')`, `onStop`, `streaming`, `seed`, `onSeedConsumed`).

**Error banner**: `pointer-events-auto mb-2 flex w-full max-w-[740px] items-start
justify-between gap-3 rounded-[18px] border border-[var(--tag-urgent-border)]
bg-[var(--tag-urgent-bg)] px-4 py-2.5 text-[12.5px] leading-snug text-[var(--signal-vermilion)]
backdrop-blur-md`, `role="alert"`; `AlertCircle size=15 strokeWidth=1.75`; message in
`[overflow-wrap:anywhere]`; **"Retry"** button `font-semibold underline underline-offset-2`;
dismiss `X size=13 strokeWidth=1.8` in `h-5 w-5` with hover bg
`color-mix(in srgb,var(--text)_10%,transparent)`.

### 3.6 Chat empty state — `EmptyBriefing` (inside HarkUnifiedApp)

* Date line: `pb-6 pt-6` wrapper; `text-[11.5px] font-medium uppercase tracking-[0.12em]
  text-[var(--text-muted)]`, value = `toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})`.
* Greeting: `mt-3 text-[clamp(1.9rem,4vw,2.65rem)] font-normal leading-[1.08]
  tracking-[-0.025em] text-[var(--text)]` with `fontFamily: 'var(--font-serif)'`;
  line 1 = `timeOfDayGreeting()` + `.` (one of **"Late night"** (<05h), **"Good morning"** (<12h),
  **"Good afternoon"** (<17h), **"Good evening"**), line 2 = `<span class="block
  text-[var(--text-muted)]">How can I help?</span>`.
* If there are active cards (top 3 by `compareCards`, excluding `done|dismissed|expired`):
  `mt-7 space-y-2` of `HarkProactivityPill` (§5.1). Verb fallback chain:
  `card.verb → actions[0].verb → action_type==='reply' ? 'Draft' : action_type==='dismiss' ? 'Clear' : 'Review'`.
* Else suggestion chips `mt-7 flex flex-wrap gap-2`:
  `rounded-full border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-[13px]
  font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)]
  hover:text-[var(--text)]` — copy: **"What needs me today?"**, **"Draft a reply to the last email"**,
  **"Summarise the open work"**.
* Helper: `mt-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]` —
  **"Ask below, or tap a verb to open a prepared conversation."**

### 3.7 Search modal (`HarkSearchModal`)

* Overlay: `fixed inset-0 z-50 flex items-center justify-center p-6`; backdrop
  `fixed inset-0 bg-black/40 backdrop-blur-2xl` (fade 0→1).
* Close button top-left: `hark-card fixed left-6 top-4 z-20 grid h-10 w-10 place-items-center
  rounded-full text-[var(--hark-card-fg)]`, `X size=17 strokeWidth=1.75`,
  `aria-label="Close search"`.
* Pill: `relative z-10 w-full max-w-lg`; inner `hark-card flex h-12 items-center gap-3 rounded-full px-4`;
  `Search size=17 text-[var(--text-muted)]`; input
  `w-full bg-transparent text-[14.5px] font-normal text-[var(--text)] placeholder-[var(--text-muted)]
  outline-none`, placeholder **"Search conversations, memory, or commands..."**;
  Enter submits (switches to chat tab and sends the query) ; trailing `X size=15` in `p-1`.
* Motion: `scale 0.95→1, y -10→0`, spring `stiffness 500, damping 35`.
* Esc and ⌘K/Ctrl+K close; input focused 50 ms after open.

### 3.8 Profile sheet (`HarkProfileSheet`, currently unused)

Overlay `fixed inset-0 z-50 flex items-center justify-center p-6`; backdrop `bg-black/40
backdrop-blur-xl`; card `hark-card relative z-10 w-full max-w-sm rounded-[26px] p-5`;
spring `stiffness 450, damping 32`, enter `opacity 0, scale 0.94, y 16 → 1,1,0`.
Header: avatar disc `grid h-10 w-10 place-items-center rounded-full bg-[var(--panel-inset)]
text-[var(--text)]` with `User 18/1.6`; name `truncate text-[14px] font-semibold text-[var(--text)]`
(fallback **"Paired user"**); sub `mt-0.5 truncate text-[11px] text-[var(--text-muted)]` =
`` `{device_name || 'This device'} · Self-hosted` ``; close `h-8 w-8 rounded-full
bg-[var(--panel-inset]`… → `bg-[var(--panel-inset)] text-[var(--text-muted)]`, `X size=15`,
`aria-label="Close settings"`.
Groups (two blocks, `flex flex-col gap-2.5`; each block `divide-y divide-[var(--border)]
rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset)] px-3.5`), rows
`flex w-full items-center justify-between py-2.5 text-left text-[13px]
text-[var(--text-secondary)]`, icon `size=15 text-[var(--text-muted)]`, `ChevronRight size=14`:
* Group 1: **Memory & Identity** (`User`), **Connectors & MCP** (`Globe`), **Usage & Runtime** (`CreditCard`).
* Group 2: **System Preferences** (`Sliders`), **Approvals & Sandbox** (`Shield`).
* Sign out: `flex w-full items-center gap-2 rounded-[16px] border border-[var(--border)]
  bg-[var(--panel-inset)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-muted)]`,
  `LogOut size=15`, label **"Sign Out"**.

---

## 4. Workspace views

### 4.1 Tasks workspace (`TasksWorkspaceView`) — the `tasks` tab

Root: `mx-auto w-full max-w-[1040px] px-4 pb-20 pt-24 sm:px-6 sm:pt-28`
(→ content max **1040px**, top pad 96/112px, bottom 80px).

**a) Background Jobs strip** (rendered when any Vigil task is
`in_progress | awaiting_approval | failed`):
`mb-6 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3`.
Header row `flex flex-wrap items-center justify-between gap-2 pb-2 text-[11.5px]
font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]`: left **"Background Jobs"**,
right (override `font-normal normal-case tracking-normal`) **"Isolated worker runs (separate from
main chat context)"**. `ul divide-y divide-[var(--border)]`; rows
`flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0 text-[12.5px]`:
* Left button: failed → `AlertCircle 13 text-[var(--signal-vermilion)]`, else
  `RefreshCw 12 animate-spin text-[var(--signal-amber)]`; title `truncate font-medium text-[var(--text)]`;
  status `shrink-0 text-[11px] text-[var(--text-muted)]` = **"Failed"** / `` `Run ${last_run_id.slice(0,8)}` `` /
  **"Waiting for worker"**.
* Right: **"Inspect"** `rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[11px]
  font-medium text-[var(--text)]`; **"Stop"** (hidden when failed)
  `rounded-full border border-[var(--tag-urgent-border)] px-2.5 py-0.5 text-[11px]
  text-[var(--signal-vermilion)]`. Both switch to the Vigil pane and expand that job.

**b) Mobile pane switcher** — `mb-6 flex justify-center md:hidden` (**mobile-only**):
outer `inline-flex items-center rounded-full border border-[var(--border)]
bg-[var(--panel-inset-strong)] p-1`; buttons `rounded-full px-4 py-1.5 text-[12.5px] font-medium`,
active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]`, inactive `text-[var(--text-muted)]`;
labels **"For You · N"** (open count) and **"For Vigil · N"** (all count).

**c) Two columns** — `grid gap-8 md:grid-cols-2 md:gap-10`; each `<section>` is
`mobilePane === 'user'|'vigil' ? 'block' : 'hidden md:block'` (single active pane on mobile).

**Left column "For You"**:
* Header `mb-4 flex items-center justify-between gap-2 px-1`; title
  `text-[15px] font-medium tracking-[-0.01em] text-[var(--text)]` = **"For You"**;
  filter `<select>` classes `squircle-select` =
  `squircle-control h-7 border border-[var(--border)] bg-transparent px-2 text-[11.5px]
  text-[var(--text-muted)] outline-none hover:border-[var(--border-strong)] hover:text-[var(--text)]`
  with options **"Open (n)" / "All (n)" / "Done (n)"** (values `open|all|completed`, default `open`);
  Add button `squircle-header-btn` =
  `squircle-control inline-flex h-7 items-center gap-1 border border-[var(--border)] px-2.5
  text-[12px] font-medium text-[var(--text-secondary)] transition-colors
  hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-45` with `Plus 12`
  and label **"Add"** / **"Close"**.
* Composer (when open): `mb-4 space-y-2 rounded-[20px] border border-[var(--border)]
  bg-[var(--panel-inset-strong)] p-3.5`; inputs `rounded-[12px] border border-[var(--border)]
  bg-[var(--surface-solid)]`:
  title `px-3 py-2 text-[13px]` placeholder **"What do you need to do?"**;
  notes `px-3 py-1.5 text-[12.5px]` placeholder **"Optional notes or subtext..."**;
  `datetime-local` `min-w-0 flex-1 px-3 py-1.5 text-[12px] text-[var(--text-muted)]`;
  Save `squircle-control bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-medium
  text-[var(--btn-primary-ink)] disabled:opacity-40` label **"Save"**.
* List `ul space-y-2.5`. Empty: `rounded-[18px] border border-dashed border-[var(--border)]
  px-4 py-6 text-center text-[13px] text-[var(--text-muted)]` = **"No tasks in this view."**
* Row: `flex items-center gap-3 rounded-[18px] border border-[var(--border)]
  bg-[var(--panel-inset-strong)]/60 px-3.5 py-2.5 hover:border-[var(--border-strong)]`.
  Checkbox `flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border`
  — done: `border-[var(--text)] bg-[var(--text)] text-[var(--surface)]` + `Check 12/2.5`;
  open: `border-[var(--border-strong)] bg-transparent`. `aria-label` =
  `` `Complete ${title}` `` / `` `Mark ${title} incomplete` ``.
  Title button `flex min-w-0 flex-1 items-center justify-between gap-2 text-left`; title
  `truncate text-[13.5px] font-medium` (done → `text-[var(--text-muted)] line-through`, else `text-[var(--text)]`);
  `ChevronDown size=13` `text-[var(--text-muted)]` rotating 180° when expanded, opacity `80`
  when there is subtext else `35`.
* Expanded detail `mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[14px]
  border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[12px]
  text-[var(--text-muted)]`: notes (`text-[var(--text-secondary)]`), then
  `` `Due ${formatTimestamp(due_at)}` `` (`{month:'short', day:'numeric', hour:'numeric', minute:'2-digit'}`)
  or **"No due date set"**; **"Remove"** button
  `inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-[var(--text-muted)]
  hover:text-[var(--signal-vermilion)]` + `Trash2 12`.

**Right column "For Vigil"**:
* Header identical pattern; title **"For Vigil"**; select options **"All (n)" / "Active (n)" /
  "Paused / Failed (n)" / "Done (n)"** (values `all|active|paused|completed`, default `all`);
  button label **"Schedule"** / **"Close"**.
* Scheduler form: `mb-4 space-y-2.5 rounded-[20px] border border-[var(--border)]
  bg-[var(--panel-inset-strong)] p-3.5`:
  title input placeholder **"Job title (e.g. Draft Weekly Inbox Summary)"** (`px-3 py-2 text-[13px]`);
  textarea rows=2 placeholder **"Exact instruction for Vigil to run in an isolated job..."**;
  cron input `min-w-0 flex-1 px-3 py-1.5 text-[12px]` placeholder
  **"Cron (optional, e.g. 0 8 * * 1-5)"**; policy select `rounded-[12px] px-2.5 py-1.5 text-[12px]`
  with **"Require approval"** (`require_approval`, default), **"Pre-approved"** (`pre_approved`),
  **"Read/local only"** (`none`); Save button as left column.
* Empty: same dashed row but copy **"No autonomous jobs in this view."**
* Row: `flex items-center justify-between gap-3 rounded-[18px] px-3.5 py-2`; expanded →
  `border-[var(--border-strong)] bg-[var(--panel-inset)]`, collapsed → `border-[var(--border)]
  bg-[var(--panel-inset-strong)]/60 hover:border-[var(--border-strong)]`.
  Status dot `h-2 w-2 shrink-0 rounded-full` + `animate-pulse` while `in_progress`, inline
  background: completed→`var(--signal-emerald)`, failed→`var(--signal-vermilion)`,
  running(`in_progress|awaiting_approval`)→`var(--signal-amber)`, else `var(--text-muted)`.
  Title `truncate text-[13.5px] font-medium text-[var(--text)]`.
  Verb/CTA button `shrink-0 rounded-full border px-3 py-1 text-[11.5px] font-medium` —
  running: `border-[var(--signal-amber)] text-[var(--text)]`; idle: `border-[var(--border-strong)]
  bg-[var(--surface-solid)] text-[var(--text)] hover:bg-[var(--chrome-active-bg)]
  hover:text-[var(--chrome-active-ink)]`.
  **Verb derivation** (`deriveTaskVerb`): `in_progress→"Running"`, `awaiting_approval→"Review"`,
  `paused→"Paused"`, `failed→"Retry"`; else regex over `title + instruction` —
  Draft (`draft|write|compose`), Send (`send|email|reply|notify|message`),
  Review (`review|audit|inspect|check|monitor|triage`), Plan (`plan|schedule|organize|prepare|outline`),
  Book (`book|reserve|rsvp`); fallback **"Run"**.

**Vigil task inspector** (expanded row): `mt-2 space-y-3 rounded-[18px] border
border-[var(--border)] bg-[var(--panel-inset)] px-4 py-3.5 text-[12.5px]`.
Order of blocks:
1. Instruction — label `text-[10.5px] font-semibold uppercase tracking-[0.06em]
   text-[var(--text-muted)]` = **"Instruction"**; body `mt-1 whitespace-pre-wrap text-[12.5px]
   leading-relaxed text-[var(--text-secondary)]`.
2. Status line `flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]`:
   `RefreshCw 11 animate-spin` (when live) + `Status: {status with _ → space}`; optional
   `· Cron: {recurrence_rule}`; `· Next: {formatTimestamp(next_run_at ?? scheduled_at)}`
   (**"Unscheduled"** when null/invalid); optional `· Run {first 8 chars}` in `font-mono`.
3. Failure alert (when any): `flex items-start gap-2 rounded-[12px] border
   border-[var(--tag-urgent-border)] bg-[var(--tag-urgent-bg)] px-3 py-2 text-[12px]
   text-[var(--signal-vermilion)]`, `AlertCircle 14`. Fallback copy for `failed`:
   **"Background execution failed. Click Run now to retry."**
4. `ThinkingCapsule` when a run exists, else (live/starting) placeholder row
   `rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2.5
   text-[12px] text-[var(--text-secondary)]` with `RefreshCw 13 animate-spin` and copy
   **"Queued on background worker — starting isolated agent run..."**.
5. Output — `rounded-[14px] border border-[var(--border)] bg-[var(--surface-solid)] p-3
   text-[12.5px] text-[var(--text)]`; label **"Output"** (`text-[10.5px] font-semibold
   uppercase tracking-[0.06em] text-[var(--text-muted)]`, `mb-1 block`); markdown body.
6. Steer input (live or paused): `flex items-center gap-2 rounded-full border
   border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5`; input `min-w-0 flex-1
   bg-transparent text-[12px] text-[var(--text)] outline-none` placeholder
   **"Steer this isolated job..."** (temporarily shows **"Steering queued"** for 2500 ms);
   button `rounded-full bg-[var(--chrome-active-bg)] px-2.5 py-0.5 text-[11px] font-medium
   text-[var(--chrome-active-ink)] disabled:opacity-40` label **"Steer"**.
7. Actions row `flex flex-wrap items-center justify-between gap-2 pt-1`:
   * **"Add to Chat"** / **"Adding..."** — `inline-flex h-7 items-center gap-1.5 rounded-full
     border border-[var(--border)] bg-[var(--surface-solid)] px-3 text-[11.5px] font-medium
     text-[var(--text)]`, `MessageSquarePlus 12`.
   * **"Run now"** / **"Starting..."** — same pill without icon.
   * **"Pause"** / **"Resume"** — `inline-flex h-7 items-center gap-1 rounded-full border
     border-[var(--border)] px-2.5 text-[11.5px] text-[var(--text-muted)]`, `Pause/Play 11`.
   * **"Stop"** (live only) — `inline-flex h-7 items-center gap-1 rounded-full
     border border-[var(--tag-urgent-border)] px-2.5 text-[11.5px] text-[var(--signal-vermilion)]
     hover:bg-[var(--tag-urgent-bg)]`, `Square 10`.
   * **"Delete"** (right) — `inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px]
     text-[var(--text-muted)] hover:text-[var(--signal-vermilion)]`, `Trash2 12`.

**d) Suggested Tasks strip**: `mt-10 border-t border-[var(--border)] pt-6`.
Header: h3 `text-[13.5px] font-medium text-[var(--text)]` = **"Suggested Tasks"**; p
`text-[12px] text-[var(--text-muted)]` = **"Evidence-backed suggestions from your goals and
recent misses. Route each one to For You or For Vigil."**; right button `squircle-header-btn`
with `RefreshCw 11` (`animate-spin` while pending) label **"Check suggestions"** / **"Checking..."**.
Empty copy `mt-3 text-[12.5px] text-[var(--text-muted)]` = **"No pending suggestions right now."**
List `mt-4 space-y-2` of `RecommendationRow` with `hint` = `` `Suggested ${assignee==='vigil' ? 'for Vigil' : 'for you'}` ``.

### 4.2 Projects workspace (`ProjectsWorkspaceView`, orphaned but specified)

Root: `mx-auto grid w-full max-w-[1380px] gap-6 px-4 pb-36 pt-20 sm:px-6 sm:pt-28
lg:grid-cols-[260px_minmax(0,1fr)_340px] lg:items-start` — **3-column desktop grid:
260px | fluid | 340px, max 1380px**; top pad 80/112px; bottom 144px.

* **Left rail** `hark-card hidden flex-col justify-between rounded-[26px] p-4
  lg:flex lg:min-h-[min(640px,calc(100dvh-11rem))]` — desktop only (`hidden lg:flex`).
  Content (`workspaceListBody`): eyebrow row `px-1.5 pb-3` with **"Workspaces"**
  (`text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]`) + dot;
  loading = 3 pulse bars `h-11 animate-pulse rounded-[14px] bg-[var(--panel-inset-strong)]`;
  empty = **"No workspaces yet. Create one to isolate files and instructions."**
  (`rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3 text-[12.5px] leading-relaxed
  text-[var(--text-muted)]`); items `ul space-y-2`, button
  `flex h-11 w-full items-center justify-between gap-2 rounded-[14px] px-3.5 text-left
  text-[13px] font-medium` — selected `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]
  shadow-sm`, unselected `bg-[var(--panel-inset-strong)] text-[var(--text)] hover:bg-[var(--card-hover)]`,
  trailing `h-1.5 w-1.5 rounded-full` (`bg-current` selected / `bg-[var(--text-muted)]` when active scope).
  Footer **"New workspace"**: `mt-4 flex h-11 w-full items-center justify-center gap-1.5
  rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-[13px]
  font-medium text-[var(--text)]`, `Plus 14/1.75`.
* **Center** `section min-w-0`:
  * New-workspace form: `hark-card mx-auto max-w-[660px] space-y-3.5 rounded-[26px] p-6`;
    h2 `text-[16px] font-semibold tracking-[-0.015em]` = **"New Workspace"**; close `h-8 w-8
    rounded-full bg-[var(--panel-inset-strong)]` (`X 14`, aria **"Cancel workspace creation"**);
    inputs `rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)]
    px-3.5 py-2.5 text-[13.5px]` placeholders **"Workspace name (e.g. Vigil Core, Q4 Launch)"**,
    **"Short description (optional)"**, textarea rows=3 **"Standing instructions injected into
    runs (optional)"**; buttons: **"Cancel"** `h-9 rounded-full bg-[var(--verb-pill-secondary-bg)]
    px-4 text-[12.5px] font-medium text-[var(--verb-pill-secondary-text)]`, **"Create workspace"**
    / **"Creating..."** `h-9 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[12.5px]
    font-semibold text-[var(--btn-primary-ink)]`.
  * Normal: `mx-auto max-w-[740px] space-y-5`.
    - Mobile switcher `flex items-center justify-center gap-2 lg:hidden` (**below lg**):
      `chrome-pill inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium`,
      `FolderKanban 14/1.7` muted, name `max-w-[180px] truncate` (fallback **"Workspaces"**),
      `ChevronDown 14/1.75`.
    - Desktop scope chip `hidden justify-center lg:flex`: `chrome-pill inline-flex h-[34px]
      items-center gap-2 rounded-full px-4 text-[12.5px] font-medium`, leading `h-1.5 w-1.5`
      dot (`bg-[var(--text)]` when active scope else `bg-[var(--text-muted)]`), project name.
    - `MessageStream` with empty hint card `hark-card rounded-[26px] p-6 text-center`:
      title `text-[14.5px] font-semibold text-[var(--text)]` = `` `Ready in ${project.name}` ``
      or **"Create a workspace to begin"**; sub `mt-1.5 text-[13px] text-[var(--text-muted)]` =
      project description, else **"Ask below to run tasks with this workspace directory and
      standing instructions."**, else (no project) **"Workspaces give your primary stream
      isolated files and standing context."**; prompt chips `rounded-full
      bg-[var(--panel-inset-strong)] px-3.5 py-1.5 text-[12px] font-medium` for
      **"List workspace files"** and **"Summarise open work"**.
* **Right rail** `hidden space-y-4 lg:block` — desktop only. Two `hark-card rounded-[26px] p-5` cards:
  * **"Standing Instructions"** eyebrow (`text-[11px] font-semibold uppercase tracking-[0.09em]
    text-[var(--text-muted)]`) + **"Edit"** / **"Cancel"** toggle (`text-[11.5px] font-medium`)
    + dot. Read mode: `mt-3 whitespace-pre-wrap text-[13px] leading-relaxed
    text-[var(--text-secondary)]`, fallback **"No standing instructions set for this workspace."**
    Edit mode: description input placeholder **"Short description"**, textarea rows=4
    placeholder **"Standing instructions..."** (both `rounded-[12px] border border-[var(--border)]
    bg-[var(--panel-inset-strong)] px-3 py-2 text-[12.5px]`); footer row with **"Delete"**
    (`Trash2 12`, `text-[var(--signal-vermilion)]`, hover `bg-[var(--tag-urgent-bg)]`) and
    **"Save"** / **"Saving..."** `h-8 rounded-full bg-[var(--btn-primary-bg)] px-3.5 text-[12px]
    font-semibold text-[var(--btn-primary-ink)]`.
  * **"/WORKSPACE"** eyebrow + **"+ Upload"** / **"Uploading..."** (`text-[12px] font-medium
    text-[var(--text)]`); states: loading **"Scanning workspace..."**, empty
    **"No files in /workspace yet."** (both `rounded-[14px] bg-[var(--panel-inset-strong)]
    px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]`); file rows `flex items-center
    justify-between gap-2.5 rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-2.5
    text-[12.5px]` with `truncate font-medium text-[var(--text)]` path + `h-1.5 w-1.5` dot
    (title = size in bytes).
* **Mobile sheet**: shared `DocumentModal` (`max-w-lg`, aria **"Workspaces and context"**,
  title **"Workspaces"**) holding the list card + both context cards in a `scroll-soft
  flex-1 space-y-4 overflow-y-auto pb-4` stack.

---

## 5. Shared card components

### 5.1 `HarkProactivityPill`

Root: `hark-card group my-2 flex max-w-xl cursor-pointer items-center justify-between gap-4
rounded-full py-2 pl-5 pr-2 transition-all duration-200 hover:border-[var(--border-strong)]`.
Left: optional avatar slot (`shrink-0`) + summary `truncate text-[13.5px] font-medium
text-[var(--text)]`. Right verb button: `flex h-[34px] shrink-0 items-center rounded-full
bg-[var(--chrome-active-bg)] px-[18px] text-[12.5px] font-medium text-[var(--chrome-active-ink)]
transition-transform hover:scale-[1.03] active:scale-95` (stops propagation).

### 5.2 `RecommendationRow`

Root `squircle-row border border-[var(--border)] bg-[var(--panel-inset-strong)]/50`
(squircle radius 18px). Row `flex flex-wrap items-center gap-2 px-2.5 py-2`:
title button `flex min-w-0 flex-1 items-center gap-2 text-left` with title
`truncate text-[13px] font-medium text-[var(--text)]` and `ChevronDown 13`
(`text-[var(--text-muted)]`, rotates 180°, opacity 80 with detail / 35 without).
Action cluster `flex shrink-0 items-center gap-1`, shared base `squircleBtn` =
`squircle-control inline-flex h-7 shrink-0 items-center justify-center border px-2.5
text-[11.5px] font-medium transition-colors disabled:opacity-45`:
* **You** — `border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--text)] hover:bg-[var(--panel-inset)]`
* **Vigil** — `border-transparent bg-[var(--chrome-active-bg)] text-[var(--chrome-active-ink)]`
* **Dismiss** — `border-transparent bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]` (border declared as `border-[var(--border)]`)

Expanded detail `border-t border-[var(--border)] px-3 py-2.5`:
hint `text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]`;
rationale `mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]`;
evidence `mt-1.5 text-[12px] italic leading-relaxed text-[var(--text-muted)]` wrapped in
curly quotes `“…”`; fallback **"No extra detail on this suggestion."** (`text-[12.5px] text-[var(--text-muted)]`).

### 5.3 `HarkEmailCard` (approval / draft / preview)

Wrapper `my-2.5 w-full max-w-2xl` (expanded `max-w-4xl`); card `hark-card overflow-hidden
rounded-[24px] p-5`.
* Header `flex items-center justify-between gap-2 pb-3`: title
  `truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text)]` — resolved as
  provided title, else `mode==='draft'` → **"Gmail Draft Saved"**, `mode==='preview'` →
  **"Email Message"**, else `` `Send: ${subject}` `` or **"Review & Send Email"**; expand
  toggle `h-7 w-7 rounded-full text-[var(--text-muted)]` with `Maximize2/Minimize2 13`
  (aria "Expand/Collapse email card").
* Inset preview `rounded-[16px] bg-[var(--panel-inset-strong)] p-4`, fields
  `space-y-1.5 text-[12.5px]`, label column `w-12 shrink-0 text-[var(--text-muted)]`:
  **To** (value `min-w-0 flex-1 truncate font-medium text-[var(--text)]`, placeholder
  `recipient@example.com`), optional **Cc** (+ **"+ Cc"** `text-[11px] font-medium`),
  **Subject** (font-medium). Edit inputs `rounded-[9px] border border-[var(--border)]
  bg-[var(--surface-solid)] px-2.5 py-1 text-[12.5px]` focus `border-[var(--text)]`.
* Body area `mt-3 border-t border-[var(--border)] pt-3`: read mode renders markdown
  `text-[13px] text-[var(--text-secondary)]` with empty fallback `_Empty message body_`;
  edit mode shows a toolbar of 7 `h-7 w-7 rounded-[7px]` buttons (`Bold, Italic, List,
  ListOrdered, Quote, Link2, Code`, icons `13/1.8`) inserting markdown, plus textarea
  (`rows 7`, `12` when expanded) `scroll-soft w-full resize-y bg-transparent text-[13px]
  leading-relaxed` placeholder **"Write your email in rich Markdown..."**.
* Steering input (only pending + approval mode): rounded-full `border-[var(--border-strong)]
  bg-[var(--panel-inset-strong)] px-4 py-2 text-[12.5px]`, placeholder
  **"Tell Vigil what to change (e.g. 'Make it shorter and remove Cc')..."**;
  button **"Send Feedback"** `h-9 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12px]
  font-semibold text-[var(--btn-primary-ink)]`.
* Footer (approval mode, pending): three `h-10` pill buttons —
  **"Approve & Send"** `flex-1 justify-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)]
  px-5 text-[13px] font-semibold text-[var(--btn-primary-ink)]` with `Check 14/2`
  (or `Loader2 13 animate-spin` while sending); **"Edit Draft"** and **"Deny"**
  `rounded-full bg-[var(--verb-pill-secondary-bg)] px-4 text-[13px] font-medium
  text-[var(--verb-pill-secondary-text)] hover:bg-[var(--verb-pill-secondary-hover-bg)]`.
  Decided state: `text-[12px] font-medium` → **"Email sent"** (`Check 13/2`, `text-[var(--text)]`)
  or **"Cancelled / revision requested"** (`X 13/2`, `text-[var(--signal-vermilion)]`).
* Optional trailing question card `hark-card mt-2.5 rounded-[20px] p-3.5 text-[13px]
  leading-relaxed text-[var(--text-secondary)]`.

### 5.4 `HarkLiveBrowserCard` (orphaned variant)

Root `my-3 w-full max-w-2xl`; frame `overflow-hidden rounded-[24px] border
border-[var(--border-strong)] bg-[var(--surface-solid)] shadow-[var(--shadow)]`.
Chrome bar `flex items-center justify-between gap-3 border-b border-[var(--border)]
bg-[var(--surface-solid)] px-3.5 py-2.5`: back/forward/refresh in `h-7 w-7` circles
(`ChevronLeft/Right 15`, forward `opacity-40`, `RotateCw 13`); URL pill
`flex h-8 max-w-md flex-1 items-center justify-center gap-1.5 rounded-full
bg-[color-mix(in_srgb,var(--text)_6%,transparent)] px-3.5` with `Lock 11` and
`truncate text-[12.5px] font-medium text-[var(--text)]` (host stripped of protocol,
fallback `about:blank`); right: **"Full screen"** / **"Exit full screen"**
`inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--chrome-active-bg)] px-3
text-[12px] font-medium text-[var(--chrome-active-ink)]` (`Maximize2/Minimize2 12`) and close
`h-8 w-8 rounded-full bg-[color-mix(in_srgb,var(--text)_8%,transparent)]` (`X 14`).
Viewport `relative flex w-full items-center justify-center bg-[var(--surface)]` —
`h-[320px] p-4` normally, `flex-1 p-6` in fullscreen; screenshot `h-full w-full rounded-xl
object-contain`, fallback chip `rounded-xl border border-[var(--border)] bg-[var(--surface-solid)]
px-5 py-3 text-[13px] font-medium text-[var(--text-muted)]` = host or **"Browser session"**.
Fullscreen mode = `fixed inset-0 z-50 flex flex-col bg-[var(--surface-solid)]`.

---

## 6. Landing screen (`routes/LandingRoute.tsx` + `components/landing/HeroMockup.tsx`)

Page: `<main className="mx-auto w-full max-w-5xl overflow-x-clip px-6">`
→ **content max 1024px, 24px side padding, x-clip**. Sections in DOM order:

### 6.1 Nav (`LandingNav`)
`motion.header fixed inset-x-0 top-0 z-40 px-4 py-4 sm:px-6`, enters from `y:-16, opacity 0`
with spring `stiffness 140 damping 20`. Inner: `chrome-pill mx-auto flex h-13 w-full
max-w-5xl items-center rounded-full px-5` (**52px tall pill, max 1024px**).
* Wordmark (serif): **vigil** `text-[20px] font-medium text-[var(--text)]` +
  **agent** `text-[19px] font-normal italic text-[var(--text-muted)]`, `gap-1 items-baseline`.
* Links `ml-8 hidden items-center gap-6 md:flex` — **desktop-only**: each
  `text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]`;
  `NAV_LINKS = [['How it works','#how'],['What it watches','#watching'],['FAQ','#faq']]`.
* Right `ml-auto flex items-center gap-2`: **"Log in"** `hidden h-9 items-center rounded-full
  px-3.5 text-[13px] font-medium text-[var(--text-muted)] sm:inline-flex` → `/pair`;
  **"Pair a device"** `inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)]
  px-4 text-[13px] font-semibold text-[var(--btn-primary-ink)] hover:scale-[1.02]` + `ArrowRight 14/1.75` → `/pair`.

### 6.2 Hero
`section relative pt-32 text-center md:pt-40` (128px / 160px top pad).
* `h1`: `mx-auto max-w-5xl text-center text-[clamp(2.8rem,7.2vw,5.2rem)] font-normal
  leading-[1.06] tracking-[-0.03em]`, `fontFamily: var(--font-serif)`.
  Content = `RotatingHeadline` alternating **"Someone is always watching."** and
  **"So the small things never slip."** — swap every **4200 ms**, per-word rise
  (`y 26, blur 8px → 0`, spring `stiffness 140 damping 20`, stagger `0.055 s`,
  first-line delay `0.25 s`), exit `y -18, blur 5px, 0.26 s easeIn`, word margin `mr-[0.26em]`,
  container `block min-h-[1.08em]`; disabled under reduced motion.
* Sub-copy: `mx-auto mt-6 max-w-[520px] px-6 text-[15px] leading-relaxed
  text-[var(--text-secondary)] md:text-[16px]`, fades in at delay `1.15 s` —
  **"Vigil reads the signals your accounts give off, watches for the things you asked it to
  care about, and only speaks up when something needs you."**
* Buttons: `mt-8 flex items-center justify-center gap-3 px-6`, enter delay `1.35 s`
  (spring `stiffness 260 damping 17`, `scale 0.97→1`):
  1. **"Pair a device"** → `/pair`: `inline-flex h-11 items-center gap-2 rounded-full
     bg-[var(--btn-primary-bg)] px-6 text-[14px] font-semibold text-[var(--btn-primary-ink)]
     hover:scale-[1.02]`, `ArrowRight 15/1.75`.
  2. **"How it works"** → `#how`: `chrome-pill inline-flex h-11 items-center rounded-full px-6
     text-[14px] font-medium text-[var(--text)] hover:border-[var(--border-strong)]`.
* `<HeroMockup />`.

### 6.3 Hero mockup (`HeroMockup`)
Container `relative mx-auto mt-14 w-full max-w-3xl md:mt-16` (enter: `y 40→0, opacity 0→1`,
spring `stiffness 120 damping 20, delay 0.5`). Window: `card overflow-hidden rounded-t-[16px]
border-b-0 md:rounded-t-[18px]`.
* Window bar `flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5`:
  left `text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]`
  = `ShieldHalf 12/1.5` + **"Vigil"**; right `text-[11px] text-[var(--text-muted)]` =
  **"Tuesday · Live briefing"**.
* Body `grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_200px]`.
* Left: stacked `MiniPill` demo cards (`hark-card rounded-[20px]`; row `flex items-center
  gap-3 px-4 py-3`; `SourceAvatar size={30}`; meta `text-[10px] font-semibold uppercase
  tracking-[0.12em] text-[var(--text-muted)]`; title `mt-0.5 truncate text-[13px] font-semibold
  tracking-[-0.01em]`; trailing `grid h-6 w-6 place-items-center rounded-full
  text-[var(--text-muted)]` with `ArrowUpRight 13/1.5`; expand region
  `border-t border-[var(--border)] px-4 pb-3.5 pt-3`, detail `text-[12px] leading-relaxed
  text-[var(--text-muted)]`, action chips `inline-flex h-7 items-center rounded-full px-3
  text-[11px]` — primary `bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-ink)]`,
  secondary `bg-[var(--panel-inset-strong)] font-medium text-[var(--text-muted)]`;
  expand animation `height 0→auto, 0.24 s, ease [0.4,0,0.2,1]`, spring `stiffness 320 damping 24`).
  Exact demo copy:
  1. meta **"Email · waiting on you"**, title **"Reply drafted for Sarah regarding the Q4 budget"**,
     detail **"Sarah asked for the revised line items before end of day. The reply is written and
     waits for a word from you."**, actions **"Review and send"** (primary), **"Dismiss"**.
  2. meta **"Calendar · in 30 minutes"**, title **"Design sync starts soon"**,
     detail **"Prep notes are ready in memory. A nudge, the way you asked."**
  3. meta **"Vigil · for the record"**, title **"Hosting renews on Friday"**,
     detail **"Same provider as the last three years. Nothing to do unless the price changed."**
  Loop: reveal cards every `1600 ms` up to 3, then after `2200 ms` restart to 1 and reopen card 0
  after `700 ms`; a separate `4800 ms` timer toggles card 0 open/closed. Reduced motion shows all 3 open.
* Right widget rail `hidden space-y-3 md:block` (**desktop-only**): three `card rounded-[14px]
  p-3.5` tiles, label `flex items-center gap-1.5 text-[10px] font-semibold uppercase
  tracking-[0.14em] text-[var(--text-muted)]` with icon `11/1.5`, value `mt-1.5 text-[13px]
  font-semibold`:
  * `CalendarDays` **Today** → **"2 events, none before noon"**
  * `Mail` **Inbox** → **"Quiet. One reply drafted."**
  * `RefreshCw` **Connectors** → **"All synced 6 minutes ago"**
* Bottom fade `pointer-events-none absolute inset-x-0 bottom-0 h-24` with
  `linear-gradient(180deg, transparent, color-mix(in srgb, var(--bg-from) 88%, transparent))`.

### 6.4 Section 1 — "How it works" (`#how`)
`section id="how" className="scroll-mt-24 pt-28 md:pt-36"` (112/144px; anchor offset 96px).
Every section starts with a `Reveal` (fade+rise `y 28`, viewport `once, amount 0.3`,
spring `stiffness 140 damping 20`, per-card delay `index * 0.12`).
* Eyebrow: `text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]` = **"How it works"**.
* `h2`: `mt-3 max-w-xl text-[clamp(1.8rem,4vw,2.6rem)] font-semibold leading-tight
  tracking-[-0.02em]` = **"Three steps, then it takes over."** (sans, not serif).
* Cards `mt-10 grid gap-4 md:grid-cols-3`, each `motion.div whileHover y:-4` wrapping
  `hark-card h-full rounded-[26px] p-6`: icon disc `grid h-10 w-10 place-items-center
  rounded-full bg-[var(--panel-inset-strong)] text-[var(--text)]` with icon `18/1.5`;
  `h3 mt-4 text-[17px] font-semibold tracking-[-0.01em]` where number
  `<span class="mr-1.5 text-[var(--text-muted)]">{n}.</span>`; body `mt-2 text-[14px]
  leading-relaxed text-[var(--text-muted)]`.
  1. **Pair** — "The backend boots and prints a code. You type that code in once, and this
     device is trusted from then on." (`Handshake`)
  2. **Connect** — "Link the accounts you want watched. Everything stays on your hardware,
     your tokens included." (`Wifi`)
  3. **Breathe** — "After that Vigil works quietly in the background and delivers a short
     briefing only when there is something worth reading." (`Sprout`)

### 6.5 Section 2 — "What it watches" (`#watching`)
Same eyebrow/h2 pattern: eyebrow **"What it watches"**, `h2` **"Signal in, calm out."**
Cards `mt-10 grid gap-4 sm:grid-cols-2`, each `hark-card flex h-full items-start gap-4
rounded-[26px] p-6` with icon disc (as above), `h3 text-[16px] font-semibold tracking-[-0.01em]`,
body `mt-1.5 text-[14px] leading-relaxed text-[var(--text-muted)]`, and right stat
`ml-auto shrink-0 text-[22px] font-semibold tabular tracking-[-0.02em] text-[var(--text-muted)]`
rendered by `CountUp` (900 ms, ease-out cubic `1-(1-p)^3`, inView amount 0.6):
| Icon | Title | Body | Stat |
|---|---|---|---|
| `BellRing` | **Live briefings** | "Cards arrive like phone notifications: small, readable, and asking nothing until you open them." | `90%` |
| `CalendarDays` | **Calendar** | "Declined meetings that matter, double bookings, and the gaps you should protect." | `30` |
| `ReceiptText` | **Invoices & renewals** | "The charges coming quietly and the subscriptions you stopped noticing." | `70%` |
| `CircleCheck` | **Actions on approval** | "It can draft the reply and book the thing, but nothing moves until you say so." | `100%` |

### 6.6 Section 3 — FAQ (`#faq`)
Eyebrow **"FAQ"**, `h2` **"The straight answers."** List `mt-10 max-w-3xl space-y-3`;
each item `card overflow-hidden rounded-[14px]`; button `flex w-full items-center
justify-between gap-4 px-5 py-4 text-left` with question `text-[15px] font-semibold
tracking-[-0.01em]` and `ChevronDown 16/1.5` rotating 180° (spring `260/17`);
answer panel animates `height 0→auto, opacity, 0.26 s, ease [0.4,0,0.2,1]`, text
`border-t border-[var(--border)] px-5 py-4 text-[14px] leading-relaxed text-[var(--text-muted)]`.
First item open by default. Exact Q/A pairs:
1. **"How does a device pair?"** — "When the backend starts it prints a single-use pairing code
   that lives for ten minutes. You enter it once on this device, and it is remembered until you unpair."
2. **"Where does my data live?"** — "On the machine running the backend. Vigil is not a hosted
   service: the accounts connect to it, it does all the watching locally, and nothing is forwarded
   anywhere else."
3. **"What happens when something urgent shows up?"** — "Urgent cards surface first and loudest,
   everything else waits for you to have a moment. Nothing is ever actioned without a run that you
   can trace."
4. **"Can it do things, or just tell me?"** — "Both, on your terms. Each card carries the action it
   is asking for, some tools can be set to run without asking, and every action leaves a trail you
   can review."

### 6.7 Final CTA + footer
`section pt-28 md:pt-36`. CTA card `hark-card relative overflow-hidden rounded-[28px] px-6
py-14 text-center md:py-16`:
* `h2` `mx-auto max-w-2xl text-[clamp(1.9rem,4.5vw,2.8rem)] font-normal leading-tight
  tracking-[-0.02em]`, `fontFamily: var(--font-serif)` = **"Let it take the night shift."**
* `p` `mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[var(--text-muted)]` =
  **"Boot the backend, enter the code, and tomorrow morning starts with a briefing instead of
  ten browser tabs."**
* Button `mt-8 flex justify-center` (enter `scale 0.96→1`, spring 260/17):
  **"Pair a device"** → `/pair`: `inline-flex h-12 items-center gap-2 rounded-full
  bg-[var(--btn-primary-bg)] px-7 text-[15px] font-semibold text-[var(--btn-primary-ink)]
  hover:scale-[1.02]`, `ArrowRight 16/1.75`.

Footer `flex flex-col items-center justify-between gap-3 py-10 text-[12px]
text-[var(--text-muted)] md:flex-row`: left **"Vigil. Calm by default."**, center nav
(`flex items-center gap-4`) repeats `NAV_LINKS`, right **{current year}**.

---

## 7. Pair screen (`routes/PairRoute.tsx`)

Root: `relative flex min-h-dvh flex-col justify-between px-6 py-6 sm:px-10 sm:py-8`
(24/24 → 40/32 padding; `justify-between` spreads header / main / footer).

1. **Top strip**: `header mx-auto flex w-full max-w-[1280px] items-center justify-end gap-4`
   → single right-aligned label **"VIGIL SELF-HOSTED"** `text-[11px] font-semibold uppercase
   tracking-[0.12em] text-[var(--text-muted)]`.
2. **Main split**: `main mx-auto my-10 grid w-full max-w-[960px] items-center gap-12
   lg:grid-cols-[minmax(0,1fr)_420px]` → left copy / right 420px card (single column below lg).
   * Left lockup: `flex items-baseline gap-2 leading-none tracking-[-0.025em]`,
     `fontFamily: var(--font-serif)`: **vigil** `text-[48px] font-medium text-[var(--text)]`,
     **agent** `text-[46px] font-normal italic text-[var(--text-muted)]`.
     Sub: `mt-5 max-w-md text-[15.5px] leading-relaxed text-[var(--text-secondary)]` =
     **"Your proactive AI assistant with approval-gated sandboxed execution and local memory."**
   * Card: `hark-card w-full rounded-[28px] p-7`;
     `h1 text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]` = **"Pair this device"**;
     form `mt-5 space-y-3.5`.
3. **Pairing code block**: `rounded-[20px] bg-[var(--panel-inset-strong)] px-5 py-4 text-center`.
   * `<label for="pairing-code">` **"Pairing Code"** — `block text-[10.5px] font-semibold
     uppercase tracking-[0.12em] text-[var(--text-muted)]`.
   * Input: `tabular mt-2 w-full bg-transparent text-center font-mono text-[26px]
     font-semibold tracking-[0.14em] text-[var(--text)] outline-none
     placeholder:text-[color-mix(in_srgb,var(--text)_30%,transparent)]`;
     attrs `inputMode="text" autoComplete="one-time-code" autoCapitalize="characters"
     spellCheck={false}`; placeholder **"VIG-0000000000000000"**.
   * Formatting (`lib/format.ts#formatPairingCode`): uppercase, strip `[^A-Z0-9]`, drop a
     leading `VIG`, clip to 16 chars, re-prefix **`VIG-`**. Submit enabled when
     `code.length >= 6 && deviceName.trim() && !submitting`.
4. **Device name input**: hidden label (sr-only) **"Device name"**;
   `w-full rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5
   text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]
   focus:border-[var(--border-strong)]`, `maxLength=100`, placeholder **"Device name"**,
   default value from `platformDeviceName()` (`"Mac browser"`, `"Windows browser"`,
   `"Linux browser"`, `"Phone browser"`, `"Tablet browser"`, `"Web browser"`).
5. **Error line** (role=alert): `text-[12.5px] leading-relaxed text-[var(--signal-vermilion)]`;
   on HTTP 401 the copy is exactly **"That code was not recognised. It expires 10 minutes after boot."**
6. **Submit**: `mt-1 inline-flex h-[50px] w-full items-center justify-center rounded-full
   bg-[var(--btn-primary-bg)] px-5 text-[14px] font-semibold text-[var(--btn-primary-ink)]
   transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-45`;
   label **"Pairing..."** while submitting, else **"Pair Browser"**.
   Success → `signIn` then `navigate('/agent/home', { replace: true })`.
7. **Mock note** (only `IS_MOCK`): `mt-4 text-center text-[11.5px] text-[var(--text-muted)]` =
   **"Simulation mode active. Any code will pair."**
8. **Footer**: `text-center text-[12px] text-[var(--text-muted)]` =
   "Self-hosted on your machine. Connects via **LAN** or **Private Tunnel**."
   (the two nouns are `<strong className="font-semibold text-[var(--text)]">`).

Note: the pair screen has **no ambient-background-specific markup** — it sits on the global
body gradient + `AmbientBackground`.

---

## 8. Typography by element

Fonts: `--font-sans` = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
(plus loaded `Plus Jakarta Sans Variable` 200–800 via `@font-face` for some weights);
`--font-serif` = `'Newsreader', Georgia, serif`; `--font-mono` = `ui-monospace, SFMono-Regular,
Menlo, Consolas, 'Liberation Mono', monospace`. All `h1..h6` inherit
`letter-spacing: var(--letter-spacing-heading)` = `-0.015em` unless overridden inline.

| Element | Family | Size | Weight | Tracking | Line-height / notes |
|---|---|---|---|---|---|
| Chrome wordmark `vigil` | serif | 22px | 500 | -0.02em | leading-none; `agent` 21px/400 italic `--text-muted` |
| Chrome nav tab label | sans | 12.5px (≥sm 13px) | 500 | – | h-9, px-3.5 (≥sm px-5) |
| Chrome search label | sans | 13px | 500 | – | kbd ⌘K 11px/500 |
| Avatar initials | sans | 12.5px | 600 | 0.02em | 42px circle |
| Tasks badge | sans | 10.5px | 500 | – | `tabular-nums opacity-80` |
| Rail eyebrow ("Your Panels", "Workspaces", "Standing Instructions", "/WORKSPACE") | sans | 11px | 600 | 0.09em | uppercase |
| Panel header title | sans | 13.5px | 600 | -0.01em | truncate |
| Clock mode time | sans | 36px | 300 | -0.03em | leading 1.14; time line 400 + tabular |
| Today time | sans | 22px | 600 | -0.03em | leading-none, tabular |
| Rail row titles (12–13px family) | sans | 12px/12.5px/13.5px | 500 | – | truncating |
| Verb chip / proactivity verb | sans | 11px (rail) / 12.5px (pill) | 600 / 500 | – | h-6 / h-[34px], px-2.5 / px-[18px] |
| Chat empty date | sans | 11.5px | 500 | 0.12em | uppercase |
| Chat greeting h1 | **serif** | `clamp(1.9rem,4vw,2.65rem)` ≈30.4–42.4px | 400 | -0.025em | leading 1.08 |
| Suggestion chips | sans | 13px | 500 | – | rounded-full |
| Helper text | sans | 12.5px | 400 | – | leading-relaxed |
| Section headings (landing) | sans | `clamp(1.8rem,4vw,2.6rem)` | 600 | -0.02em | leading-tight |
| Landing/CTA serif headings | **serif** | hero `clamp(2.8rem,7.2vw,5.2rem)`, CTA `clamp(1.9rem,4.5vw,2.8rem)` | 400 | -0.03em (hero) / -0.02em (CTA) | leading 1.06 / tight |
| Landing eyebrows | sans | 12px | 600 | 0.18em | uppercase |
| Landing nav links / buttons | sans | 13px / 14px | 500 / 600 | – | – |
| Step h3 | sans | 17px | 600 | -0.01em | – |
| Watched card h3 | sans | 16px | 600 | -0.01em | stat 22px/600/-0.02em tabular |
| FAQ question | sans | 15px | 600 | -0.01em | answer 14px/400 leading-relaxed |
| Section h2 "For You"/"For Vigil" | sans | 15px | 500 | -0.01em | – |
| Task titles | sans | 13.5px | 500 | – | truncated; done → muted + line-through |
| Inspector labels ("Instruction"/"Output") | sans | 10.5px | 600 | 0.06em | uppercase |
| Inspector body / status | sans | 12.5px / 11.5px | 400 | – | run id `font-mono` |
| Squircle controls (filters, header btns, rec buttons) | sans | 11.5px / 12px | 500 | – | h-7, radius 10px |
| Email card title | sans | 14.5px | 600 | -0.01em | fields 12.5px, body 13px |
| Search modal input | sans | 14.5px | 400 | – | placeholder `--text-muted` |
| Pair lockup | **serif** | 48px / 46px italic | 500 / 400 | -0.025em | leading-none |
| Pair card h1 | sans | 18px | 600 | -0.015em | – |
| Pairing code label | sans | 10.5px | 600 | 0.12em | uppercase |
| Pairing code input | **mono** | 26px | 600 | 0.14em | `tabular`, centered |
| Pair device name / buttons | sans | 13.5px / 14px | 400 / 600 | – | – |
| Pair footer / landing footer | sans | 12px | 400 (strongs 600) | – | – |
| Hero mockup meta labels | sans | 10px / 11px | 600 | 0.12–0.14em | uppercase |

---

## 9. Exact copy strings (headings, labels, buttons, placeholders)

**Chrome / shell**
- Tabs: `Home`, `Chat`, `Tasks`; rail labels `Panels`, `Clock`, `Hidden`.
- Wordmark: `vigil` + `agent`; aria `Profile and settings`, `Primary navigation`.
- Search: label `Search`, kbd `⌘K`, placeholder `Search conversations, memory, or commands...`,
  close aria `Close search`.
- Suggestions: `What needs me today?`, `Draft a reply to the last email`, `Summarise the open work`.
- Greeting: `Late night.` / `Good morning.` / `Good afternoon.` / `Good evening.` + `How can I help?`.
- Helper: `Ask below, or tap a verb to open a prepared conversation.`
- Load earlier: `Load earlier messages`, `Loading earlier turns...`
- Workspace chip: `Workspace: ` + name; arias `Clear active project workspace`, `Scroll to latest message`.
- Error banner actions: `Retry`, dismiss aria `Dismiss error`.
- Rail: `Your Panels`, `Today`, `Usage`, `Calendar`, `Needs you`, `New panel`,
  `Track something new`, `Saved locally`, `Done`, `Ask Vigil about {title}`, `Remove panel`,
  `{n} waiting`, `{n} synced`, `{n} steps / run`, `{docker_memory_limit}`.
- Profile sheet: `Paired user`, `{device} · Self-hosted`, `Memory & Identity`, `Connectors & MCP`,
  `Usage & Runtime`, `System Preferences`, `Approvals & Sandbox`, `Sign Out`, `Close settings`.

**Tasks workspace**
- `Background Jobs`, `Isolated worker runs (separate from main chat context)`,
  `Failed`, `Run {id8}`, `Waiting for worker`, `Inspect`, `Stop`.
- Pane switcher: `For You · {n}`, `For Vigil · {n}`.
- Column heads: `For You`, `For Vigil`; filters `Open (n)`, `All (n)`, `Done (n)`,
  `Active (n)`, `Paused / Failed (n)`; buttons `Add`/`Close`, `Schedule`/`Close`, `Save`.
- Composer placeholders: `What do you need to do?`, `Optional notes or subtext...`,
  `Job title (e.g. Draft Weekly Inbox Summary)`, `Exact instruction for Vigil to run in an
  isolated job...`, `Cron (optional, e.g. 0 8 * * 1-5)`; policies `Require approval`,
  `Pre-approved`, `Read/local only`.
- Empty states: `No tasks in this view.`, `No autonomous jobs in this view.`,
  `Due {ts}` / `No due date set`, `Remove`.
- Verbs: `Running`, `Review`, `Paused`, `Retry`, `Draft`, `Send`, `Plan`, `Book`, `Run`.
- Inspector: `Instruction`, `Status: {status}`, `Cron: {rule}`, `Next: {ts}`, `Run {id8}`,
  `Output`, `Queued on background worker — starting isolated agent run...`,
  `Steer this isolated job...`, `Steering queued`, `Steer`, `Add to Chat`, `Adding...`,
  `Run now`, `Starting...`, `Pause`, `Resume`, `Stop`, `Delete`,
  `Background execution failed. Click Run now to retry.`
- Suggestions: `Suggested Tasks`, `Evidence-backed suggestions from your goals and recent
  misses. Route each one to For You or For Vigil.`, `Check suggestions`, `Checking...`,
  `No pending suggestions right now.`, `Suggested for Vigil` / `Suggested for you`.

**RecommendationRow**: `You`, `Vigil`, `Dismiss`, `Assign to You`, `Assign to Vigil`,
`No extra detail on this suggestion.`

**Email card**: `Review & Send Email`, `Send: {subject}`, `Gmail Draft Saved`, `Email Message`,
`To`, `Cc`, `+ Cc`, `Subject`, `recipient@example.com`, `cc@example.com`, `Subject line`,
`Write your email in rich Markdown...`, `_Empty message body_`,
`Tell Vigil what to change (e.g. 'Make it shorter and remove Cc')...`, `Send Feedback`,
`Approve & Send`, `Edit Draft`, `Deny`, `Email sent`, `Cancelled / revision requested`.

**Projects view**: `Workspaces`, `No workspaces yet. Create one to isolate files and instructions.`,
`New workspace`, `New Workspace`, `Cancel`, `Create workspace`, `Creating...`,
`Workspace name (e.g. Vigil Core, Q4 Launch)`, `Short description (optional)`,
`Standing instructions injected into runs (optional)`, `Standing Instructions`,
`Edit`/`Cancel`/`Save`/`Saving...`/`Delete`, `Short description`, `Standing instructions...`,
`No standing instructions set for this workspace.`, `/WORKSPACE`, `+ Upload`, `Uploading...`,
`Scanning workspace...`, `No files in /workspace yet.`, `Workspaces and context`,
`Ready in {name}`, `Create a workspace to begin`,
`Ask below to run tasks with this workspace directory and standing instructions.`,
`Workspaces give your primary stream isolated files and standing context.`,
`List workspace files`, `Summarise open work`.

**Browser card**: `Full screen`, `Exit full screen`, `Browser session`, `about:blank`.

**Landing**: `How it works`, `What it watches`, `FAQ`, `Log in`, `Pair a device`,
headline `Someone is always watching.` / `So the small things never slip.`,
hero sub, `Three steps, then it takes over.`, `Pair`/`Connect`/`Breathe` (+ bodies),
`Signal in, calm out.`, `Live briefings`/`Calendar`/`Invoices & renewals`/`Actions on approval` (+ bodies),
`The straight answers.` + 4 Q/As, `Let it take the night shift.` + CTA sub,
`Vigil. Calm by default.`, mockup strings (`Vigil`, `Tuesday · Live briefing`, demo cards, widget tiles).

**Pair**: `VIGIL SELF-HOSTED`, `vigil`/`agent`, sub-copy, `Pair this device`, `Pairing Code`,
`VIG-0000000000000000`, `Device name`, `Pairing...`, `Pair Browser`,
`That code was not recognised. It expires 10 minutes after boot.`,
`Simulation mode active. Any code will pair.`,
`Self-hosted on your machine. Connects via LAN or Private Tunnel.`

---

## 10. Responsive classes that mark desktop-only / mobile-only elements

| Component | Class expression | Meaning |
|---|---|---|
| HarkUnifiedApp → HarkLeftRail wrapper | `hidden md:block` | rail desktop-only (≥768px) |
| HarkUnifiedApp chat body | `md:pl-[324px] md:pr-6` when rail open | desktop offset for rail |
| HarkUnifiedApp jump button | `left-1/2` → `md:left-[calc(50%+150px)]` when rail open | desktop shift |
| HarkUnifiedApp composer | `inset-x-0` → `md:left-[324px] md:right-6` when rail open | desktop shift |
| HarkUnifiedApp left-rail toggle | `hidden … md:flex` | desktop-only |
| HarkTopChrome brand | `hidden … sm:inline-flex` | hidden <640px |
| HarkTopChrome search label + kbd | `hidden sm:inline`; mobile `sr-only sm:hidden` | ≥640px only |
| HarkLeftRail clock aside | `hidden select-none md:block` | desktop-only |
| HarkLeftRail widgets aside | `hidden md:block` (wrapper) + `md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]` | desktop geometry (base `left-4 top-[76px]`) |
| Tasks pane switcher | `flex justify-center md:hidden` | **mobile-only** (≥768px hidden) |
| Tasks columns | `grid gap-8 md:grid-cols-2 md:gap-10` | side-by-side only ≥768px |
| Tasks sections visibility | `mobilePane===x ? 'block' : 'hidden md:block'` | single pane on mobile |
| Projects left rail | `hidden … lg:flex` | desktop-only (≥1024px) |
| Projects right rail | `hidden space-y-4 lg:block` | desktop-only |
| Projects mobile switcher pill | `flex items-center justify-center gap-2 lg:hidden` | **below lg only** |
| Projects scope chip | `hidden justify-center lg:flex` | desktop-only |
| Projects grid | `lg:grid-cols-[260px_minmax(0,1fr)_340px]` | 3-col ≥1024px |
| HeroMockup grid + widget rail | `md:grid-cols-[minmax(0,1fr)_200px]`, `hidden space-y-3 md:block` | widget rail desktop-only |
| Landing nav links | `ml-8 hidden items-center gap-6 md:flex` | ≥768px |
| Landing `Log in` | `hidden … sm:inline-flex` | ≥640px |
| Landing hero padding | `pt-32 md:pt-40`; sections `pt-28 md:pt-36` | desktop sizing |
| Landing how-cards | `grid gap-4 md:grid-cols-3` | 3-col ≥768px |
| Landing watched cards | `grid gap-4 sm:grid-cols-2` | 2-col ≥640px |
| Landing footer | `flex-col … md:flex-row` | row ≥768px |
| Pair main split | `lg:grid-cols-[minmax(0,1fr)_420px]` | 2-col ≥1024px |
| Pair paddings | `px-6 py-6 sm:px-10 sm:py-8` | ≥640px wider |
| FloatingDock (orphaned) | `fixed bottom-6 left-1/2 … md:bottom-auto md:left-6 md:top-1/2 md:-translate-y-1/2 md:translate-x-0 md:flex-col` | bottom bar on mobile, vertical left rail on desktop; `paddingBottom: max(0.375rem, env(safe-area-inset-bottom))`; items `h-11 w-11`, icon `18/1.5`, active bg `color-mix(in srgb, var(--text) 12%, transparent)`, spring `400/30`; labels `Home`, `Chat`, `Settings` → `/agent`, `/agent/chat`, `/agent/settings` |
| HeaderBrand (orphaned) | `fixed left-6 top-6 z-30 … md:left-8 md:top-7` | `text-[15px] font-semibold tracking-heading`, label `Vigil` + spark `h-4 w-4` in `text-[var(--accent)]`, aria `Vigil, go to home` |
| App.tsx mock badge | `fixed bottom-4 left-4 z-50 … md:flex` (hidden) | desktop-only simulation badge: `border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.08em]` = `Simulation mode, no backend` |

**Mobile rendering rules to mirror in RN**
- Left rail: skip entirely (mobile chat has no panels rail; rail mode stays `collapsed`).
- Tasks: show the For You / For Vigil segmented switcher; render only the active column.
- Projects: left/right rails → modal sheet; show the workspace pill switcher.
- Top chrome: hide brand <640px, hide `Search` label and `⌘K` <640px, show icon-only search.
- Chat column keeps `max-w-[760px]`, `pt-28` top inset under the fixed header.

---

## 11. CSS variables consumed by these 17 files

Extracted with `var(--x)` scanning across exactly the inventoried files (38 distinct variables).
`n` = total occurrences. Values are **dark / light** from `styles/tokens.css`.

| Variable | n | Consumed by (abbrev.) | Dark value | Light value |
|---|---|---|---|---|
| `--text` | 120 | nearly all files | `#F5F7FA` | `#141517` |
| `--text-muted` | 108 | nearly all files | `#9CA6BA` | `#515B6B` |
| `--border` | 57 | cards, rows, inputs | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.84)` |
| `--panel-inset-strong` | 30 | rail, tasks, projects, email, hero | `rgba(255,255,255,0.09)` | `rgba(255,255,255,0.78)` |
| `--border-strong` | 26 | hover/focus borders | `rgba(255,255,255,0.20)` | `rgba(20,21,23,0.18)` |
| `--surface-solid` | 23 | inputs, buttons, browser/email surfaces | `#15171C` | `#FFFFFF` |
| `--text-secondary` | 15 | body copy, secondary labels | `#C6CDD8` | `#3B424E` |
| `--panel-inset` | 15 | inspector/inputs/sheet groups | `rgba(255,255,255,0.055)` | `rgba(255,255,255,0.56)` |
| `--btn-primary-bg` | 14 | CTAs, Save, pane switcher active | `#FFFFFF` | `#141517` |
| `--btn-primary-ink` | 14 | CTA text | `#141517` | `#FFFFFF` |
| `--signal-vermilion` | 13 | errors, usage $, destructive, stop | `#E5532D` | `#E5532D` |
| `--chrome-active-bg` | 7 | active tab, verb chips, steer, browser pill | `#FFFFFF` | `#141517` |
| `--chrome-active-ink` | 7 | text on the above | `#141517` | `#FFFFFF` |
| `--font-serif` | 6 | chrome wordmark, greeting, landing hero/CTA, pair lockup | `'Newsreader', Georgia, serif` | same |
| `--tag-urgent-border` | 4 | chat error banner, inspector error, Stop, job Stop | `rgba(229,83,45,0.28)` | `rgba(229,83,45,0.22)` |
| `--tag-urgent-bg` | 4 | same surfaces' fill | `rgba(229,83,45,0.14)` | `rgba(229,83,45,0.10)` |
| `--signal-amber` | 4 | tasks badge dot, job spinner, running dot | `#D97706` | `#D97706` |
| `--shadow` | 3 | avatar, workspace chip, browser card | `0 20px 50px rgba(9,12,20,0.55), 0 4px 14px rgba(9,12,20,0.40)` | `0 20px 50px rgba(20,21,23,0.06), 0 4px 14px rgba(20,21,23,0.03)` |
| `--card-hover` | 3 | rail calendar row, projects list row, prompt chips | `rgba(31,35,42,0.95)` | `rgba(255,255,255,0.88)` |
| `--verb-pill-secondary-bg` | 3 | email Edit Draft/Deny, projects Cancel | `rgba(255,255,255,0.08)` | `rgba(20,21,23,0.05)` |
| `--verb-pill-secondary-text` | 3 | same button text | `#F5F7FA` | `#141517` |
| `--card` | 2 | suggestion chips, load-earlier button | `rgba(21,23,28,0.92)` | `rgba(255,255,255,0.74)` |
| `--surface` | 2 | browser viewport bg, checkbox tick ink | `#15171CE0` | `rgba(255,255,255,0.74)` |
| `--verb-pill-secondary-hover-bg` | 2 | email secondary button hover | `rgba(255,255,255,0.14)` | `rgba(20,21,23,0.09)` |
| `--panel-bg` | 1 | chat workspace chip | `rgba(24,30,44,0.56)` | `rgba(255,255,255,0.50)` |
| `--chrome-inactive` | 1 | inactive nav tab | `rgba(255,255,255,0.55)` | `#515B6B` |
| `--chrome-control-border` | 1 | avatar ring | `rgba(255,255,255,0.18)` | `rgba(255,255,255,0.80)` |
| `--avatar-bg` | 1 | avatar fill | `#141517` | `#141517` |
| `--avatar-fg` | 1 | avatar initials | `#FFFFFF` | `#FFFFFF` |
| `--hark-card-fg` | 1 | search modal close icon | `#F5F7FA` | `#141517` |
| `--signal-emerald` | 1 | completed status dot | `#16A34A` | `#16A34A` |
| `--cloud-1` | 1 | ambient cloud 1 (also body gradient) | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.94)` |
| `--cloud-2` | 1 | ambient cloud 2 (also body gradient) | `rgba(255,255,255,0.05)` | `rgba(238,243,249,0.62)` |
| `--cloud-3` | 1 | ambient cloud 3 | `rgba(255,255,255,0.07)` | `rgba(255,255,255,0.78)` |
| `--horizon` | 1 | ambient depth overlay | `rgba(9,12,20,0.72)` | `rgba(20,21,23,0.10)` |
| `--grain-opacity` | 1 | ambient grain | `0.04` | `0.025` |
| `--accent` | 1 | HeaderBrand spark | `#FFFFFF` | `#141517` |
| `--bg-from` | 1 | HeroMockup bottom fade (also body + `.top-fade`) | `#212A40` | `#6991BB` |

### 11.1 Consumed indirectly (through classes/utilities, not `var()` in these files)

| Variable | Via |
|---|---|
| `--hark-card-bg`, `--hark-card-border` | every `.hark-card` usage (blur 24px, shadow `0 16px 40px rgba(9,12,20,0.16)`) |
| `--chrome-pill-bg`, `--chrome-pill-border`, `--shadow-rim` | every `.chrome-pill` usage |
| `--card`, `--border`, `--card-hover`, `--shadow` | `.card` (hero mockup window, FAQ rows) |
| `--glass`, `--text` (border mix), `--shadow` | `.glass` (FloatingDock) |
| `--bg-from` | `.top-fade` (chat scroll scrim) |
| `--panel-bg`, `--panel-border`, `--shadow`, `--shadow-rim` | `.rail-card` (not used by these files) |
| `--r-squircle-sm` (18px) | `.squircle-row` (RecommendationRow) |
| `--font-sans` | body / default text everywhere |
| `--font-mono` | `font-mono` utility (pair code input, run-id spans) |
| `--letter-spacing-heading` (-0.015em) | `tracking-heading` (HeaderBrand) and all `h1–h6` |
| `--bg-mid`, `--bg-to`, `--cloud-1`, `--cloud-2` | body background layers |
| `--ease-spring` | transitions of `.card`, `.btn`, `body` |
| `--focus-ring` | `:focus-visible` outlines on every button/link |
| `--signal-*`, `--text`, `--border` | `color-mix(...)` inline usages already counted above |

### 11.2 Motion constants to reproduce

| Context | Spring / timing |
|---|---|
| Active tab indicator | spring `stiffness 500, damping 35` |
| Search modal | spring `stiffness 500, damping 35`, scale 0.95→1, y -10→0 |
| Profile sheet | spring `stiffness 450, damping 32`, scale 0.94→1, y 16→0 |
| FloatingDock | spring `stiffness 400, damping 30`; tap 0.88, hover 1.08 |
| HeroMockup cards | spring `stiffness 320, damping 24`; entrance `120/20`, delay 0.5 s |
| Landing reveal | spring `stiffness 140, damping 20`, y 28, viewport once 0.3 |
| Landing bounce (FAQ chevron, buttons) | spring `stiffness 260, damping 17` |
| Headline rotate | 4200 ms; word stagger 0.055 s; exit 0.26 s easeIn |
| CountUp | 900 ms ease-out cubic |
| Ambient drift | 18 s ease-in-out infinite; delays 0 / -5 s / -10 s |
| Cloud color transitions | `transition-colors duration-700` |
| FAQ/detail expand | `height 0→auto`, 0.26 s (FAQ) / 0.24 s (mockup), ease `[0.4,0,0.2,1]` |
| Hover scale conventions | pills `1.01–1.05`, cards `1.005`, active press `0.95–0.99` |
