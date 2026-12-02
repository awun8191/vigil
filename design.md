# Vigil Web Design System

> **Canonical design specification for `web/`. This file is the single source of truth for the
> Vigil web client.** It is also the reference for the Flutter client (`mobile/`), whose token
> layer mirrors this file one-to-one (§15.1). It supersedes `docs/design.md`,
> `docs/superpowers/specs/2026-11-01-web-ui-design.md`,
> and the pointer files `web/design.md` / `web/README.md` (which route here).
>
> **Ground rule:** this document describes the code as it actually is — every token, route, and
> component below was read out of `web/src`. Where an older document disagrees, this file wins.
> Where this file disagrees with the code, that is a defect: record it in §17 (Known Gaps) and fix
> the code or this file in the same change.
>
> Companion references (context, not contract): `docs/HARK_PRO_SPECIFICATION.md` (design lineage
> and capture analysis), `docs/web-design-review.md` (historical review trail).

---

## 1. Design Intent

Vigil is a proactive, self-hostable personal AI assistant. Its interface is conceived as a
**calm, atmospheric operating surface**, not a chatbot window and not a DevOps console.

Design lineage, in order of influence:

1. **Hark Pro** — the immediate design language: one unified ambient canvas instead of a
   multi-page SaaS shell, a floating pill chrome, frosted squircle cards, verbs embedded in the
   proactivity stream, and a living atmospheric backdrop.
2. **Apple tactile ergonomics** — spring physics on every interaction, specular rim highlights,
   generous radii, press feedback (`active:scale-95`), restrained motion.
3. **Google DeepMind calm** — quiet surfaces, monochrome discipline, warmth carried by the
   atmosphere rather than by accent colours.

### 1.1 Principles (in priority order)

1. **Monochrome discipline.** The interface is built from white, obsidian `#141517`, and neutral
   grays. Accent = pure contrast inversion (white in dark theme, obsidian in light theme). The one
   chromatic signal is **vermilion `#E5532D`**, and it is functional only (urgent, critical,
   failed, spend). Everything else earns attention through contrast and position, not hue.
2. **Atmosphere carries warmth; chrome carries meaning.** The sky/cloud backdrop, grain, and
   glass surfaces provide the mood. Floating chrome (tabs, search, profile) is always legible
   frosted pills that sit above the atmosphere.
3. **One spring.** `--ease-spring` is the canonical easing; framer-motion springs share the same
   physical character (stiffness 400 / damping 30 / mass 1 ≈ 2.6 % overshoot). Motion morphs,
   never swaps.
4. **Squircle geometry.** Rounded everything: 18–28 px squircle radii on cards, full pills on
   controls, `corner-shape: squircle` where the shell supports it.
5. **Colour is never the only signal.** Urgency = 3px rail + text label. Status = dot + word.
6. **Calm by default.** No dashboard KPI walls, no notification spam, no emoji decoration. One
   proactive pill, one greeting, then silence until something needs the user.

### 1.2 What this design rejects

- DevOps/terminal aesthetics, generic "AI assistant" purple gradients and mesh neon.
- Multi-page SaaS shells with top navbars and footers inside the app (the marketing landing page
  is the only place with a nav and footer).
- Hard-coded palette colours (`text-rose-400`, `bg-emerald-500/…`) outside the token system —
  tolerated only where listed in §17.
- Emoji as icons. All iconography is `lucide-react` or inline SVG.

---

## 2. Product Surfaces & Routing

Router: `react-router-dom` v7 declarative mode, wired in `web/src/App.tsx`.

| Route | Surface | Notes |
|---|---|---|
| `/pair` | Pairing gate | Renders when unauthenticated; own blank surface. |
| `/landing` | Marketing page | Public, self-demoing pitch. Unauthenticated allowed. |
| `/` → `/agent` | Home | `HarkUnifiedApp` with `home` tab: greeting, proactivity pill, panels, usage. |
| `/agent/chat` | Chat | Same app shell, `chat` tab: transcript + composer. |
| `/agent/chat/:sessionId` | Chat | Deep link into a session. |
| `/agent/settings` → `/agent/settings/:section` | Settings | Full page (desktop) / mobile shell; redirects to `appearance` when sectionless. |
| `*` | — | Redirects to `/`. |

Shell rules:

- **`AuthGate`** wraps everything: `loading` renders "Connecting…"; `unauthed` ejects to `/pair`
  (except `/pair` and `/landing`); an authed visitor on `/pair` is sent to `/`. A 401 lands here
  exactly once (`setAuthFailureHandler`, debounced in `lib/api.ts`).
- `AmbientBackground` mounts once at the root, behind everything (`-z-10`).
- `SettingsRoute` is the only `React.lazy` route.
- **There is no top navbar and no in-app footer.** Persistent brand is the serif `vigil agent`
  lockup inside `HarkTopChrome`.
- **Simulation mode** (`VITE_VIGIL_MOCK=1`, build-time only) renders a persistent badge:
  bottom-left pill, `Simulation mode, no backend`.

---

## 3. Stack Decision

**Vite 8 + React 19 + TypeScript + Tailwind CSS v4 + framer-motion 14 + lucide-react.**

| Concern | Choice | Rejected |
|---|---|---|
| Framework | Vite SPA, one origin, one `index.html` | Next.js (no SEO/SSR need; streaming needs bearer headers) |
| Styling | Tailwind v4 via `@tailwindcss/vite`, tokens as CSS custom properties in `@theme` + `:root` | Tailwind config file (v4 is CSS-first; there is **no** `tailwind.config.ts`), CSS-in-JS |
| Server cache | `@tanstack/react-query` v5 | Redux, context soup |
| Client state | `zustand` (`useSession`, `useTheme`) | — |
| Validation | `zod` (A2UI widget payloads) | — |
| Animation | CSS tokens + `framer-motion` for layout/entrance choreography | GSAP, CSS-only (too weak for the stream) |
| Markdown | `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` | DOMPurify-by-hand |
| Streaming | `fetch` + body reader in `lib/sse.ts` | `EventSource` (cannot send `Authorization`; token must never enter a query string) |

---

## 4. Theming

- Tokens live **only** in `web/src/styles/tokens.css`.
- The theme is `<html data-theme="dark|light">`. An **inline bootstrap script in `index.html`**
  reads `localStorage['vigil.theme']` (falling back to `prefers-color-scheme`) and sets the
  attribute **before first paint** — there is never a flash of the wrong theme. Never scope the
  theme to a React wrapper.
- `store/useTheme.ts` owns changes: it sets `data-theme`, persists to `vigil.theme`, and keeps
  `<meta name="theme-color">` in step (`#000000` dark / `#FFFFFF` light).
- `color-scheme` is declared per theme so native form controls and scrollbars match.
- Default theme is **dark** (`<html data-theme="dark">` in the markup).
- Rule: **no hard-coded hex in components.** Every colour resolves through a token or
  `color-mix(in srgb, var(--text) N%, transparent)`. Known violations are listed in §17.

