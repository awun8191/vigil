# VIGIL web — Settings & Widget UI inventory (build spec for React Native)

Read-only inventory of the web settings + widget surfaces. Every Tailwind value is copied
verbatim from source so it can be ported to RN styles 1:1 (Tailwind v4: 1 unit = 1px;
`h-9`=36px, `h-11`=44px, `h-12`=48px, `h-1.5`=6px, `h-4`=16px, `h-5`=20px, `gap-8`=32px,
`gap-3.5`=14px, `gap-2.5`=10px, `p-5`=20px, `p-6`=24px, `px-3.5`=14px, `py-3.5`=14px,
`text-[13.5px]` etc. are literal px). Breakpoints: `sm`=640px, `md`=768px, `lg`=1024px.

Sources: `web/src/routes/SettingsRoute.tsx` (9), `web/src/components/settings/SettingsPage.tsx`
(352), `web/src/components/settings/sections.tsx` (3717), `web/src/components/widgets/
{registry.tsx,A2UISurface.tsx,FallbackCard.tsx,microAppTheme.ts}`, `web/src/components/ui/
{ModelPicker,NotificationCard,DocumentModal,SourceAvatar}.tsx`, plus the containers that give
widgets their chrome: `web/src/components/home/WidgetsRail.tsx` (149) and
`web/src/components/hark/HarkLeftRail.tsx` (446), and `web/src/styles/tokens.css` (735).

---

## 1. Settings shell layout

### 1.1 Routing & responsive fork
- Route `/agent/settings/:section`; `SettingsRoute` renders only `<SettingsPage/>`.
- `MOBILE_QUERY = '(max-width: 1023px)'` → **≥1024px desktop shell, ≤1023px mobile shell**.
- Desktop with no/unknown `section` → `<Navigate to="/agent/settings/appearance" replace/>`.
- Section→nav alias map: `personalization→memory`, `watching→connectors`,
  `profile|notifications|account|voice→appearance`.

### 1.2 Desktop shell (exact classes)
```
<div class="relative min-h-dvh w-full">
  <HarkTopChrome activeTab={null} showSearch={false} .../>
  <main class="mx-auto grid w-full max-w-[1340px] gap-8 px-4 pb-16 pt-24
               sm:px-6 sm:pt-28 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start">
    <aside aria-label="Settings navigation" class="space-y-4"> ... </aside>
    <section class="min-w-0" key={section}> {body} </section>
  </main>
</div>
```
- Content max width **1340px**, column gap **32px**, page pad **16px → sm:24px**,
  top pad **96px → sm:112px**, bottom **64px**.
- **Sidebar column = 290px** only at `lg` (≥1024px); below lg it stacks (single column).
- Nothing in the aside is sticky — the aside/section are ordinary grid children; the only
  sticky element is the mobile header (§1.4). Top chrome comes from shared `HarkTopChrome`.
- Sidebar profile block: `flex items-center gap-3 px-1`;
  avatar `grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--avatar-bg)]
  text-[13px] font-semibold text-[var(--avatar-fg)]` (initials or `UserRound size=17
  strokeWidth=1.6`);
  name `truncate text-[14px] font-semibold text-[var(--text)]`;
  subtitle `truncate text-[12px] text-[var(--text-muted)]` = `` `${device_name||'This device'} · Self-hosted` ``.

### 1.3 Section nav (grouped cards)
- Wrapper: `space-y-3.5` (14px between group cards).
- Group card: `<ul class="hark-card divide-y divide-[var(--border)] rounded-[26px] px-4 py-1.5">`
  (`hark-card` = `background:var(--hark-card-bg); border:1px solid var(--hark-card-border);
  border-radius:28px? no — 26px from utility; box-shadow:0 16px 40px rgba(9,12,20,.16);
  backdrop-filter:blur(24px)`).
- Groups in order: `['appearance','usage']`, `['agents','memory','connectors','skills']`,
  `['security']`.
- Nav row (`SettingsNavRow`): `NavLink` →
  `flex h-12 items-center gap-3.5 rounded-[16px] px-2 text-[14.5px] font-medium
   transition-colors`; active `text-[var(--text)]`, inactive `text-[var(--text-secondary)]
   hover:text-[var(--text)]`; icon `size=17 strokeWidth=1.65`; label `flex-1 truncate`;
  active trailing **6px dot** `h-1.5 w-1.5 rounded-full bg-[var(--text)]`, otherwise
  `ChevronRight size=15 strokeWidth=1.8 text-[var(--text-muted)]`.
- Last group gets an extra `<li>` "Dark Appearance" row (same h-12/px-2/14.5px/17px Moon icon)
  with the dark toggle.
- DarkToggle = shared `ToggleSwitch` geometry (§3.5).

### 1.4 Mobile shell (≤1023px)
```
<div class="relative min-h-dvh w-full px-4 pb-12">
  <div aria-hidden class="top-fade pointer-events-none fixed inset-x-0 top-0 z-20 h-24"/>
  <header class="pointer-events-none sticky top-0 z-30 -mx-4 flex items-center
                 justify-between px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
    [back pill | title | close pill]
  </header>
  <main class="pt-2"> {children} </main>
</div>
```
- Pills (`PILL_BTN`): `chrome-pill flex h-11 w-11 shrink-0 items-center justify-center
  rounded-full text-[var(--text)] transition-transform duration-200 active:scale-95`,
  icons `ChevronLeft`/`X` `size=18 strokeWidth=1.75`, aria "Back"/"Close settings".
- Title: `truncate px-3 text-center text-[17px] font-semibold tracking-[-0.01em]
  text-[var(--text)]` = the active nav label.
- Mobile index (no section): avatar `grid h-14 w-14 ... rounded-full bg-[var(--avatar-bg)]
  text-[16px] font-semibold text-[var(--avatar-fg)]` (fallback `UserRound size=22
  strokeWidth=1.6`), name `truncate text-[26px] font-normal leading-tight tracking-[-0.02em]
  text-[var(--text)]` with `fontFamily: var(--font-serif)`, sub `truncate text-[13px]
  text-[var(--text-muted)]` = `` `${device_name||'This device'} · Self-hosted` ``, block
  `flex items-center gap-3.5 pb-6 pt-2`, then the same grouped nav cards; header has no back
  pill (spacer `h-11 w-11`).
- Mobile has **no** HarkTopChrome and no sidebar; the section h2 is hidden on mobile (§6).

### 1.5 Section page wrappers (content column)
- `AppearanceSection` body container: `hark-card max-w-xl space-y-5 rounded-[26px] p-5 sm:p-6`.
- `SecuritySection` / `UsageSection` / `AgentsSection`: `max-w-2xl space-y-6`.
- `ProfileSection` / `AccountSection`: `max-w-xl`. `ConnectorsSection`: `space-y-8`.
- `MemorySection`: `space-y-6`. `SkillsSection`: `space-y-6`.
- `PersonalizationSection`: `space-y-8`. Appearance composite wrapper: `space-y-10`.

---

## 2. Settings sections & subsections (order = on-screen order)

Nav order (7 items, exact labels): **System Preferences**, **Usage & Runtime**, **Agents**,
**Memory & Identity**, **Connectors & MCP**, **Skills**, **Approvals & Sandbox**,
then the static **Dark Appearance** toggle row.