---

## 5. Token Reference (`web/src/styles/tokens.css`)

All values below are read from the file. Dark is `:root, [data-theme='dark']` (default);
light is `[data-theme='light']`.

### 5.1 Canvas & atmosphere

| Token | Dark | Light | Role |
|---|---|---|---|
| `--bg-from` | `#212A40` | `#6991BB` | Sky top (upper-left light source) |
| `--bg-mid` | `#455477` | `#9BB8D8` | Sky middle stop |
| `--bg-to` | `#455477` | `#CFDCEB` | Sky bottom stop |
| `--bg` / `--surface` / `--surface-solid` | `#15171C` / `#15171CE0` / `#15171C` | `#E8EEF5` / `rgba(255,255,255,.74)` / `#FFFFFF` | Base page & solid surfaces |
| `--cloud-1/2/3` | `rgba(255,255,255,.10/.05/.07)` | `rgba(255,255,255,.94)` / `rgba(238,243,249,.62)` / `rgba(255,255,255,.78)` | Drifting cloud blobs |
| `--horizon` | `rgba(9,12,20,.72)` | `rgba(20,21,23,.10)` | Depth vignette |
| `--grain-opacity` | `0.04` | `0.025` | Photographic grain overlay |
| `--sky-accent` | `#FFFFFF` | `#141517` | Selection tint base |
| `--sun-accent` | `#E8EEF5` | `#515B6B` | Secondary light accent |

`body` paints the canonical canvas: two radial light sources (upper-left, lower-right) over a
vertical `linear-gradient(180deg, --bg-from → --bg-mid → --bg-to)`, `background-attachment: fixed`,
transitioning on `background 0.5s var(--ease-spring)`. `AmbientBackground` adds three
`animate-drift` cloud blobs (`blur-[100/110/120px]`, 18 s loop, staggered delays), a
`mix-blend-soft-light` horizon vignette, and an SVG `feTurbulence` grain in `mix-blend-mode: overlay`.

### 5.2 Surfaces & elevation

| Token | Dark | Light |
|---|---|---|
| `--card` | `rgba(21,23,28,.92)` | `rgba(255,255,255,.74)` |
| `--card-hover` | `rgba(31,35,42,.95)` | `rgba(255,255,255,.88)` |
| `--card-strong` | `rgba(41,46,55,.96)` | `rgba(255,255,255,.92)` |
| `--card-highlight` | `rgba(255,255,255,.09)` | `rgba(255,255,255,.84)` |
| `--border` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.84)` |
| `--border-strong` | `rgba(255,255,255,.20)` | `rgba(20,21,23,.18)` |
| `--shadow` | `0 20px 50px rgba(9,12,20,.55), 0 4px 14px rgba(9,12,20,.40)` | `0 20px 50px rgba(20,21,23,.06), 0 4px 14px rgba(20,21,23,.03)` |
| `--glass` | `rgba(24,30,44,.56)` | `rgba(255,255,255,.50)` |

**Specular rim (signature detail):** every elevated surface carries a 1px top catchlight.

- `--specular-rim` / `--shadow-rim`: `inset 0 1px 0 0 rgba(255,255,255,.09)` dark, `…rgba(255,255,255,.9)` light
- `--specular-rim-strong`: `rgba(255,255,255,.16)` dark, `#ffffff` light

Elevation recipe (in order): **shadow → rim → border → backdrop blur**. Cards combine
`box-shadow: var(--shadow), var(--shadow-rim)` with `backdrop-filter: blur(30px) saturate(140%)`.

### 5.3 Text

| Token | Dark | Light |
|---|---|---|
| `--text` | `#F5F7FA` | `#141517` |
| `--text-secondary` | `#C6CDD8` | `#3B424E` |
| `--text-muted` | `#9CA6BA` | `#515B6B` |
| `--focus-ring` | `#FFFFFF` | `#141517` |

### 5.4 Accent & floating chrome

| Token | Dark | Light |
|---|---|---|
| `--accent` | `#FFFFFF` | `#141517` |
| `--accent-ink` | `#141517` | `#FFFFFF` |
| `--accent-soft` | `rgba(255,255,255,.12)` | `rgba(20,21,23,.06)` |
| `--accent-glow` | `rgba(255,255,255,.20)` | `rgba(20,21,23,.14)` |
| `--chrome-home-bg` | `#FFFFFF` | `rgba(255,255,255,.66)` |
| `--chrome-home-ink` | `#141517` | `#141517` |
| `--chrome-control-border` | `rgba(255,255,255,.18)` | `rgba(255,255,255,.80)` |
| `--chrome-pill-bg` | `rgba(24,30,44,.56)` | `rgba(255,255,255,.54)` |
| `--chrome-pill-border` | `rgba(255,255,255,.12)` | `rgba(255,255,255,.68)` |
| `--chrome-active-bg` | `#FFFFFF` | `#141517` |
| `--chrome-active-ink` | `#141517` | `#FFFFFF` |
| `--chrome-inactive` | `rgba(255,255,255,.55)` | `#515B6B` |

**Brand constant:** the profile/avatar circle is obsidian `#141517` with white initials in *both*
themes (hard-coded in `HarkTopChrome` and `SettingsPage`).

### 5.5 Conversation surfaces

| Token | Dark | Light |
|---|---|---|
| `--bubble-assistant` (+`-border`) | `#15171C` / `rgba(255,255,255,.10)` | `#FFFFFF` / `rgba(20,21,23,.06)` |
| `--bubble-user` (+`-border`) | `rgba(255,255,255,.13)` / `rgba(255,255,255,.14)` | `rgba(255,255,255,.36)` / `rgba(20,21,23,.07)` |
| `--composer-bg` (+`-border`, `-shadow`) | `#15171C` / `rgba(255,255,255,.12)` / `0 18px 44px rgba(9,12,20,.45)` | `rgba(255,255,255,.92)` / `rgba(255,255,255,.84)` / `0 18px 44px rgba(20,21,23,.10)` |

### 5.6 Panels (left rail, insets)

| Token | Dark | Light |
|---|---|---|
| `--panel-bg` | `rgba(24,30,44,.56)` | `rgba(255,255,255,.50)` |
| `--panel-border` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.68)` |
| `--panel-inset` | `rgba(255,255,255,.055)` | `rgba(255,255,255,.56)` |
| `--panel-inset-strong` | `rgba(255,255,255,.09)` | `rgba(255,255,255,.78)` |

### 5.7 Buttons & verb pills

| Token | Dark | Light |
|---|---|---|
| `--btn-primary-bg` / `--btn-primary-ink` | `#FFFFFF` / `#141517` | `#141517` / `#FFFFFF` |
| `--verb-pill-bg` / `-text` / `-hover-bg` | `#FFFFFF` / `#141517` / `#F5F5F7` | `#141517` / `#FFFFFF` / `#25282e` |
| `--verb-pill-secondary-bg/-text/-border/-hover-bg` | `rgba(255,255,255,.08)` / `#F5F7FA` / `rgba(255,255,255,.14)` / `rgba(255,255,255,.14)` | `rgba(20,21,23,.05)` / `#141517` / `rgba(20,21,23,.12)` / `rgba(20,21,23,.09)` |

### 5.8 Status, urgency & tags (functional colour)

| Token | Dark | Light | Meaning |
|---|---|---|---|
| `--signal-vermilion` | `#E5532D` | `#E5532D` | The one accent: urgent/critical/failed/spend |
| `--signal-emerald` | `#16A34A` | `#16A34A` | Status dot: ok/completed/healthy |
| `--signal-amber` | `#D97706` | `#D97706` | Status dot: running/in-progress/degraded |
| `--urgency-critical` / `--urgency-high` | `#E5532D` | `#E5532D` | 3px left rail on cards |
| `--urgency-medium` | `#9CA6BA` | `#646E7D` | neutral rail |
| `--urgency-low` | `#646E7D` | `#9CA6BA` | neutral rail |
| `--tag-urgent-*` | bg `rgba(229,83,45,.14)`, text `#E5532D`, border `…,.28` | bg `…,.10`, text `#E5532D`, border `…,.22` | Urgent proactivity tag |
| `--tag-decision-*`, `--tag-autonomous-*`, `--tag-proactive-*` | neutral white-alpha | neutral black-alpha | Non-chromatic tags |

**Status dot convention** (subagent, tasks, configs): emerald = ok/completed, amber =
running/in-progress/degraded, vermilion = failed/blocked, `--text-muted` = idle/cancelled.

### 5.9 Approvals

`--approval-bg` = `rgba(21,23,28,.92)` dark / `#FFFFFF` light; `--approval-border` =
`rgba(255,255,255,.12)` / `rgba(255,255,255,.88)`; text = `--text` / `--text-muted` variants.
Rendered through the `.approval-surface` class (24px radius).

### 5.10 Radii, easing, keyframes

| Token | Value | Used for |
|---|---|---|
| `--r-squircle-sm` | 18px | pills, small cards, menus |
| `--r-squircle-md` | 20px | code block shells, file chips |
| `--r-squircle-lg` | 24px | approval surfaces, large chips |
| `--r-squircle-xl` | 28px (`--radius-squircle-xl` is 26px — see §17.3) | hero surfaces |
| `--r-inner` | 12px | nested children |
| `--r-control` | 14px | controls, FAQ rows |
| `--r-card` | 28px | `.rounded-squircle-card` |
| `--radius-full` | 9999px | pills, dots, avatars |

- `--ease-spring`: CSS `linear()` approximation of a damped spring (stiffness 400, damping 30,
  mass 1; ~2.6 % overshoot). Declared in `@theme`, `:root`, and both theme blocks (identical).
- Keyframes: `rise` (fade + 12px lift, spring-eased), `drift` (18 s cloud loop), `wave`
  (scaleY pulse), `thinking-dot` (1.2 s staggered opacity/translate).
- Animation utilities: `--animate-rise`, `--animate-drift`, `--animate-wave`.

---

## 6. Typography

### 6.1 Families

| Role | Family | Source |
|---|---|---|
| Display / editorial | **Newsreader** serif (`--font-serif`) | Google Fonts, 400/500, preconnected in `index.html` |
| UI / body | **Inter** (`--font-sans`) | Google Fonts, 400–700 |
| Mono (`--font-mono`) | *currently aliases Inter* — see §17.1 | — |
| Declared but unused | `Plus Jakarta Sans Variable` (`/fonts/jakarta-var.woff2`, preloaded) | see §17.2 |

Fonts are applied via `style={{ fontFamily: 'var(--font-serif)' }}` for display type and the
global `body { font-family: var(--font-sans) }`.

### 6.2 Roles

| Role | Spec | Where |
|---|---|---|
| Hero display | serif, `clamp(2.8rem, 7.2vw, 5.2rem)`, `leading-[1.06]`, `tracking-[-0.03em]` | Landing H1 |
| Page title | serif, 38px (`clamp(1.9rem,4vw,2.65rem)` in chat empty state), weight 400, `tracking-[-0.02em]` | Home greeting, chat empty state |
| Section heading | serif, 32px, `leading-[1.12]`, `tracking-[-0.02em]` | Settings `SectionHeading` |
| Card heading | sans, 16px/600, `tracking-[-0.015em]` | Panel/card titles |
| Big stat | serif or sans, 24–38px, `tabular`, `tracking-[-0.02em]` | Usage numbers, Today counts |
| Body | sans, 13–15px, `leading-relaxed`/`leading-[1.6]` | Copy, message text (14px in bubbles) |
| Meta label | sans, 10.5–12px, 500–600, **uppercase**, `tracking-[0.06em–0.18em]` | Dates, tags, kickers |
| Timestamp / numerals | `tabular` utility (`font-variant-numeric: tabular-nums`) | All times, counts, money |

Rules:

- Global heading tracking: `--letter-spacing-heading: -0.015em` applied to `h1–h6`.
- Sentence case everywhere; uppercase only for meta kickers and status tags.
- Numbers that can change (counts, spend, context tokens) are always `tabular`.
- The wordmark is the serif lockup **`vigil`** (roman) + **`agent`** (italic, muted) — 20/19px
  (landing nav), 22/21px (app chrome), 48/46px (pair gate).

---

## 7. Geometry & Elevation

### 7.1 Radii vocabulary (observed)

| Radius | Examples |
|---|---|
| `rounded-full` | Tabs, search, buttons, verb pills, dots, avatars, proactivity pill |
| `rounded-[28px]` | Pair card, final CTA, composer host (`HandoffBeam radius={28}`) |
| `rounded-[26px]` | `.hark-card` content panels (Home, Landing sections, settings groups) |
| `rounded-[22px]` (tight corner `8px`) | Chat bubbles — user `rounded-br-[8px]`, assistant `rounded-bl-[8px]` |
| `rounded-[20px]` | File chips, widget tiles, muted bubble variant |
| `rounded-[18px]` | Menus, Today buckets, error banners, task-summary blocks |
| `rounded-[16px]` | Inner stat cards, settings nav rows, insets |
| `rounded-[14px]` | `.btn`, FAQ rows, rail insets |
| `rounded-[12px]` | Config rows, list rows |
| `.squircle-control` (10px + `corner-shape: squircle`) | Compact toolbar controls in Tasks |

- **Concentric nesting rule:** a nested element uses the parent radius minus its padding
  (`--r-inner` = 12px inside a 28px card). Never nest two 28px radii.
- `.rounded-squircle-card` sets `corner-shape: squircle` (progressive enhancement).

### 7.2 Surface classes (the only sanctioned shells)