| # | Route id | Nav label | Rendered body → heading | Purpose (one line) |
|---|---|---|---|---|
| 1a | `appearance` | System Preferences | h2 "System Preferences" (lg-only) | Theme polarity + reasoning-details toggle for this device. |
| 1b | (same) | — | h3 "Profile" | Preferred name synced to `USER.md`; shows Active Name / User ID. |
| 1c | (same) | — | h3 "Notifications & Polling" | Read-only poll cadence + Backend/Database delivery status dots. |
| 1d | (same) | — | h3 "Account" | Mode, User ID, Devices facts (one backend account). |
| 1e | (same) | — | h2 "Voice" | Explains composer mic input; nothing configurable yet. |
| 2 | `usage` | Usage & Runtime | h2 "Usage & Runtime" | AI model picker + spend cap / run cap / timeout / sandbox memory facts. |
| 2a | (same) | — | card h4 "AI Model" | Pick active provider/model, manage provider API keys. |
| 2a-i | (same) | — | modal "Select AI Model" | Provider tabs + searchable model list + refresh. |
| 3 | `agents` | Agents | h2 "Agents" | Reasoning depth, loop ceilings/TTLs, recommender, background jobs. |
| 3a | (same) | — | card h4 "Reasoning Depth" | Main vs subagent reasoning effort radio pills. |
| 3b | (same) | — | form h4 "Agent Loops & TTLs" | 4 numeric tiles: iterations + TTLs, Reset/Save. |
| 3c | (same) | — | card h4 "Proactive Recommender & Escalation" | Daily recommender toggle, effort, escalation mode. |
| 3d | (same) | — | card h4 "Background Tasks Monitor" | Queue stat tiles, job filter tabs, job list + cancel. |
| 4 | `memory` | Memory & Identity | h2 "Memory & Identity" | Curated markdown cards, semantic recall stats, similarity search. |
| 4a | (same) | — | card kicker "Curated Markdown" | SOUL/USER/MEMORY buttons with char-budget bars (tap to edit). |
| 4b | (same) | — | card kicker "Semantic Recall" | Indexed chunk count + "30d half" time decay. |
| 4c | (same) | — | card h3 "Long-Term Semantic Memory" | Search pill + top-50% re-ranked hit list. |
| 4d | (same) | — | DocumentModal | Full editor for SOUL/USER/MEMORY. |
| 5 | `connectors` | Connectors & MCP | h2 "Connectors & MCP" (+search pill) | OAuth accounts, MCP presets, custom MCP, services, browser driver. |
| 5a | (same) | — | card h3 "Connectors" | Linked OAuth accounts + Connect Gmail. |
| 5b | (same) | — | h3 "1-Click MCP Preset Gallery" | Preset MCP cards with Connect + required-key footer. |
| 5c | (same) | — | "Custom MCP Server Studio" (disclosure) | Register stdio/sse MCP server by hand. |
| 5d | (same) | — | h4 "Connected MCP Servers (n)" | Expandable server rows with per-tool permission pills. |
| 5e | (same) | — | h3 "Service Connectors" | PostgreSQL (Required) + Groq/Linode key cards. |
| 5f | (same) | — | section h3 "Default Browser & CUA Driver" | Default driver select + 3 driver checkboxes. |
| 6 | `skills` | Skills | h2 "Skills" (+Install from Git) | Search/filter/toggle skills; install from pinned Git commit. |
| 7 | `security` | Approvals & Sandbox | h2 "Approvals & Sandbox" | Sandbox internet toggle, paired device, approval defaults. |
| L1 | `personalization` | (alias→memory) | h2 "Personalization & Memory" (22px) | Legacy: SOUL/USER/MEMORY editors + engine tier facts. |
| L2 | `watching` | (alias→connectors) | h2 "Watching" (22px) | Empty-state placeholder for watched items. |
| L3 | `profile`,`notifications`,`account`,`voice` | (alias→appearance) | as rows 1b–1e | Legacy deep links into the appearance composite. |

`SectionHeading` (desktop-only, exact): with action →
`mb-4 flex flex-wrap items-center justify-between gap-4 lg:mb-5`; without action →
`hidden lg:mb-5 lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-4`.
Inner h2: `hidden text-[32px] font-normal leading-[1.12] tracking-[-0.02em]
text-[var(--text)] lg:block` + `fontFamily:'var(--font-serif)'`.
Sub-headings: h3 `mb-2 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]`;
card h4 `text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]`;
legacy h2 `text-[22px] font-semibold tracking-[-0.015em]`.
`Blurb`: `mb-6 max-w-2xl text-[13.5px] leading-relaxed text-[var(--text-muted)]`.

---

## 3. Form control inventory

### 3.1 Standard text input
`w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)]
px-3 py-2 text-[12.5px|13px|13.5px] text-[var(--text)] outline-none
focus:border-[var(--border-strong)]`, placeholder `text-[var(--text-muted)]`.
= radius 12, height ≈34–38px (py-2 = 8+8 + line), border 1px `--border` → focus `--border-strong`.
Used for: Preferred Name (13.5px, px-3.5), custom MCP name/command (12.5px),
skills URL/SHA (`text-sm` = 14px), secret field (below).

### 3.2 Search pill (`SearchPill`) — Connectors / Memory / Skills / model search
`chrome-pill flex h-12 w-full items-center gap-3 rounded-full px-5 transition-colors
 focus-within:border-[var(--border-strong)]`;
icon `Search size=16 strokeWidth=1.75 text-[var(--text-muted)]`;
input `w-full min-w-0 bg-transparent text-[14px] text-[var(--text)] outline-none
placeholder:text-[var(--text-muted)] [&::-webkit-search-cancel-button]:hidden`;
clear btn `flex h-6 w-6 ... rounded-full text-[var(--text-muted)]
hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]` + `X size=13 strokeWidth=1.8`.
`chrome-pill` = `background:var(--chrome-pill-bg); border:1px solid var(--chrome-pill-border);
box-shadow:var(--shadow),var(--shadow-rim); backdrop-filter:blur(24px) saturate(150%)`.

### 3.3 Select (only one in the codebase)
`w-full max-w-md rounded-[12px] border border-[var(--border)]
bg-[var(--panel-inset-strong)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none`
— "Default browser driver" with 5 `<option>`s (auto/cdp/firecrawl/mcp/disabled).

### 3.4 Textareas
- SOUL inline form: `mt-3 w-full rounded-lg border border-[var(--border)]
  bg-[var(--surface-solid)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]
  outline-none focus:border-[var(--text)]`, `rows=10`.
- Memory entry edit: `w-full rounded-[14px] border border-[var(--border)]
  bg-[var(--surface-solid)] p-3 font-mono text-[12.5px] ... focus:border-[var(--border-strong)]`,
  `rows=3`.
- Document modal editor: `scroll-soft min-h-0 w-full flex-1 resize-none bg-transparent
  text-[14.5px] leading-[1.75] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]`.

### 3.5 Toggle switch (`ToggleSwitch`, also `DarkToggle`)
Track `relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full
transition-colors disabled:opacity-50`; on `bg-[var(--btn-primary-bg)]`, off
`bg-[color-mix(in_srgb,var(--text)_18%,transparent)]`;
Knob `inline-block h-5 w-5 rounded-full transition-transform`; on
`translate-x-[21px] bg-[var(--btn-primary-ink)]`, off `translate-x-[3px] bg-white`.
`role="switch"` + `aria-checked`. **44×26 track, 20×20 knob, 3px→21px travel.**