| Class | Recipe | Use for |
|---|---|---|
| `.card` | `--card` bg + `--border` + shadow + rim + `blur(30px)`; hover → `--card-hover` | Generic cards (landing FAQ uses it) |
| `.hark-card` | `--hark-card-bg/fg/border` + `0 16px 40px rgba(9,12,20,.16)` + `blur(24px)` | The default content panel everywhere |
| `.chrome-pill` | `--chrome-pill-bg/border` + shadow + rim + `blur(24px) saturate(150%)` | Floating chrome controls (tabs, search, rail toggle) |
| `.chrome-control` | `--chrome-home-bg/ink` + `--chrome-control-border` + shadow | Solid chrome buttons |
| `.composer-black` | `--composer-bg` + `--composer-border` + `--composer-shadow` | Composer host |
| `.rail-card` / `.rail-inset` | `--panel-*`, 20px radius, `blur(22px)` / flat inset | Left-rail panels, A2UI insets |
| `.approval-surface` | `--approval-bg` + border + 24px + `blur(24px)` | Inline approvals |
| `.bubble-user` / `.bubble-assistant` | conversation tokens + rim; assistant adds `blur(18px)` | Message bubbles |
| `.top-fade` | vertical gradient from `--bg-from` to transparent | Keeps chrome legible over scrolling content |
| `.scroll-soft` | thin scrollbar, 18 % text-colour thumb | Every scroll region |
| `.glass` | `--glass` + `blur(40px) saturate(140%)` | *(only used by the dormant `FloatingDock` — §17.4)* |

### 7.3 Layering (z-index map)

| Layer | z | Notes |
|---|---|---|
| Ambient background | `-10` | fixed, `pointer-events-none`, `aria-hidden` |
| `.top-fade` scrim | `20` | `h-32` under the chrome |
| Settings mobile header | `30` | sticky |
| Top chrome, composer stack, jump button | `40` | fixed |
| Search modal / mock badge | `50` | full-screen overlays |

### 7.4 Elevation & blur budget

Reality check: frosted blur is used liberally (chrome, cards, bubbles, composer). Rules for new
work:

- Content cards: `.hark-card` (one blur) — never stack a blur inside another blurred card; use a
  flat `--panel-inset-strong` child instead.
- Modals may add one backdrop blur (`bg-black/40 backdrop-blur-2xl`) on top of surface blurs.
- Never animate `backdrop-filter` or `filter`; clouds animate `transform` only.

---

## 8. Motion

### 8.1 One physical character

- CSS: `--ease-spring` (§5.10) for transitions on transform/background.
- framer-motion: springs tuned to the same feel. Canonical configs in use:

| Context | Config | File |
|---|---|---|
| Global default / buttons | `{stiffness: 400, damping: 30}` | `InputPill`, `NotificationCard` |
| Message entry | `{420, 26, mass: 0.9}` | `MessageItem` |
| Card entry (briefing parity with chat) | `{480, 20, mass: 0.9}` | `TaskCard` |
| Tab capsule | `{500, 35}` | `HarkTopChrome` |
| Dock icon | `{400, 30}` | `FloatingDock` |
| Landing pop | `{260, 17}` (bounce), `{140, 20}` (rise) | `LandingRoute` |
| Pinned pill | `{320, 24}` | `HeroMockup` |
| Thinking capsule | `{420, 30}` | `ThinkingCapsule` |
| Beam morph (critically damped) | `{64, 16, mass: 1}` | `handoff-beam` |

- Durations for plain CSS transitions observed: 150–450ms; ambient `transition-colors 700ms`
  on clouds; body background 500ms.
- **Press feedback is universal:** `hover:scale-[1.01–1.05]`, `active:scale-95/97/98`,
  `transition-transform` with spring easing.

### 8.2 Choreography rules

- Entrance = opacity + `y` lift (12px) + optional blur-in (landing words), staggered
  0.05–0.12s.
- Expanding regions (FAQ, hero cards, detail reveals) animate `height: 0 → auto` via
  `AnimatePresence` (~0.24–0.26s, ease `[0.4,0,0.2,1]`).
- **Stream smoothing:** streamed text is revealed via `requestAnimationFrame` at ~130ms
  catch-up so batched SSE deltas glide instead of jumping (`MessageStream`).
- **Stick-to-bottom:** transcript auto-scrolls only when within `STICK_THRESHOLD = 120px` of
  the bottom; a jump button appears past `240px`. Never yank a user who scrolled up.
- Ambient clouds loop `drift` 18s infinite; the thinking dots pulse 1.2s staggered.

### 8.3 Reduced motion

- Global kill-switch in `tokens.css`: `@media (prefers-reduced-motion: reduce)` collapses all
  animations/transitions to `0.01ms` and disables smooth scroll.
- Components additionally honour `useReducedMotion()` from framer-motion: landing headline stops
  rotating, hero mockup stops cycling, entrances reduce to opacity-only, message stagger is
  dropped. New animated surfaces must do the same.

---

## 9. Component Vocabulary

### 9.1 Buttons

| System | Spec | Variants |
|---|---|---|
| `.btn` | h-40px, radius 10px, 14px/600, gap 8, spring transform | `.btn-primary` (accent fill), `.btn-soft` (9 % text tint), `.btn-ghost` (`--border-strong` outline), `.btn-quiet` (muted text, 14px padding) |
| `.verb-pill` | h-36px, radius 18px, 13px/600, rim highlight | `.verb-pill-secondary` (tinted bg + hairline) |
| Circular icon buttons | h/w 36–42px, `rounded-full`, muted → text on hover, `active:scale-95` | composer controls, chrome controls |
| Full-round CTA | h-48–50px, `rounded-full`, 14–15px/600, accent fill | Pair, landing CTAs, Approve |

Rules: primary = accent inversion; secondary = tint of `--text`; never introduce a third fill
colour. Disabled = `opacity-45–60` + `pointer-events: none`.

### 9.2 Status & data indicators

- **Source avatar:** `SourceAvatar` — round, `color-mix(--text 10%)` fill, 14 % hairline,
  1.5-stroke lucide icon at 50 % size. Map: `email→Mail`, `calendar→CalendarDays`,
  `chat→MessageCircle`, `alert→ShieldAlert`, unknown → `Bell` ("Vigil").
- **Urgency rail:** 3px left border via `NotificationCard`
  (`border-l-[3px] !border-l-[var(--urgency-*)]`); `critical` additionally earns a dot.
- **Proactivity pill:** `HarkProactivityPill` — full-round `.hark-card` with summary text +
  trailing verb button in `--chrome-active-*` colours. One per surface (home greeting).
- **Verb rows:** compact full-round rows with inline verb button (left rail "Needs you").
- **Status dots:** 6px round; emerald/amber/vermilion/muted (§5.8); `animate-pulse` while active.
- **Progress bars:** 6px, `rounded-full`, track = `color-mix(--text 10%)`, fill = functional
  colour (vermilion for spend, contextual for context window), optional 2px threshold marker.
- **Chips/kickers:** 10.5–11px uppercase rounded-full inset pills (`--panel-inset-strong`).

### 9.3 Icons & brand

- **lucide-react only**, named imports, `strokeWidth` 1.5 (decorative) / 1.6–1.85 (controls),
  sizes 10–18px (11 meta, 13–14 inline, 16–18 chrome/controls).
- **Zero emoji as icons or decoration.**
- Brand spark: `VigilSpark` inline SVG (4-point star path, 16 viewBox) exported from
  `components/chat/MessageItem.tsx`; 14px (`h-3.5 w-3.5`) default.
- Wordmark: serif `vigil` + italic `agent` (see §6.2).

### 9.4 Overlays

- **`DocumentModal`** — full-screen modal portal with backdrop blur; `max-w-4xl` default; hosts
  image previews, PDFs (iframe, `#toolbar=0`), and artifact viewers.
- **`HarkSearchModal`** (`⌘K`/`Ctrl+K`) — `bg-black/40 backdrop-blur-2xl` backdrop, centered
  full-round `.hark-card` search pill (`max-w-lg`), Enter submits to chat, `Escape`/backdrop
  closes, focus lands in the input after 50ms.
- **Dropdown menus** (home mobile switcher, panel add-menu) — `.hark-card` `rounded-[18px]`,
  `p-1.5`, rows `h-10 rounded-[12px]`, selected row shows a `Check`.

### 9.5 Toasts / inline errors

There is no toast system. Errors are **inline where they happen**:
- Chat send failure → urgent banner above the composer (`--tag-urgent-*`, `AlertCircle`,
  Retry + dismiss).
- Home load failure → `.card` banner with `RotateCw` Retry (never a full-page error).
- Settings actions → inline `role="alert"` text or tone labels (`Healthy/Degraded/Offline`).

---

## 10. Surface Specifications

### 10.1 Pair gate (`/pair`)

Own surface, no chrome. Layout: `min-h-dvh`, flex column, top strip (`VIGIL SELF-HOSTED`
kicker), centered 2-column split `max-w-[960px]` (`1fr / 420px` at `lg`), footer line.

- Left: serif wordmark 48/46px + `--text-secondary` pitch (15.5px).
- Right: `.hark-card rounded-[28px] p-7` containing the form:
  - Pairing code field in a `--panel-inset-strong` `rounded-[20px]` well: centered
    `font-mono text-[26px] tracking-[0.14em]`, auto-formatted to `VIG-XXXXXX`, placeholder
    `VIG-000000`.
  - Device-name input, `rounded-[16px]`, hairline border, defaults from platform UA.
  - Errors as `role="alert"` vermilion 12.5px copy — never raw backend strings
    (401 → "That code was not recognised. It expires 10 minutes after boot.").
  - Full-width pill submit, h-50px, accent fill.
- Mock mode: "Simulation mode active. Any code will pair."

### 10.2 Landing (`/landing`)

Single column, `max-w-5xl`, `px-6`, `overflow-x-clip`. Sections in order:

1. **Nav** — fixed, `.chrome-pill` full-round `h-13` bar: serif wordmark, md+ text links
   (`How it works`, `What it watches`, `FAQ`), `Log in` text link, `Pair a device` accent pill.
2. **Hero** — serif rotating headline (two phrases, word-by-word blur-rise, 4.2s loop), 520px
   sub-copy, accent CTA + `.chrome-pill` secondary, then `HeroMockup` (self-playing loop of
   notification cards with `SourceAvatar`, expand-to-detail, action chips).
3. **How it works** — kicker (12px uppercase `tracking-[0.18em]`) + serif-ish sans heading
   `clamp(1.8rem,4vw,2.6rem)`, 3-column `.hark-card rounded-[26px]` steps with numbered titles.
4. **What it watches** — 2×2 `.hark-card` grid, each with icon tile, copy, and a `CountUp`
   stat (tabular, 22px).
5. **FAQ** — single column `max-w-3xl`, `.card rounded-[14px]` accordion rows
   (`aria-expanded`, chevron rotate, height animation).
6. **Final CTA** — `.hark-card rounded-[28px]` centered block, serif headline, accent pill;
   footer line with links + year.

Scroll reveals: `Reveal` wrapper (fade + 28px rise, once, amount 0.3).

### 10.3 App chrome (`HarkTopChrome`)

Fixed header, `pointer-events-none` shell with `pointer-events-auto` children,
`grid-cols-[1fr_auto_1fr]`, `px-4 py-4` (`sm:px-6 py-5`):

- **Left:** rail-cycle button (`.chrome-pill`, 40px round, desktop chat only; cycles
  `Panels → Clock → Hidden`) + serif `vigil agent` brand button (hidden below `sm`).
- **Center:** `.chrome-pill` tab switcher `h-44px`, three tabs **Home / Chat / Tasks**;
  active tab = `layoutId` capsule in `--chrome-active-bg` with `--chrome-active-ink` text
  (spring `{500,35}`), inactive `--chrome-inactive` → `--text` on hover. Tasks tab shows a
  pulsing amber dot + count when background jobs run.
- **Right:** Search pill (42px, `Search` icon + `Search` label + `⌘K` kbd, `sm`+), profile
  42px circle (obsidian, user initials or `UserRound`) → `/agent/settings`.
- `.top-fade` scrim (`h-32`, z-20) sits under the header.

### 10.4 Left rail (chat only, `md`+)

`HarkLeftRail`, three modes: **widgets** (panel stack), **clock** (editorial time), **collapsed**.
Reserves a 324px gutter: chat content uses `md:pl-[324px]` when open. Panel order persisted in
`localStorage['vigil.rail.panels']` (`today`, `usage`, `agenda`, `waiting`).
Panels: `.rail-card` with `PanelHeader` (13.5px/600 title + 6px dot), rows as full-round
inset pills with trailing verb chips. Hidden entirely on mobile chat.

### 10.5 Home (`/agent`, `home` tab)

`DesktopHomeView`, container `max-w-[1180px]`, `px-4/6`, `pt-24/28`, `pb-12`.

1. **Greeting row:** date + device kicker (11.5px uppercase `tracking-[0.08em]`), serif 38px
   time-aware greeting (`timeOfDayGreeting`: Late night / Good morning / Good afternoon /
   Good evening) + first name; right side = the single `HarkProactivityPill` for the top card.
2. **Mobile switcher** (`lg:hidden`): `.chrome-pill` dropdown between `Panels` and
   `Usage & Runtime` — one section at a time, no long scroll.
3. **Asymmetric grid** `lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.92fr)]`, `gap-6`:
   - **Left:** `WidgetsRail` ("Your panels", `.hark-card rounded-[26px]`, inner tiles
     `rounded-[16px] bg-[--panel-inset-strong]`, scroll `max-h-420px`), **Today** panel
     (3 expandable buckets — For You / For Vigil / Blockers — as `rounded-[18px]` inset tiles
     with 24px tabular counts; vermilion count when blockers exist; expanded list with status
     dots; **Recommended move** row), **Memory & Compaction** panel (3 stat tiles + footer).
   - **Right:** **Usage & Model Spend** (serif `$X.XX` figure, 6px vermilion progress),
     **Provider Context** (serif token count, threshold-marked bar, 3 breakdown tiles),
     **Active Configs** (`ConfigRow` list, 12px rows with chevrons → deep-link to settings).