### 3.6 Segmented pill tabs (`SegmentedTabs`) — Usage/Connectors/Skills/model modal
Container `grid w-full grid-flow-col auto-cols-fr items-center gap-1 rounded-full
border border-[var(--border)] bg-[var(--panel-inset-strong)] p-1`.
Tab `inline-flex h-9 min-w-0 items-center justify-center truncate rounded-full px-2.5
text-[12.5px] font-medium transition-all sm:px-3.5 sm:text-[13px]`;
active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm`;
inactive `text-[var(--text-muted)] hover:bg-[var(--panel-inset)] hover:text-[var(--text)]`.

### 3.7 Small radio pills (reasoning / recommender / escalation)
Container `inline-flex shrink-0 items-center rounded-full bg-[var(--panel-inset-strong)]
p-1 gap-0.5`; pill `h-7 rounded-full px-3 text-[12px] font-medium transition-colors`
active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm`, else
`text-[var(--text-muted)] hover:text-[var(--text)]`. Options: Low/Medium/High
(hints "Fastest turns"/"Balanced"/"Deep reasoning"), dry-run/live (`capitalize`).

### 3.8 Theme radio tiles (Surface Polarity)
`grid grid-cols-2 gap-2.5` radiogroup; tile `flex h-11 items-center justify-center
rounded-[14px] text-[13px] font-medium transition-all`; active
`bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm`, inactive
`bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]`.
Labels: **"Light · Day Sky"**, **"Dark · Dusk Slate"**.

### 3.9 Numeric metric tile (`ConfigMetricTile`) — no sliders anywhere
`group block rounded-[18px] border border-transparent bg-[var(--panel-inset-strong)]
px-4 py-3.5 transition-colors focus-within:border-[var(--border-strong)]`;
label `text-[12px] font-medium text-[var(--text-muted)]`; hint `text-[11px] font-medium
tabular text-[var(--text-muted)]`; number input `w-full min-w-0 bg-transparent
text-[22px] font-normal leading-none tracking-[-0.02em] tabular text-[var(--text)]
outline-none` + `fontFamily:'var(--font-serif)'`; unit `text-[12px] font-medium
text-[var(--text-muted)]`. Units: turns/turns/sec/sec.

### 3.10 Checkboxes (browser drivers)
`mt-0.5 h-4 w-4 rounded accent-[var(--btn-primary-bg)]` inside a
`flex items-start gap-2.5 rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3
cursor-pointer transition-colors hover:bg-[var(--card-hover)]` label; label
`text-[12.5px] font-medium text-[var(--text)]`, desc `text-[11px] text-[var(--text-muted)]`.

### 3.11 Secret field + credential dialog
Password input: `w-full rounded-[12px] border border-[var(--border)]
bg-[var(--panel-inset-strong)] px-3 py-2 font-mono text-xs text-[var(--text)]
outline-none focus:border-[var(--border-strong)]`, placeholder **"Paste secret token..."**.
Dialog: overlay `fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4
backdrop-blur-sm`; form `hark-card w-full max-w-md space-y-4 rounded-[26px]
bg-[var(--surface-solid)] p-6`; h3 `text-[17px] font-semibold text-[var(--text)]`;
key line `font-mono text-[11.5px] text-[var(--text-muted)]`; close btn 32px circle;
saved note `rounded-[12px] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12px]`;
buttons row `flex items-center justify-between gap-2 pt-1`.

### 3.12 Buttons (all pill-shaped; heights are the spec)
- **Primary**: `h-9 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12.5px]
  font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90
  disabled:opacity-40|45|50|35`. (h-10 variants: "Refresh" in modal, "Install from Git";
  h-11 variant: modal Save/Done `px-5 text-[13.5px] ... shadow-sm hover:scale-[1.02]
  active:scale-95`; h-11 full-width: "Add Entry" `px-5 text-[12.5px]`.)
- **Quiet/secondary**: `h-8 rounded-full bg-[var(--panel-inset-strong)] px-3 text-[12px]
  font-medium text-[var(--text-muted)] hover:text-[var(--text)]` (Refresh, Reset).
- **Ghost/border**: `h-8 rounded-full border border-[var(--border)] px-3.5 text-[12px]
  font-medium text-[var(--text-muted)] hover:text-[var(--text)]` (Cancel in entry edit).
- **Danger**: `h-9|h-8 rounded-full bg-[var(--tag-urgent-bg)] px-4|px-3 text-[12.5px|11.5px]
  font-semibold text-[var(--signal-vermilion)] hover:opacity-85 disabled:opacity-40`
  (Unpair device, Cancel job, Disconnect).
- **Icon-only**: `rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]
  disabled:opacity-40` (refresh/trash) or `flex h-8 w-8 ... rounded-full
  hover:bg-[var(--tag-urgent-bg)] hover:text-[var(--signal-vermilion)]` (destructive).
- **SOUL square buttons**: `rounded-lg bg-[var(--text)] px-4 py-2 text-xs font-medium
  text-[var(--surface)]` and `rounded-lg border border-[var(--border)] px-3.5 py-2
  text-xs font-medium text-[var(--text-muted)]`.