4. Section headers: 11.5px uppercase kickers + text-link actions (`Open Tasks`, `Configure`).

Empty briefing (chat tab with no messages): date kicker, serif `How can I help?` greeting,
proactivity pills or suggestion chips (full-round, hairline), helper line.

### 10.6 Chat (`/agent/chat`)

- **Column:** `max-w-[760px]` centered, `px-4/6`, `pt-28/32`, `pb-44`; rail-open adds the
  324px left gutter. Composer stack is fixed at `bottom-4/6`, `max-w-[740px]`.
- **Stream:** `MessageStream` + `MessageItem`. New-message entrance = fade + 12px lift with
  50ms stagger on cold open; day dividers are hairlines with a centered inset pill label.
- **Bubbles** (`c-message-3-utils/bubble.tsx`): both roles on soft tactile surfaces —
  user end-aligned `rounded-[22px] rounded-br-[8px]`, assistant start-aligned `rounded-bl-[8px]`;
  max-width 88 % (76–78 % `sm`+); 14px/1.6 text; `[overflow-wrap:anywhere]` inside.
- **Meta row:** appears on hover/focus (`opacity-0 → group-hover:opacity-100`), 11px muted:
  time (tabular) · Copy · **Report miss** (assistant only → errata form).
- **Attachments:** `ArtifactCard` chips/tiles above the user bubble; preview via `DocumentModal`.
- **Assistant payload stack:** `ThinkingCapsule` (steps) → `LiveBrowserCard` (browser previews)
  → deliverable `ArtifactCard`s → meta.
- **Under the composer:** `SubagentTray` (background subagents: status dot, label, view/steer/
  stop), workspace chip when a project is active, error banner when send fails.
- **Jump-to-latest:** 36px round button, `bottom-28/32`, appears past 240px gap.

### 10.7 Composer (`InputPill`)

- Host: `.composer-black` + `HandoffBeam` (canvas light band clipped to `radius={28}`,
  palette `mono`, phases `idle | listening | thinking | speaking` with screen-reader phase
  labels via an internal live region).
- Layout: textarea (1→6 rows, `max-h-160px`), 14.5px text, placeholder `Message Vigil`
  (variants: `Steer Vigil mid-run...` while streaming, `Add a message about your attached
  file(s)...` when files present); trailing round controls: **Plus** (attach), **Mic**
  (voice; shows a listening dot + `Listening...` while recording), optional **ArrowUp** (steer),
  then the send/stop button — accent fill when enabled/streaming, 8 % tint when idle;
  `Square` icon while streaming.
- Contract: `Enter` sends, `Shift+Enter` newline; drag-and-drop + paste attach; file chips are
  `.hark-card rounded-[20px]` tiles (96px image thumbs with remove overlay, icon+name rows for
  files); transcription notice appears as `role="status"` above the composer.

### 10.8 Thinking, approvals, artifacts

- **`ThinkingCapsule`** — collapsible step list for a run: paired tool rows (name + duration),
  thoughts, compaction notices; mono for tool payloads; expand/collapse with chevron;
  `defaultOpen` when an approval is pending. Contains inline `InlineApprovalCard` /
  `HarkEmailCard` for pending decisions, plus pause/resume/stop controls while active.
- **`InlineApprovalCard`** — `.approval-surface`: title `Approval Required` + tool-name chip,
  args in a `--panel-inset-strong` `rounded-[16px]` `<pre>`, footer with **Approve** (full-round
  accent) and **Deny** (secondary) at h-40px; resolved state shows check/cross text.
  `gmail_send` and `ask_user` route to their specialized cards.
- **`ArtifactCard`** — deliverables and attachments: format detection (image/pdf/code/sheet/
  html/table), preview vs code tabs, download, **Pin** to widgets, device-size toggles for
  HTML previews.
- **`LiveBrowserCard`** — live browser-run preview with URL line and screenshot region.

### 10.9 Tasks (`tasks` tab)

`TasksWorkspaceView`: full-width workspace under the same chrome — task list with
`squircle-control` filter/toolbar chips (11.5–12px), status via dots + labels, run detail
in-place with `ThinkingCapsule`, recommendations via `RecommendationRow`, create-task flow.
All controls use `.squircle-control` (10px + `corner-shape`), never pills — this surface is a
tool, not a briefing.

### 10.10 Settings (`/agent/settings/:section`)

Desktop (`≥1024px`): container `max-w-[1340px]`, `lg:grid-cols-[290px_minmax(0,1fr)]`, `gap-8`,
`pt-24/28`. Shares `HarkTopChrome` (tabs inactive, `activeTab={null}`).

- **Nav rail:** profile block (obsidian initials circle + name + `Device · Self-hosted`),
  then grouped `.hark-card rounded-[26px]` lists (`divide-y`):
  1. System Preferences, Usage & Runtime
  2. Agents, Memory & Identity, Connectors & MCP, Skills
  3. Approvals & Sandbox + inline **Dark Appearance** switch (26×44px, `role="switch"`)
- Rows: h-12, `rounded-[16px]`, 17px icon, 14.5px label, active = text + 6px dot,
  inactive = `--text-secondary` with chevron.
- **Body:** section components render serif 32px `SectionHeading` + panels; deep links via
  `NAV_ACTIVE_ALIAS` (legacy sections `personalization/watching/profile/...` map onto nav ids).
- Mobile (`<1024px`): `MobileShell` — sticky header with round back/close pills
  (`h-11 w-11`, `rounded-full`), centered 17px title, profile header + grouped nav list;
  sections push as full pages.
- Storage: theme in `vigil.theme`; reasoning-detail visibility in `vigil.showReasoningDetails`.

### 10.11 Widgets / A2UI micro-apps

- Panels are **A2UI surfaces** (`widget_type: 'a2ui_surface'`), zod-validated
  (`version v0.9`, ≤16 components from a fixed catalog: Column/Row/Metric/Sparkline/ProgressBar/
  DataTable/…). Rendered by `A2UISurface`; unknown/invalid payloads fall back to `FallbackCard`.
- Sandboxed HTML previews run in `srcDoc` iframes through `microAppTheme.ts`, which strips
  external Google Fonts, rewrites LLM-default slate-navy backgrounds to Vigil surfaces, and
  injects the host's live token block + semantic aliases (`--background`, `--primary`, …).
  Host token bridge list: `HOST_TOKEN_NAMES` in `microAppTheme.ts`.
- Pinned widgets persist in `localStorage['vigil_pinned_widgets']`.

---

## 11. Colour Semantics & State