- **Preset/connect chips**: `rounded-full px-3.5 py-1.5 text-[12px] font-semibold`
  active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] hover:scale-[1.02]`,
  done `bg-[var(--panel-inset-strong)] text-[var(--text-muted)] disabled:opacity-75`.

### 3.13 Read-only rows (`FieldList` / `Row` / `StatusLine`)
- `dl.hark-card divide-y divide-[var(--border)] rounded-[24px] px-5 py-3`.
- Row: `flex items-baseline justify-between gap-4 py-3 text-[13.5px] first:pt-1 last:pb-1`;
  dt `text-[var(--text-muted)]`, dd `min-w-0 truncate text-right font-medium tabular
  text-[var(--text)]`.
- StatusLine: `flex items-center justify-between rounded-[16px]
  bg-[var(--panel-inset-strong)] px-4 py-3`; name `text-[13.5px] font-medium`; right side
  `flex items-center gap-2.5 text-[12px] text-[var(--text-muted)]` with a 6px dot.

### 3.14 `ModelPicker` (ui, combobox)
Trigger `flex h-10 w-full items-center justify-between gap-2 rounded-full
border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-[13px] font-medium
text-[var(--text)] transition-colors hover:border-[var(--border-strong)]
disabled:opacity-50`; provider kicker `text-[11px] font-medium uppercase
tracking-[0.06em] text-[var(--text-muted)]`; chevron 15px (rotate-180 when open).
Panel `absolute left-0 right-0 z-50 mt-2 overflow-hidden rounded-[22px]
border border-[var(--border-strong)] bg-[var(--surface-solid)] p-2 shadow-[var(--shadow)]`;
search row `mb-2 flex h-9 items-center gap-2 rounded-[12px]
bg-[color-mix(in_srgb,var(--text)_5%,transparent)] px-3`, input `text-[12.5px] font-medium`,
placeholder **"Search models..."**; list `max-h-64 space-y-2 overflow-y-auto`;
group label `px-2.5 pb-0.5 pt-1 text-[10.5px] font-medium uppercase tracking-[0.08em]
text-[var(--text-muted)]`; option `flex w-full items-center justify-between rounded-[12px]
px-3 py-2 text-left text-[13px] font-medium` selected
`bg-[color-mix(in_srgb,var(--text)_9%,transparent)] text-[var(--text)]`, else
`text-[var(--text-secondary)] hover:bg-[color-mix(in_srgb,var(--text)_5%,transparent)]`;
empty copy **"No matching models"** (`px-3 py-4 text-center text-[12px]`).
Placeholder prop default **"Select model"**.

---

## 4. Widget surfaces

### 4.1 `WidgetView` (registry.tsx) — what a widget card shows
- Parses `widgetSchema` (zod); **any parse failure → `<FallbackCard/>`**, never blank.
- Payload: `version 'v0.9'`, `catalog_id 'urn:vigil:a2ui:catalog:panels:v1'`,
  `size sm|md|lg` (default `md`), `icon` (nullable), `root` id, 1–16 components,
  `data_model`. Allowed components: Column, Row, Divider, Metric, Sparkline, ProgressBar,
  Badge, KeyValueList, DataTable, Text, CheckList, Button, TextField, ChoiceGroup.
- Header row: `flex items-center justify-between gap-2`; left `flex min-w-0 items-center
  gap-2 text-[13.5px] font-semibold text-[var(--text)]` with optional icon
  (`shrink-0 text-[var(--text-muted)]`, `Icon size=15 strokeWidth=1.6`, default
  `LayoutDashboard`), title `truncate`; right trailing slot `flex shrink-0 items-center
  gap-0.5`. Body `mt-3` → `<A2UISurface/>`.
- `FallbackCard`: title `truncate pr-6 text-sm font-medium`;
  body `mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]` =
  **"This panel needs a newer app version to render. Updated {updatedAt}."**

### 4.2 Container chrome (where the card lives)
- **WidgetsRail (home right rail)**: wrapper `flex flex-col gap-4`;
  section `hark-card rounded-[26px] p-5 sm:p-6`, animated slide-in
  (`opacity 0→1, y 12→0, 0.4s easeOut, delay .04s`).
  Header: title **"Your panels"** `text-[16px] font-semibold tracking-[-0.015em]
  text-[var(--text)]` + **6px dot** `h-1.5 w-1.5 rounded-full bg-[var(--text)]`.
  List `scroll-soft mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5`.
  Each widget wrapper: `overflow-hidden rounded-[16px] bg-[var(--panel-inset-strong)] p-4`
  (radius 16, pad 16, inset-strong surface). Trailing buttons: `MessageSquarePlus` /
  `X`, `size=13 strokeWidth=1.75`, `rounded-full p-1 text-[var(--text-muted)]
  transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)]
  hover:text-[var(--text)]`, delete `disabled:cursor-default disabled:opacity-50`.
  Second section **"Pinned"** (same header, count `text-[12px] font-medium tabular`).
- **HarkLeftRail (left rail)**: rail `scroll-soft fixed left-4 top-[76px] z-30 flex
  max-h-[calc(100dvh-11rem)] w-[300px] max-w-[calc(100vw-2rem)] flex-col gap-3
  overflow-y-auto pb-2 pr-1 md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]`
  (desktop **300px** wide). Kicker row `flex items-center justify-between px-1.5` with
  label **"Your Panels"** `text-[11px] font-semibold uppercase tracking-[0.09em]
  text-[var(--text-muted)]` + 6px dot `bg-[var(--text)]`.
  Widget sections `hark-card rounded-[26px] p-4`; preset panels add
  `cursor-pointer transition-transform hover:scale-[1.005]`.
  Trailing buttons identical but hover bg is `hover:bg-[var(--panel-inset)]`, icon
  `size=13 strokeWidth=1.7`.

### 4.3 Kicker styles (all small uppercase labels)
- Rail kicker: `text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]`.
- Card kicker (Delivery Status / Connected MCP Servers): `text-[11.5px] font-semibold
  uppercase tracking-[0.08em] text-[var(--text-muted)]`.
- NotificationCard meta: `text-[11px] font-semibold uppercase tracking-[0.1em]
  text-[var(--text-muted)]`.
- Preset transport kicker: `text-[11px] font-medium uppercase tracking-[0.06em]
  text-[var(--text-muted)]`.
- Doc-card kicker row: `text-[11px] font-semibold uppercase tracking-[0.09em]`.

### 4.4 Indicator dots (all `h-1.5 w-1.5 rounded-full` = 6px)
- White/ink dot `bg-[var(--text)]` = "live/present" (nav active, card headers,
  semantic-recall header, connectors-linked).
- Status/queue dots: `var(--signal-emerald)` completed/ok/active-model,
  `var(--signal-vermilion)` failed/offline, `var(--signal-amber)` locked/running,
  `var(--text-muted)` pending/neutral.
- Key chips: emerald = configured, amber = public/free tier, muted = no key; modal key
  button adds vermilion when neither.

### 4.5 Widget loading / error / empty / hover states
- Loading: `rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px]
  leading-relaxed text-[var(--text-muted)]` = **"Loading panels..."**.
- Error: same box → **"Panels are unavailable right now."** + button **"Retry"**
  `mt-1.5 text-[13px] font-medium text-[var(--text)] hover:underline`.
- Empty: **"No panels yet. Ask Vigil to track something from chat."**
- Widget hover: only the trailing icon buttons change (bg color-mix 8% / `--panel-inset`,
  icon muted→text); the panel itself has no hover in the home rail (left-rail preset
  panels do `hover:scale-[1.005]`).
- Delete pending: `disabled:opacity-50 disabled:cursor-default`.
- Motion: rail sections slide `y:12→0` 0.4s easeOut (0.2s if reduced motion), delays
  0.04s / 0.08s.

### 4.6 `A2UISurface` component chrome (inside the panel)
- Wrapper `rail-inset` = `background:var(--panel-inset); border:1px solid
  color-mix(in srgb, var(--panel-border) 70%, transparent)`; sub-tiles use
  `rounded-[14px] px-3 py-2.5`.
- **Metric**: label `text-[11px] font-medium text-[var(--text-muted)]`; value
  `text-[24px] font-semibold leading-none tracking-[-0.03em] tabular text-[var(--text)]`;
  delta pill `rounded-full px-2 py-0.5 text-[11px] font-medium tabular` + tone badge;
  `N%` value renders a progress bar `h-1.5 rounded-full` track
  `bg-[color-mix(in_srgb,var(--text)_10%,transparent)]`, fill tone stroke,
  `transition-all duration-300`; caption `text-[11.5px] leading-snug text-[var(--text-secondary)]`.
- **Sparkline**: `rail-inset space-y-1.5 rounded-[14px] p-3`, label `text-[11px]` muted,
  svg `h-11 w-full` (220×44 viewBox), polyline stroke tone, `strokeWidth=2`, round caps;
  <2 points → **"No trend data"** (`text-xs` muted).
- **ProgressBar**: same rail-inset tile, row `text-[11.5px]` (label muted / pct
  `font-medium tabular`), bar `h-1.5 rounded-full` + tone fill.
- **Badge**: `inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium`.
- **KeyValueList**: `rail-inset divide-y divide-[var(--border)] rounded-[14px] px-3 py-1.5`;
  compact row `flex items-baseline justify-between gap-3 py-1.5` (dt `text-[11.5px]` muted,
  dd `text-[12px] font-medium tabular` + tone text); long row dt uppercase `text-[10.5px]
  font-semibold tracking-[0.06em]`; empty **"No items yet."**
- **DataTable**: `rail-inset overflow-x-auto rounded-[14px] p-2`, table `text-[12px]`,
  th `border-b border-[var(--border)] px-2 py-1 text-left text-[11px] font-medium
  text-[var(--text-muted)]`, td `px-2 py-1.5 align-top`; empty **"No rows yet."**
- **Text emphasis map**: hero `text-[14.5px] font-semibold tracking-[-0.01em]`,
  primary `text-[13.5px] font-semibold leading-snug`, secondary `text-[12px]
  leading-relaxed text-[var(--text-muted)]`, muted `text-[11px] leading-snug muted`,
  mono `font-mono text-[11px] muted`.
- **CheckList**: `rail-inset divide-y divide-[var(--border)] rounded-[14px] px-3 py-1`;
  box `mt-0.5 flex h-4 w-4 rounded-[5px] border` done `border-[var(--text)]
  bg-[var(--text)] text-[var(--surface-solid)]` (Check 10px/2.6), undone
  `border-[var(--border-strong)]`; text `text-[12px]` done→muted+line-through,
  else `font-medium text-[var(--text)]`; empty **"No tasks yet."**
- **TextField**: label `text-[12.5px] font-medium text-[var(--text)]`; input
  `w-full rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)]
  py-2.5 pl-4 pr-9 text-[13px] ... focus:border-[var(--border-strong)] disabled:opacity-60`
  + Pencil 13px at `right-3.5`; default placeholder **"Type your answer..."**.
- **ChoiceGroup**: label `text-[13px] font-semibold`; option `flex items-center
  justify-between gap-3 rounded-[14px] px-4 py-3 text-left transition-all`; selected
  `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-xs`, else
  `bg-[var(--panel-inset-strong)] hover:bg-[var(--card-hover)]`; "Recommended" chip
  `rounded-full px-2 py-0.5 text-[10px] font-semibold`; description `text-[11.5px]
  leading-snug` (selected: `opacity-75`); indicator 4px circle (single) / `rounded-[4px]`
  (multi), Check 13px/2.5.
- **Button**: base `inline-flex items-center justify-center rounded-full px-3.5 py-1.5
  text-[12px] font-semibold transition-all disabled:opacity-45`;
  primary `h-9 bg-[var(--btn-primary-bg)] px-5 text-[var(--btn-primary-ink)]
  hover:scale-[1.01] active:scale-[0.98]`; secondary `h-9 border border-[var(--border)]
  bg-[var(--panel-inset-strong)] px-4 text-[var(--text)] hover:bg-[var(--card-hover)]`;
  ghost `h-9 px-3 text-[var(--text-muted)] hover:text-[var(--text)]`.
- **Divider**: `border-t border-[var(--border)]`. Gaps: tight `space-y-2`/`gap-1.5`,
  normal `space-y-3`/`gap-2`, relaxed `space-y-3.5`/`gap-3`. Max render depth 3.
- Tone map: text → accent/neutral `--text`, positive `--signal-success-text`, warning
  `--tag-decision-text`, danger `--tag-urgent-text`; badge → accent/neutral
  `--panel-inset-strong`(+`--text-secondary`), positive `--signal-success-bg/-text`,
  warning `--tag-decision-bg/-text`, danger `--tag-urgent-bg/-text`; stroke → positive
  `--signal-emerald`, warning `--tag-decision-text`, danger `--tag-urgent-text`, neutral
  `--text-muted`, accent `--text`.
- `microAppTheme.ts` bridges host tokens into iframes: `--bg, --surface, --surface-solid,
  --panel-bg, --panel-border, --panel-inset, --panel-inset-strong, --card, --text,
  --text-secondary, --text-muted, --border, --border-strong, --accent, --accent-ink,
  --accent-soft, --btn-primary-bg, --btn-primary-ink, --font-sans, --r-inner, --r-control,
  --r-card`, base `font-size:13px; line-height:1.45`.

### 4.7 `NotificationCard` (shared card shell; used by chat/proactivity surfaces)
- Shell: `card rounded-squircle-card overflow-hidden` + optional 3px urgency rail
  `border-l-[3px] !border-l-[var(--urgency-critical|high|medium|low)]`.
  `.card` = `background:var(--card); border:1px solid var(--border); box-shadow:var(--shadow),
  var(--shadow-rim); backdrop-filter:blur(30px) saturate(140%)`; `:hover` →
  `background:var(--card-hover)`. `.rounded-squircle-card` = `border-radius:var(--r-card)`
  (28px) + `corner-shape: squircle`.
- Header `px-4 py-3.5 md:px-5`, row `flex w-full items-center gap-3.5`;
  meta + proactivity tag; title `mt-0.5 block truncate text-[15px] font-semibold
  leading-snug tracking-[-0.01em] text-[var(--text)]`;
  proactivity tag `rounded-full border border-[var(--tag-proactive-border)]
  bg-[var(--tag-proactive-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase
  tracking-[0.06em] text-[var(--tag-proactive-text)]`.
- Chevron button `grid h-8 w-8 ... rounded-full text-[var(--text-muted)]
  hover:bg-[var(--card-hover)] hover:text-[var(--text)]`, ChevronDown 16px/1.5, rotates
  180° (spring stiffness 400 / damping 30).
- Verb pill: `mt-3 flex min-h-[44px] w-full items-center justify-between gap-3
  rounded-full border border-[var(--border)] bg-[var(--verb-pill-secondary-bg)] p-[6px]
  pr-4 shadow-[var(--shadow-rim)] backdrop-blur-md transition-all
  hover:border-[var(--border-strong)] hover:bg-[var(--verb-pill-secondary-hover-bg)]`;
  verb button `inline-flex h-[32px] ... rounded-full bg-[var(--verb-pill-bg)] px-3.5
  text-[13px] font-semibold text-[var(--verb-pill-text)] shadow-sm
  hover:bg-[var(--verb-pill-hover-bg)] active:scale-95`; text `truncate text-[13px]
  font-medium text-[var(--text)]`; notch button `p-1 font-mono text-[16px] font-light
  text-[var(--text-muted)]` showing **"⌝"** (aria "Deep-link to action").
- Body: `AnimatePresence` height 0→auto, `duration 0.28, ease [0.4,0,0.2,1]`, inner
  `border-t border-[var(--border)] px-4 pb-4 pt-4 md:px-5`.

### 4.8 `SourceAvatar` (leads every notification card)
Inline style: `width/height = size (default 32)`, `borderRadius:50%`, `color:var(--text)`,
`background: color-mix(in srgb, var(--text) 10%, transparent)`,
`border: 1px solid color-mix(in srgb, var(--text) 14%, transparent)`, centered icon at
`size*0.5` (strokeWidth 1.5). Source map: email→Mail "Email", calendar→CalendarDays
"Calendar", chat→MessageCircle "Chat", alert→ShieldAlert "Vigil", fallback Bell "Vigil".

### 4.9 `DocumentModal` (shared full-screen modal)
Overlay `fixed inset-0 z-50 flex flex-col bg-black/75 backdrop-blur-xl` (Escape closes,
body scroll locked). Bar `mx-auto flex w-full {maxWidthClass} items-center justify-between
gap-3 px-3 py-3.5 sm:px-6 sm:py-4`; close `flex h-11 w-11 ... rounded-full
bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm hover:scale-105
active:scale-95` + X 18px/1.85; centered title `block truncate text-[14px] font-semibold
text-white`; right action slot or `h-11 w-11` spacer. Body
`mx-auto flex min-h-0 w-full {maxWidthClass} flex-1 flex-col px-3 pb-4 sm:px-6 sm:pb-6`.
Defaults: `max-w-5xl`; settings uses `max-w-3xl`.

---

## 5. Exact copy strings

**Nav labels**: System Preferences · Usage & Runtime · Agents · Memory & Identity ·
Connectors & MCP · Skills · Approvals & Sandbox · Dark Appearance.

**Section headings**: "System Preferences", "Usage & Runtime", "Agents", "Memory & Identity",
"Connectors & MCP", "Skills", "Approvals & Sandbox", "Personalization & Memory" (legacy 22px),
"Watching" (legacy), "Voice" (legacy).

**Blurbs**:
- "Pick the surface polarity and core identity preferences saved for this device."
- "Your name is synced with Vigil's persistent user profile (USER.md) so the agent knows who it is collaborating with across every session."
- "Vigil checks the backend on a fixed cadence for anything that needs your attention. Every pass can raise a card: a task worth doing, a gentle reminder, or something urgent."
- "One account lives on the backend. Device keys are separate, so pairing and unpairing never touches the account itself."
- "The chat composer takes speech through its microphone button. It listens, shows the live waveform, and hands the transcript to the message field, where you can edit it before sending. There is nothing to configure here yet."
- "Select the active AI platform and model, and review spend caps and sandbox resource ceilings."
- "Configure independent reasoning depth for the primary agent and background subagents, tune loop ceilings and expiration TTLs, and monitor active background work."
- "Control sandbox network isolation and device pairing. Each container runs non-root with a read-only filesystem; toggle internet access only when runs need external packages or downloads."
- "The things Vigil keeps guard over, one entry each. Managing them from here arrives with a later backend release."
- "Hermes-style persistent identity and curated memory. SOUL.md defines Vigil's personality and voice in Slot #1 of the system prompt. USER.md holds your profile and Vigil's evolving opinion of how you work, and MEMORY.md stores long-term environment facts across sessions."

**Sub-heads + helpers**:
- "Surface Polarity" (legend) · "Show reasoning details" / "Expand the live thought process and tool steps in chat. When off, only the status heading updates live."
- "Notifications & Polling" · "Check interval" ("Every N seconds" / "Checking..." / "unknown") · "Delivery Status"
- "Profile" · "Preferred Name" · "Active Name" · "User ID" · "Save Name" / "Saving..." · feedback "Saved your name to profile and USER.md."
- "Account" · "Mode" / "Devices" / "Simulation mode runs on fixture data. Nothing is sent to a backend and any pairing code is accepted."
- "AI Model" / "Active reasoning model across primary runs and delegated subagents." / "Switch model" / "Reasoning Model · {Provider}" / "API Keys" / "N configured" / "Tap any platform to add a key" / status "Vault"|"Env"|"Free tier"|"Add key" / "{KEY} set" / "Connect {Provider}" / "Active model updated to {id}." / "No models returned yet. Add an API key or click Refresh to query {provider} models." / "Use custom ID {x}" / "Run on {provider} ({url})" / "Live API · N models" / "N defaults · connect key for live /models" / "Refresh" / "Syncing..."
- "Reasoning Depth" / "Higher reasoning improves complex planning and verification; lower reasoning reduces latency." / "Main Agent Reasoning" — "Reasoning effort used for primary conversational runs." / "Subagent Default Reasoning" — "Default reasoning effort inherited by background subagents unless overridden at spawn time." / hints "Fastest turns" "Balanced" "Deep reasoning" / "Main agent reasoning set to {level}." / "Default subagent reasoning set to {level}."
- "Agent Loops & TTLs" / "Applies to new primary runs, child subagents, and background worker jobs." / tiles "Main Agent Loop" (hint "1–200", unit "turns"), "Subagent Loop" ("1–100","turns"), "Background Task TTL" (unit "sec"), "Subagent TTL" ("sec") / "Reset" / "Save changes" / "Saving..." / "Saved agent loop limits and TTLs." / "Valid ranges: Main (1–200), Subagent (1–100), TTLs (30–86400s)."
- "Proactive Recommender & Escalation" / "Configure daily evidence-based task suggestions and how stalled approvals escalate." / "Daily Proactive Task Recommender" — "Surfaces opt-in task suggestions from USER.md, MEMORY.md, and unresolved errata (never auto-creates tasks)." / "Recommender Effort" — "Uses Fast LLM by default; override model in environment with RECOMMENDER_LLM_MODEL." / "Blocker Escalation Delivery" — "Dry-run logs stalled approvals and ask_user prompts to audit_log; Live also dispatches ntfy push alerts."
- "Background Tasks Monitor" / "Live worker queue snapshots · auto-refreshes every 5s" / tiles "Running" "Pending" "Done" "Failed" / tabs "All" "Running" "Pending" "Failed" "Done" / "No background tasks match this filter." / "Cancel"
- "Curated Markdown" · "Tap to edit" · doc cards "SOUL.md — Persona, tone, and principles", "USER.md — Profile facts and preferences", "MEMORY.md — Durable notes and conventions" · "Semantic Recall" · "Indexed Chunks" · "Time Decay" · "30d half" · "Completed conversations are chunked and embedded locally with pgvector. Search below to inspect top matches."
- "Long-Term Semantic Memory" / "Search indexed memory by semantic similarity and time-decay." / "{n} chunks" / "Loading..." / "Searching & re-ranking..." / "Top N of M matches (top 50% re-ranked)" / "No matching semantic chunks found." / "% match" / "sim 0.00" / "0.0d ago" / "Exclude" / "Show full chunk" / "Show less" / "Type at least 2 characters above to search. Only the top 50% re-ranked matches (up to 5) are displayed." / "No semantic memory chunks indexed yet. Completed chat sessions are chunked automatically."
- Modal editor: titles "SOUL.md"|"USER.md"|"MEMORY.md", paths "~/.vigil/SOUL.md",
  "~/.vigil/memories/USER.md", "~/.vigil/memories/MEMORY.md", descs "Agent persona, tone,
  and principles." / "Your profile and preferences." / "Durable notes and environment facts.",
  "N / N chars", "Save" / "Saving..." / "Done" / "Reset"
- "Connectors" / "Linked accounts feed Vigil the signals it watches over." / "Connect Gmail" / "Connecting..." / "Refresh" / "Checking connectors..." / "No connectors linked yet."
- "1-Click MCP Preset Gallery" / "Standard Model Context Protocol servers configured with optimal transports and vault environment variable injection." / "Connect" / "Connected" / "Requires" / "None" / "{KEY} ✓" / "{KEY} (add)"
- "Custom MCP Server Studio" / "+ Add" / "Close" / "Register a bespoke Model Context Protocol server over stdio command execution or remote HTTP Server-Sent Events (SSE)." / labels "Server Name", "Transport", "Command"|"Endpoint URL" / buttons "stdio" "sse" / "Register Server" / `Registered MCP server "{name}". Discovery started.`
- "Connected MCP Servers (N)" / "{transport} · Enabled|Discovered" / "Loading discovered tools..." / "No tools discovered yet. Click refresh to re-run discovery." / "Auto (Local)" / "Approve (External)" / "Refresh tools"
- "Service Connectors" / "Click a card to add or update its credentials. Keys are stored encrypted and never shown again." / "PostgreSQL" + "Vigil's core database (with pgvector). It stores runs, memory and settings, and is not an MCP server. It is configured at deploy time and cannot be disabled or removed here." / "Required" / "Groq" (hint "Create a key at console.groq.com/keys") / "Linode" (hint "Personal access token from cloud.linode.com/profile/tokens")
- "Default Browser & CUA Driver" / "Choose which browser backend the agent uses by default for built-in browser_* tools, and enable or disable individual drivers." / "Default browser driver" + options "Auto (Firecrawl if key set → Local CUA/CDP → MCP)", "Local Chromium CUA / CDP (interactive local browser)", "Firecrawl Cloud Browser (/v2/interact)", "MCP Browser Bridge (delegates to Playwright/Puppeteer MCP)", "Disabled (turn off built-in browser_* tools)" / "Enabled browser drivers" + cards "Local CUA / CDP — Built-in Chromium interactive driver", "Firecrawl Browser — Cloud CUA via FIRECRAWL_API_KEY", "MCP Browser Bridge — Route browser_* to connected MCP"
- Credential dialog: "Connect {name}" / "Paste secret token..." / "Saved: {masked}. Enter a new value to replace it." / "Test" / "Testing..." / "Save" / "Disconnect"
- "Sandbox internet access" / pill "Bridge online"|"Isolated" / "Allow shell commands inside /workspace (such as pip or npm) to make outbound requests. Applies on the next turn." / device "{device_name}" + "Last seen {date}"|"Not paired" / "Unpair device" / rows "Paired", "Device ID", "Approval · {tool}"
- "Skills" / "{n} of {m} skills enabled. Disabled skills are hidden from the agent and blocked from loading." / "Configure which bundled and installed skills Vigil can load during runs." / "Install from Git" / "Cancel" / "Repository URL" (placeholder "https://github.com/owner/skill-repo.git") / "Pinned Commit SHA" (placeholder "40-character commit SHA") / "Install skill" / "Installing..." / "Provide both a Git repository URL and a pinned commit SHA." / "Search skills..." / tabs "All" "Enabled" "Disabled" / "Loading skills..." / "No matching skills found." / chips "v{version}", "Built-in"
- Placeholders not yet listed: "e.g. Nas", "e.g. internal-docs-mcp",
  "e.g. npx -y @modelcontextprotocol/server-fetch", "e.g. https://mcp.internal.acme.com/sse",
  "Search connectors", "Search skills...", "Search long-term semantic memory (min 2 chars)...",
  "Search {Provider} ({n} models) or type model ID...", "Search models...", "Select model",
  "# Vigil — Core Identity & Persona..." / "# Vigil Persona...", "Type your answer...",
  "e.g. Name: Nas, or Prefers direct architectural trade-offs over summaries...",
  "e.g. Backend tests run with uv run pytest..."
- Status labels: "Healthy" | "Degraded" | "Offline"; job status lowercase ("running" for locked).

---

## 6. Responsive / desktop-only markers

- **Master fork**: `matchMedia('(max-width: 1023px)')` — mobile shell ≤1023px, desktop ≥1024px.
- **`lg:` (1024px) = desktop-only settings furniture**:
  - `lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start` — the 290px sidebar only exists here.
  - Section h2 is `hidden ... lg:block`; the heading row without an action is
    `hidden lg:mb-5 lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-4` —
    i.e. **the big 32px serif heading never renders on mobile** (mobile relies on the nav title).
  - `lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]` Memory top grid.
  - `lg:items-center` on the sandbox row.
- **`sm:` (640px)** — padding/column upgrades, not visibility: `sm:px-6 sm:pt-28` page,
  `sm:p-6` (and one `sm:p-8`) card padding, `sm:grid-cols-2` (×7: connector accounts,
  preset gallery, service cards, skills, metric tiles, install form, MCP name/transport),
  `sm:grid-cols-3` (driver cards), `sm:grid-cols-4` (queue tiles), `sm:flex-row sm:items-center`,
  `sm:px-3.5 sm:text-[13px]` segmented tabs, `sm:w-[340px]` search pill.
- **`md:` (768px)** — only in `NotificationCard` (`md:px-5`) and the left rail
  (`md:left-6 md:top-24 md:max-h-…`); HarkLeftRail clock aside is `hidden md:block`.
- Mobile-only elements: MobileShell header pills, `top-fade` overlay, safe-area top padding.
- `min-h-dvh`/`100dvh` used throughout → RN should use `SafeAreaInsets` + window height.

---

## 7. Signal colors & where they are used

| Variable | Value (dark = light) | Used for |
|---|---|---|
| `--signal-vermilion` | `#E5532D` | errors/alerts (`role="alert"` 12px), offline dot, job `failed` dot, "Failed" tile, Cancel/Unpair/Disconnect danger buttons, near-cap (≥70%) doc progress bar + count, sandbox error, active-spend progress in left rail, "Usage $x/$y" figure, job `last_error` line, invalid test result icon |
| `--signal-emerald` | `#16A34A` | `ok`/Healthy dot, completed job dot, "Done" tile, configured-API-key dot, active model dot + `Check`, success feedback text, bridge "online" dot |
| `--signal-amber` | `#D97706` | locked/running job dot, "Running" tile, free-tier (`supports_public_access`) key dot |
| `--signal-success-bg/-text` | `rgba(22,163,74,.12)` / `#4ADE80` (light `#15803D`) | A2UI positive badge + text |
| `--tag-urgent-bg/-text` | `rgba(229,83,45,.14)` / `#E5532D` | danger button surfaces + A2UI danger badge/text |
| `--tag-decision-bg/-text` | white .08 / `#F5F7FA` (light ink) | A2UI warning badge/text + warning stroke |
| `--urgency-critical|high|medium|low` | `#E5532D`,`#E5532D`,`#9CA6BA`,`#646E7D` (medium/low swap in light) | 3px left rail on NotificationCard |
| `TONE_COLOR` (inline) | `var(--text)` / 45% mix / 22% mix | Healthy / Degraded / Offline label text (dot for `down` is vermilion) |

Rule of thumb in copy: functional state colour only — never decorative.

---

## 8. CSS variables consumed by these files (39 direct `var(...)` references)

Values are from `tokens.css` (`:root,[data-theme=dark]` = dark; `[data-theme=light]` = light).

| Variable | Dark | Light | Consumed by (count) |
|---|---|---|---|
| `--text` | `#F5F7FA` | `#141517` | sections(157 incl. color-mix tracks), SettingsPage, registry, FallbackCard, ModelPicker, NotificationCard, SourceAvatar, A2UI |
| `--text-muted` | `#9CA6BA` | `#515B6B` | 172 refs — every kicker, helper, placeholder, icon colour |
| `--text-secondary` | `#C6CDD8` | `#3B424E` | inactive nav rows, A2UI captions, ModelPicker options, memory body text |
| `--border` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.84)` | 41 — inputs, dividers, segmented container, card separations |
| `--border-strong` | `rgba(255,255,255,.20)` | `rgba(20,21,23,.18)` | 18 — focus borders, ghost outlines, hover borders |
| `--panel-inset` | `rgba(255,255,255,.055)` | `rgba(255,255,255,.56)` | reasoning rows, hover states, `rail-inset` |
| `--panel-inset-strong` | `rgba(255,255,255,.09)` | `rgba(255,255,255,.78)` | 63 — inputs bg, inset tiles, widget wrapper, chips, tiles |
| `--surface` | `#15171CE0` | `rgba(255,255,255,.74)` | ModelPicker trigger, SOUL save button bg via `--surface` |
| `--surface-solid` | `#15171C` | `#FFFFFF` | 9 — modal panels, textareas, pills' bg, A2UI check glyph |
| `--card-hover` | `rgba(31,35,42,.95)` | `rgba(255,255,255,.88)` | 8 — hover bg for cards/rows |
| `--btn-primary-bg` | `#FFFFFF` | `#141517` | 29 — active tabs, primary buttons, toggles on, check accent |
| `--btn-primary-ink` | `#141517` | `#FFFFFF` | 28 — text/knob on primary surfaces |
| `--font-serif` | `'Newsreader',Georgia,serif` | same | section h2 (32px), name (26px), metric number (22px) |
| `--shadow` | `0 20px 50px rgba(9,12,20,.55), 0 4px 14px rgba(9,12,20,.40)` | `0 20px 50px rgba(20,21,23,.06), 0 4px 14px rgba(20,21,23,.03)` | ModelPicker dropdown |
| `--shadow-rim` | `inset 0 1px 0 0 rgba(255,255,255,.09)` | `inset 0 1px 0 0 rgba(255,255,255,.9)` | NotificationCard verb pill |
| `--avatar-bg` | `#141517` | `#141517` | settings profile discs |
| `--avatar-fg` | `#FFFFFF` | `#FFFFFF` | settings profile initials |
| `--signal-vermilion` | `#E5532D` | `#E5532D` | 22 — errors, danger, failed |
| `--signal-emerald` | `#16A34A` | `#16A34A` | 11 — ok/connected/active |
| `--signal-amber` | `#D97706` | `#D97706` | 4 — running/free-tier |
| `--signal-success-bg` | `rgba(22,163,74,.12)` | `rgba(22,163,74,.10)` | A2UI positive badge |
| `--signal-success-text` | `#4ADE80` | `#15803D` | A2UI positive text |
| `--tag-urgent-bg` | `rgba(229,83,45,.14)` | `rgba(229,83,45,.10)` | danger buttons, trash hover |
| `--tag-urgent-text` | `#E5532D` | `#E5532D` | A2UI danger text/badge |
| `--tag-decision-bg` | `rgba(255,255,255,.08)` | `rgba(20,21,23,.06)` | A2UI warning badge |
| `--tag-decision-text` | `#F5F7FA` | `#141517` | A2UI warning text/stroke |
| `--tag-proactive-bg` | `rgba(255,255,255,.08)` | `rgba(0,0,0,.05)` | NotificationCard proactivity tag |
| `--tag-proactive-border` | `rgba(255,255,255,.18)` | `rgba(0,0,0,.14)` | same |
| `--tag-proactive-text` | `#e5e5e5` | `#262626` | same |
| `--urgency-critical` | `#E5532D` | `#E5532D` | NotificationCard rail |
| `--urgency-high` | `#E5532D` | `#E5532D` | NotificationCard rail |
| `--urgency-medium` | `#9CA6BA` | `#646E7D` | NotificationCard rail |
| `--urgency-low` | `#646E7D` | `#9CA6BA` | NotificationCard rail |
| `--verb-pill-bg` | `#FFFFFF` | `#141517` | NotificationCard verb button |
| `--verb-pill-hover-bg` | `#F5F5F7` | `#25282e` | verb button hover |
| `--verb-pill-text` | `#141517` | `#FFFFFF` | verb button label |
| `--verb-pill-secondary-bg` | `rgba(255,255,255,.08)` | `rgba(20,21,23,.05)` | NotificationCard pill, "Test" button |
| `--verb-secondary-hover-bg` → `--verb-pill-secondary-hover-bg` | `rgba(255,255,255,.14)` | `rgba(20,21,23,.09)` | pill hover |
| `--verb-pill-secondary-text` | `#F5F7FA` | `#141517` | "Test" button label |

### 8.1 Indirect variables reached through CSS utility classes used by these files
| Class | Properties | Variables |
|---|---|---|
| `.hark-card` | bg, border 1px, shadow `0 16px 40px rgba(9,12,20,.16)`, blur 24px | `--hark-card-bg` (`rgba(21,23,28,.92)` / `rgba(255,255,255,.74)`), `--hark-card-border` (`rgba(255,255,255,.10)` / `rgba(255,255,255,.84)`) |
| `.chrome-pill` | bg, border 1px, `box-shadow:var(--shadow),var(--shadow-rim)`, blur 24px saturate 150% | `--chrome-pill-bg` (`rgba(24,30,44,.56)` / `rgba(255,255,255,.54)`), `--chrome-pill-border` (`rgba(255,255,255,.12)` / `rgba(255,255,255,.68)`), `--shadow`, `--shadow-rim` |
| `.rail-inset` | bg, border 1px `color-mix(panel-border 70%)` | `--panel-inset`, `--panel-border` (`rgba(255,255,255,.10)` / `rgba(255,255,255,.68)`) |
| `.card` (+`:hover`) | bg, border 1px, `--shadow`,`--shadow-rim`, blur 30px; hover bg | `--card` (`rgba(21,23,28,.92)` / `rgba(255,255,255,.74)`), `--card-hover`, `--border`, `--shadow`, `--shadow-rim` |
| `.top-fade` | gradient to bottom (bg-from 0/34%, 58% mix 64%, transparent) | `--bg-from` (`#212A40` / `#6991BB`) |
| `.rounded-squircle-card` | `border-radius` + `corner-shape:squircle` | `--r-card` (28px) |
| `.scroll-soft` | thin scrollbar colour | `--text` (18% mix) |
| `.tabular` (utility) | `font-variant-numeric:tabular-nums` | — |
| `body` / headings | page gradient canvas, `letter-spacing` | `--bg-from/mid/to`, `--cloud-1/2`, `--letter-spacing-heading` (`-0.015em`), `--focus-ring` |
| `.btn` system (not used in these files but shared) | 40px h, radius 10px, 14px/600 | `--btn-primary-bg/-ink`, `--border-strong` |
| `.verb-pill` / `.verb-pill-secondary` | 36px h, radius `--r-squircle-sm` (18px), 13px | `--verb-pill-*`, `--r-squircle-sm` |