| State | Treatment |
|---|---|
| Urgent / critical / failed / over-budget | vermilion `#E5532D` (rail, tag, count, bar, error text) |
| Running / in-progress / degraded | amber dot (`--signal-amber`), `animate-pulse` |
| Completed / healthy / connected | emerald dot (`--signal-emerald`) |
| Idle / cancelled / neutral | `--text-muted` |
| Active chrome selection | `--chrome-active-bg/ink` inversion |
| Disabled | `opacity-45–60` + no pointer events |
| Focus | `outline: 2px solid var(--focus-ring); outline-offset: 3px` on `:where(button, a):focus-visible` |

- Selection: `::selection { background: color-mix(--sky-accent 24%, transparent) }`.
- Tone lines in settings (`StatusLine`): label carries meaning, 6px dot only marks it
  (`Healthy / Degraded / Offline`).

---

## 12. Accessibility (merge gate)

- **Focus:** 2px `--focus-ring` outline, 3px offset, never removed. Translucent hairlines are
  not focus indicators.
- **Reduced motion:** global collapse (§8.3) + `useReducedMotion()` in every animated surface.
- **Live regions:** HandoffBeam ships an internal `LiveRegion` for phase changes;
  `role="status"` on composer notices and drag hints; `role="alert"` on inline errors;
  `aria-live="polite"` patterns for streaming status. New status surfaces must announce.
- **Semantics:** `aria-label` on every icon-only button (attach, mic, send, remove, close, rail
  toggle); `aria-current="page"`/`aria-pressed`/`aria-expanded`/`aria-checked` where applicable;
  the tab switcher is a `<nav aria-label="Primary navigation">`; sections use `aria-label`
  (`Settings navigation`, `Home view` listbox, `Footer`).
- **Keyboard:** `⌘K`/`Ctrl+K` search toggle, `Escape` closes modals/menus, `Enter`/`Shift+Enter`
  composer contract stated via `aria-describedby`-style sr-only labels (`Message Vigil`).
- **Contrast:** body text ≥ 4.5:1 (`--text` on `--card` in both themes), UI boundaries ≥ 3:1;
  never rely on hue alone — pair every colour with text (§11).
- **Images/ornaments:** ambient layers are `aria-hidden` + `pointer-events-none`; avatars are
  `aria-hidden` when decorative.

---

## 13. Performance Budget

- **Icons:** named lucide imports only — never `import * as Icons`.
- **Routes:** `SettingsRoute` is `React.lazy`; keep new heavy surfaces behind lazy boundaries.
- **Blur:** one backdrop layer per card; do not nest blurred surfaces; never animate filters.
- **Ambient:** clouds animate `transform` only (GPU), grain is a static SVG data-URI;
  `background-attachment: fixed` on body is intentional — avoid adding more fixed gradients.
- **Stream:** rAF-smoothed text (§8.2) prevents layout thrash from batched deltas.
- **Scroll:** transcript uses `overscroll-contain` + `ResizeObserver` stick-to-bottom rather
  than polling `scrollHeight` on a timer.
- **Fonts:** two families, `font-display: swap`, preconnects in place. (The Jakarta preload is
  dead weight — §17.2.)
- Target: no long task > 50ms during scroll; smooth 60fps transcript streaming on mid-range
  hardware.

---

## 14. Data-Driven UI Conventions

- **Card ordering** (`lib/format.ts`): urgency rank → `due_at` ascending (no-date last) →
  `created_at` descending; date groups `Today / Tomorrow / Later / No date`.
- **Relative time:** `relativeTime()` (`now / 4m / 2h / 3d / …`), absolute value in `title`.
- **Polling:** cards & approvals 60s (background off), tasks 30s, runs 4s while active / 15s
  idle, settings health 30s, queue 5s. There is no push channel for cards — do not invent one.
- **Idempotency:** every mutation carries a per-action `Idempotency-Key`/scope, stable across
  retries; 409 = replayed success; scopes are namespaced strings (`approval:decide:…`,
  `errata:msg:…`, `widget-delete:…`).
- **Card actions are server-driven:** render `card.actions` in order, index 0 primary; unknown
  `action_type` degrades to disabled — never hard-code button labels.
- **Approvals post to `/approvals/{id}/decision`**, never to card feedback.
- **Errors:** normalised `ApiError {code, message, requestId, status}`; render `userMessageOf()`
  copy, never raw backend dumps.
- **Mock mode is build-time only** (`VITE_VIGIL_MOCK=1`); runtime fallback to fixtures is
  forbidden (a user who loses a token must see an error, not fabricated cards).

---

## 15. File Layout

```text
web/
├── index.html                     # data-theme bootstrap (pre-paint), font preloads/links
├── vite.config.ts                 # @tailwindcss/vite, /api proxy, aliases
├── public/fonts/jakarta-var.woff2 # preloaded but unused — §17.2
├── src/
│   ├── main.tsx
│   ├── App.tsx                    # providers, AuthGate, route table, mock badge
│   ├── styles/tokens.css          # ALL tokens + surface/button/pill classes + keyframes
│   ├── types/index.ts
│   ├── lib/                       # api (bearer, idempotency, 401), sse (fetch reader),
│   │                              # contract (VigilApi), errors, format, mock, idempotency
│   ├── store/                     # useSession, useTheme
│   ├── queries/                   # react-query hooks (cards, chat, runs, tasks, settings…)
│   ├── routes/                    # PairRoute, LandingRoute, HomeRoute, ChatRoute, SettingsRoute
│   ├── components/
│   │   ├── hark/                  # THE live shell: HarkUnifiedApp, HarkTopChrome,
│   │   │                          # DesktopHomeView, HarkLeftRail, Tasks/Projects views,
│   │   │                          # HarkSearchModal, HarkProactivityPill, HarkEmailCard…
│   │   ├── chat/                  # MessageStream/Item, InputPill, ThinkingCapsule,
│   │   │                          # InlineApprovalCard, ArtifactCard, LiveBrowserCard,
│   │   │                          # SubagentTray, MarkdownContent, AskUserQuestionCard
│   │   ├── home/                  # WidgetsRail (live); HomeView/TaskCard/BriefingHeader legacy — §17.4
│   │   ├── landing/               # HeroMockup
│   │   ├── settings/              # SettingsPage (shell/nav) + sections.tsx (all sections)
│   │   ├── widgets/               # registry (A2UI zod schemas), A2UISurface, microAppTheme
│   │   ├── layout/                # AmbientBackground (live); FloatingDock/HeaderBrand legacy
│   │   └── ui/                    # handoff-beam (+ utils), NotificationCard, SourceAvatar,
│   │                              # DocumentModal, ModelPicker, c-message-3-utils/bubble
├── tests/                         # web/tests/*.mjs — empirical stress harnesses
```

### 15.1 Mobile client (`mobile/`, Flutter)

The Flutter client is a **mirror of this design system, not a second one**:

- **Tokens:** `mobile/lib/core/theme/kite_tokens.dart` ports §5 one-to-one — `KiteDark`/`KiteLight`
  mirror the two theme blocks, `KiteTokens` holds shared geometry and signal constants, and each
  name matches its CSS property (`signalErrorText` ↔ `--signal-error-text`). **Any token added or
  changed here must be ported in the same change, in both themes.**
- **Themes:** `core/theme/app_theme.dart` builds Material 3 light/dark `ThemeData` from the tokens
  (Inter + Newsreader text themes, squircle radii, per-brightness progress track);
  `core/theme/theme_cubit.dart` persists `system|light|dark` to `vigil.theme_mode` (web equivalent:
  `vigil.theme` + the pre-paint `data-theme` bootstrap).
- **Surface mapping:** `.hark-card` → card-token container (radius 24–28, hairline);
  `.chrome-pill` → `GlassPanel`; `.bubble-*` → bubble tokens with the 8px tight corner
  (user bottom-right, Vigil bottom-left); `.approval-surface` → approval tokens with full-round
  Approve/Deny pills; `.composer-black` → `InputPill` (full-round pill, accent circle send that
  morphs to stop while streaming); status dots → `signalEmerald`/`signalAmber`; solid vermilion
  fills → `onVermilion` ink; avatars → `avatarBg`/`avatarFg`; errors → `signalError-*`.
- **Icons:** Material icons are the Flutter equivalent of the lucide rule — same monochrome
  discipline, sizes 13–22, still zero emoji.
- **Platform adaptation:** the bottom `NavigationBar` replaces the web top chrome (mobile
  convention); tokens still govern its colours, including the accent-inversion indicator.
- **Format helpers:** `core/utils/format.dart` mirrors `web/src/lib/format.ts` (relative time,
  time-of-day greeting, date kicker, initials) so both clients phrase status identically.

---

## 16. Working Rules (do / don't)

**Do**

- Add tokens to `tokens.css` only, in both theme blocks, and use them via `var(--…)` or
  `color-mix(in srgb, var(--text) N%, transparent)`.
- Reuse the surface classes (§7.2) instead of re-inventing card chrome.
- Use `cn()` (`clsx` + `tailwind-merge`) for conditional class composition.
- Keep new animations spring-shaped and reduced-motion aware.
- Keep uppercase for kickers/tags only; tabular for all live numbers.
- Pair every status colour with a text label.

**Don't**

- Don't hard-code hex/rgb in components (list the exceptions in §17 before adding).
- Don't add a second easing curve, a second card shell, or a second modal system.
- Don't use emoji as icons; don't use `EventSource`; don't put the token in a query string.
- Don't nest blurred surfaces or animate `filter`/`backdrop-filter`.
- Don't add top navbars/footers inside the authenticated app — the chrome is `HarkTopChrome`.
- Don't let the transcript yank scroll position away from a user who scrolled up.

---

## 17. Known Gaps & Discrepancies

Tracked here because this file is the source of truth; each item is a defect in the code (or a
stale doc), not a design decision.

1. **`--font-mono` aliases Inter (P2).** `tokens.css` sets `--font-mono` to the Inter stack, so
   Tailwind's `font-mono` utility renders *sans* — code blocks, run IDs, the pairing code, and
   tool payloads are not monospace despite being styled as such. Fix: point `--font-mono` at a
   real mono (system `ui-monospace` stack or a self-hosted face) or delete the override to
   restore Tailwind's default.
2. **Dead Jakarta preload (P3).** `Plus Jakarta Sans Variable` has a `@font-face` and an
   `<link rel="preload">` in `index.html`, but no component references the family. Remove the
   preload/face, or adopt the family deliberately.
3. **Radius mismatch (P3).** `--r-squircle-xl: 28px` vs `--radius-squircle-xl: 26px` in the same
   `@theme` block — one name will surprise someone. Pick one (28px matches `--r-card`).
4. **Legacy components (P3).** `layout/FloatingDock`, `layout/HeaderBrand`, and
   `home/{HomeView,TaskCard,BriefingHeader}` are unreferenced by any route (the live shell is
   `HarkUnifiedApp` + `DesktopHomeView`; `.glass` exists only for the dead dock). The old
   side-dock navigation they describe appears in `docs/design.md` and the 2026-11-01 spec but not
   in the product. Delete them or wire them up; do not document them as current.
5. **Hard-coded palette colours (P3).** `ThinkingCapsule` and `A2UISurface` use Tailwind
   rose/emerald utilities (`text-rose-400`, `bg-emerald-500/12`…) and `handoff-beam` carries an
   ember hex palette (`#ec5c13`, …). These bypass theming; migrate to §5.8 tokens (the beam's
   ember palette is intentional for its `ember` mode and may stay documented as such).
6. **Avatar hex (accepted).** The profile circle is `#141517`/white in both themes — a brand
   constant, listed here so it is not "fixed" by accident.
7. **Stale documents.** `docs/design.md` (blue/sky accent palette, Plus Jakarta, `/chat` routes,
   side dock) and `docs/superpowers/specs/2026-11-01-web-ui-design.md` describe earlier
   generations. Both are superseded by this file; treat `docs/HARK_PRO_SPECIFICATION.md` as
   reference material only.
8. **Mobile font gaps (P3).** The Flutter client bundles no monospace face (code, run IDs, and
   the pairing code render in the platform `monospace` fallback) and the bundled Newsreader has no
   italic axis, so the mobile wordmark sets `agent` in roman where the web uses italic. Bundle a
   mono face (and italic display) or accept the fallback deliberately.

---

## 18. Verification

Commands (from repository instructions):

```sh
cd backend && uv run pytest tests/unit/ -q                 # backend unit suite
cd backend && uv run pytest tests/unit/test_skill_manifest.py tests/unit/test_hermes_memory.py tests/unit/test_tools.py -q
cd web && npm run build                                    # tsc --noEmit && vite build (typecheck + build)
cd mobile && flutter analyze && flutter test               # Flutter client (analyze must be clean)
```

Checklist for any UI change:

- [ ] No new hex/rgb in components; new tokens added to **both** themes in `tokens.css`.
- [ ] Uses an existing surface class (§7.2) or a documented extension of one.
- [ ] Single spring character — no new `cubic-bezier`, no second easing token.
- [ ] All icons from `lucide-react` (strokeWidth 1.5/1.75) or the `VigilSpark` SVG; zero emoji.
- [ ] Press feedback (`hover`/`active` scale) and `focus-visible` outline present.
- [ ] Reduced-motion path exists for any new animation.
- [ ] Status colours paired with text; urgency uses the 3px rail.
- [ ] Icon-only controls carry `aria-label`; modals close on `Escape`.
- [ ] Numbers use `tabular`; kickers uppercase with `tracking`.
- [ ] Mobile: no overlap at 375px; safe-area insets respected on fixed bottom stacks.
- [ ] Mobile: token changes ported to `kite_tokens.dart` (both themes); `flutter analyze` clean
      and `flutter test` green.
- [ ] `npm run build` passes.