### 8.2 Geometry tokens (both themes)
`--r-squircle-sm:18px · --r-squircle-md:20px · --r-squircle-lg:24px · --r-squircle-xl:28px
· --r-inner:12px · --r-control:14px · --r-card:28px`;
fonts `--font-sans:'Inter',… · --font-serif:'Newsreader',Georgia,serif ·
--font-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,…`.
Radii actually used in JSX: `rounded-full`, `rounded-[26px]` (cards), `rounded-[24px]`,
`rounded-[22px]`, `rounded-[18px]`, `rounded-[16px]`, `rounded-[14px]`, `rounded-[12px]`,
`rounded-[9px]`, `rounded-[5px]`, `rounded-lg` (8px), `rounded-xl` (12px).

---

## 9. Quick RN porting notes (derived, not source)
- Only 3 breakpoints matter: 640 / 768 / 1024 (fork at 1024).
- There are **no sliders and no native selects styled beyond one `<select>`** — controls are
  pills, tiles, toggles, numeric text inputs.
- Two toggle geometries only (26×44 track) and one primary button height (36px, h-9) with
  40/44px "emphasis" variants.
- All colour must go through the 39 variables above (plus the indirect utility-class set)
  so light/dark parity holds: dark theme = white primary on obsidian, light theme = obsidian
  primary on white; signal hues are identical across themes.
