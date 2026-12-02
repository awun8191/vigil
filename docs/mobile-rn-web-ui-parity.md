# VIGIL web UI parity spec for `mobile-rn`

## Purpose

The React Native app must look very close to this website. This document is the
map for that work. It names the rules, the design system, the screens, and the
decisions. The detail lives in four inventory files next to this one:

| File | Covers |
|---|---|
| `mobile-rn-ui-inventory/home.md` | Home tab, widgets, briefing cards, notification card |
| `mobile-rn-ui-inventory/chat.md` | Chat column, message rows, composer, capsules, cards |
| `mobile-rn-ui-inventory/settings.md` | Settings shell, sections, controls, widget chrome |
| `mobile-rn-ui-inventory/shell.md` | App shell, chrome, rail, workspaces, landing, pair, background |

## How this was verified

- Source: `web/src` read at `main` `2621bd0` on 2026-12-02.
- Live render: mock mode `VITE_VIGIL_MOCK=1 npx vite --port 5199`, opened at
  1440x900 in light and dark, and at 390x844 in light.
- Nine screenshots live in `/root/.hermes/cache/scratch/ui-shots/`:
  `01-landing-light`, `02-pair-light` (redirected to Home, see below),
  `03-home-light`, `04-chat-light`, `05-settings-light`, `06-settings-dark`,
  `07-home-dark`, `08-home-phone-light`, `09-chat-phone-light`.
- Every screenshot was read with vision analysis and compared against the code.
  Two screenshot impressions were wrong and the code won: the three stat cards
  are sub-buttons inside one `Today` card, and Home has no left rail. The rail
  is chat only.
- `/pair` could not be screenshotted in mock mode: mock auth always succeeds,
  so the auth gate redirects `/pair` to `/`. The pair screen spec comes from
  `routes/PairRoute.tsx` in `shell.md` section 7.

## Rules for every screen you build

1. **Never invent a value.** Search the inventory files first, then
   `web/src/styles/tokens.css`. If both are silent, ask.
2. **Copy strings are part of the UI.** Reuse the exact wording from the
   inventory copy sections. Do not rewrite headings, labels, or helper text.
3. **One theme module, same variable names.** Port every CSS variable from
   `tokens.css` into a TypeScript theme with a `dark` and a `light` object.
   Components read the same names as the web classes do.
4. **The website wins over the design file** when they disagree, per the
   owner's instruction of 2026-12-02. Known differences are listed in
   section 6.
5. **Desktop-only pieces stay out of v1** unless section 4 says keep them.
   The phone screenshots show what the web already hides at 390px.

## 1. Design system

### 1.1 Canvas

The body paints four layers, fixed:

```
radial-gradient(ellipse 90% 45% at 18% 8%,  --bg-from        0%, transparent 70%)
radial-gradient(ellipse 85% 50% at 82% 62%, --cloud-1 0%, --cloud-2 48%, transparent 78%)
radial-gradient(ellipse 90% 45% at 24% 88%, --bg-to 65%      0%, transparent 70%)
linear-gradient(180deg, --bg-from 0%, --bg-mid 36%, --bg-to 76%, --bg-to 100%)
```

`AmbientBackground` adds three blurred cloud orbs, a horizon overlay, and a
220px SVG grain tile at `--grain-opacity`.

| Stop | Light | Dark |
|---|---|---|
| `--bg-from` | `#6991BB` | `#212A40` |
| `--bg-mid` | `#9BB8D8` | `#455477` |
| `--bg-to` | `#CFDCEB` | `#455477` |
| `--grain-opacity` | `0.025` | `0.04` |

**Mobile mapping:** Skia draws this once per theme in a `Canvas` that sits
behind every screen. Reanimated cross-fades the two themes over `0.5s`, the web
transition time.

### 1.2 Palette (the variables that carry the look)

| Token | Light | Dark |
|---|---|---|
| `--text` | `#141517` | `#F5F7FA` |
| `--text-secondary` | `#3B424E` | `#C6CDD8` |
| `--text-muted` | `#515B6B` | `#9CA6BA` |
| `--card` | `rgba(255,255,255,0.74)` | `rgba(21,23,28,0.92)` |
| `--card-hover` | `rgba(255,255,255,0.88)` | `rgba(31,35,42,0.95)` |
| `--border` | `rgba(255,255,255,0.84)` | `rgba(255,255,255,0.10)` |
| `--border-strong` | `rgba(20,21,23,0.18)` | `rgba(255,255,255,0.20)` |
| `--glass` | `rgba(255,255,255,0.50)` | `rgba(24,30,44,0.56)` |
| `--accent` | `#141517` | `#FFFFFF` |
| `--accent-ink` | `#FFFFFF` | `#141517` |
| `--chrome-active-bg` | `#141517` | `#FFFFFF` |
| `--chrome-active-ink` | `#FFFFFF` | `#141517` |
| `--bubble-assistant` | `#FFFFFF` | `#15171C` |
| `--bubble-user` | `rgba(255,255,255,0.36)` | `rgba(255,255,255,0.13)` |
| `--composer-bg` | `rgba(255,255,255,0.92)` | `#15171C` |
| `--panel-bg` | `rgba(255,255,255,0.50)` | `rgba(24,30,44,0.56)` |
| `--signal-vermilion` | `#E5532D` | `#E5532D` |
| `--signal-emerald` | `#16A34A` | `#16A34A` |
| `--signal-amber` | `#D97706` | `#D97706` |

Signal rules: vermilion is for spend limits, urgency, and destructive actions
only. Emerald and amber are status dots only. Full tables with all 70+
variables and both themes: the closing table of each inventory file.

### 1.3 Geometry

| Token | Value |
|---|---|
| `--r-squircle-sm` | `18px` |
| `--r-squircle-md` | `20px` |
| `--r-squircle-lg` | `24px` |
| `--r-squircle-xl` | `28px` |
| `--r-inner` | `12px` |
| `--r-control` | `14px` |
| `--r-card` | `28px` |
| Widget inset tile | `16px` |
| Approval surface | `24px` |

The web also sets `corner-shape: squircle` on cards and controls. React Native
has no equivalent, so use plain `borderRadius` with these numbers.

### 1.4 Typography

| Family | Source | Weights used |
|---|---|---|
| Inter (`--font-sans`) | Google Fonts link in `index.html` | 400, 500, 600, 700 |
| Newsreader (`--font-serif`) | Google Fonts link in `index.html` | 400, 500 |
| Mono (`--font-mono`) | Platform stack, no bundle | n/a |

Counts across the code: `font-medium` 225, `font-semibold` 187, `font-normal`
17, `font-light` 2. Build with 500 and 600.

Mobile mapping: bundle both families with `@expo-google-fonts/inter` and
`@expo-google-fonts/newsreader` and load them with `expo-font`. Never fetch
fonts at runtime. Use the platform mono stack for code and the pairing code.

Key styles:

| Element | Value |
|---|---|
| Home greeting | Newsreader 400, `38px`, line-height `1.1`, tracking `-0.02em` |
| Landing hero | Newsreader, `clamp(2.5rem, 6vw, 4rem)` range |
| Kicker | `11.5px`, weight 500, uppercase, tracking `0.08em`, `--text-muted` |
| Card title | Inter 600, `16px`, tracking `-0.015em` |
| Nav and pills | Inter 500, `13px` to `14px` |
| Data labels | Inter 500, `11.5px` to `12px` |
| Chat body | Inter 400, `14px` root, all markdown sizes relative |
| Heading tracking | `-0.015em` global on `h1`-`h6` |

### 1.5 Surfaces

Each class is a recipe. Port them one to one.

| Web class | Background | Blur | Radius | Border | Shadow |
|---|---|---|---|---|---|
| `.glass` | `--glass` | `40px saturate(140%)` | (varies) | `1px` text 10% | `--shadow` |
| `.hark-card` | `--hark-card-bg` | `24px` | `26px` used in code | `1px --hark-card-border` | `0 16px 40px rgba(9,12,20,0.16)` |
| `.chrome-pill` | `--chrome-pill-bg` | `24px saturate(150%)` | full | `1px --chrome-pill-border` | `--shadow` + rim |
| `.rail-card` | `--panel-bg` | `22px saturate(140%)` | `20px` | `1px --panel-border` | `--shadow` + rim |
| `.card` | `--card` | `30px saturate(140%)` | squircle 28 | `1px --border` | `--shadow` + rim |
| `.bubble-user` | `--bubble-user` | none | `16px` in code | `1px` | rim only |
| `.bubble-assistant` | `--bubble-assistant` | `18px saturate(130%)` | `16px` in code | `1px` | rim only |
| `.approval-surface` | `--approval-bg` | `24px` | `24px` | `1px` | `--shadow` + rim |
| `.composer-black` | `--composer-bg` | none | full pill | `1px --composer-border` | `--composer-shadow` |
| `.top-fade` | gradient of `--bg-from` to transparent | none | none | none | none |

Rim: `inset 0 1px 0 0` white at 0.09 dark, 0.9 light.

**Mobile mapping:** use `expo-blur` for the frosted surfaces, and fall back to
the solid variable plus its border where the platform blur is missing or too
slow. Keep the rim as an inner top border. Screenshots show the fallback still
reads as the same design.

### 1.6 Motion

| Name | Value |
|---|---|
| `--ease-spring` | `linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 23.4%, 0.849 28%, 0.937 32.6%, 0.995 37.6%, 1.019 42.2%, 1.026 47.1%, 1.021 54%, 1.001 68.8%, 0.996 82.5%, 1)` |
| Card enter spring | framer `stiffness 480, damping 20, mass 0.9`, stagger `0.07s` per index |
| Secondary springs | `400/30` and `500/35` |
| `rise` | `0.6s`, translateY 12px to 0, opacity 0 to 1 |
| `drift` | `18s` ease-in-out infinite, scale 1 to 1.06 |
| `wave` | `0.9s`, scaleY 0.25 to 1 |
| `thinking-dot` | `1.2s`, three dots offset by `0.16s` |
| Theme change | background `0.5s`, color `0.4s` |
| Button hover | scale `1.03`, active scale `0.96` |

**Mobile mapping:** framer springs map directly to Reanimated
`withSpring(value, { stiffness: 480, damping: 20, mass: 0.9 })`. Keyframes map
to `withRepeat(withTiming(...))`. Honor reduced motion: the web clamps every
animation to `0.01ms` when `prefers-reduced-motion` is set, so read
`AccessibilityInfo.isReduceMotionEnabled`.

## 2. Screens

Routes on the web: `/pair`, `/landing`, `/` and `/agent` (home),
`/agent/chat`, `/agent/chat/:sessionId`, `/agent/settings/:section`. The
`Home`, `Chat`, and `Tasks` tabs are state inside `HarkUnifiedApp`, not
routes, so `Tasks` shares the shell.

| Web screen | RN screen | Layout rule | Inventory |
|---|---|---|---|
| `/pair` | `pair` | Centered card, mono `VIG-` code input, exact form copy | `shell.md` 7 |
| `/landing` | out of scope | Owner decision 2026-12-02: no landing screen in the app | `shell.md` 6 |
| `/agent` home | `home` | `max-w-[1180px]`, grid `1.28fr / 0.92fr`, gap 24 | `home.md` 1 |
| `/agent/chat` | `chat` | Column max `760px`, inner `712px`, rail offset `324px` | `chat.md` 1 |
| `Tasks` tab | `tasks` | Two panes at `1040px` desktop, single pane on phone | `shell.md` 4.1 |
| `/agent/settings/:section` | `settings` | Desktop grid `1340px` with `290px` sidebar, mobile pill shell | `settings.md` 1 |
| `Projects` workspace | out of scope | Exported but never imported, orphaned | `shell.md` 4.2 |

Shared building blocks in the RN app: top chrome, pill tab group, search pill,
avatar, panel card, widget inset tile, kicker, status dot, notification card,
source avatar, verb pill, approval surface, composer pill, thinking capsule,
message row.

## 3. App shell

From `HarkUnifiedApp` and `HarkTopChrome`:

- Fixed top chrome, three zones. Left: serif brand plus a rail toggle on chat.
  Center: pill group `Home`, `Chat`, `Tasks`. Right: search pill `Search ⌘K`
  and a `42px` avatar disc with initials.
- Active pill: `--chrome-active-bg` fill with `--chrome-active-ink` text.
  Inactive: `--chrome-inactive` text on `--chrome-pill-bg`.
- Left rail: `300px`, fixed, chat tab only, hidden below `md`. Modes are
  widgets, clock, and collapsed. See `shell.md` 3.3.
- Scroll model: the page scrolls, the chrome stays fixed, and a `top-fade`
  keeps the chrome legible over content.
- Chat column: `760px` centered, composer pinned to the bottom.

## 4. What the website does at phone width (390px, verified)

- Home: the two-column grid stacks, and a `chrome-pill` dropdown switches
  between `Panels` and `Usage & Runtime`. Cards stack full width.
- Chat: no rail, full width column, assistant bubbles nearly full width,
  user bubbles about 60 to 70 percent and right aligned, composer fixed at the
  bottom as a pill with placeholder `Message Vigil`, a `+` button, a microphone
  button, and a send arrow.
- Top chrome keeps the pill tabs, the search icon, and the avatar.
- No bottom dock and no hamburger: `FloatingDock` is exported but never
  imported, so nothing renders it.
- Settings has a real mobile shell at `1023px` and below: a pill header with a
  section menu. Copy it as the RN settings pattern. See `settings.md` 1.4.

## 5. Assets and libraries

| Web | React Native |
|---|---|
| `lucide-react` icons | `lucide-react-native`, same icon names |
| `framer-motion` | Reanimated 4, springs map 1:1 |
| CSS backdrop blur | `expo-blur`, solid fallback per section 1.5 |
| SVG background, grain, `VigilSpark` | Skia `Canvas`, runtime effect for grain |
| Google Fonts link | `@expo-google-fonts/inter` and `newsreader` |
| `react-router` | `expo-router` |
| TanStack Query, zustand | same, they work on RN |
| `fetch` plus reader for SSE | `expo/fetch` stream reader, RN fetch has none |

Assets on disk: `web/public/fonts/jakarta-var.woff2` is self-hosted but
`--font-sans` points at Inter, so Jakarta is unused. Do not bundle it unless a
screen asks for it.

## 6. Differences between the website and the design file

The Kite file `VIGIL Mobile App` is the design source of truth, and the
website is what the owner asked to match. These differ today:

| Item | Kite page 00 | Website renders | Rule |
|---|---|---|---|
| Light sky stops | `#6991BB` to `#E8EEF5` | `#6991BB`, `#9BB8D8` at 36%, `#CFDCEB` at 76% | Website wins for now |
| Card blur | one `24px` value | `18`, `22`, `24`, `30`, `40px` by surface | Website wins, port per surface |
| Greeting | Newsreader `38px` | Newsreader `400`, `38px` | They agree |
| Kicker | `11.5px`, tracking `0.08em` | same, plus a `12px` date kicker at `0.18em` on legacy screens | Website wins |

Legacy note: `HomeView`, `BriefingHeader`, and `TaskCard` are unrouted. The
live home is `DesktopHomeView`. Do not port the legacy greeting, which uses
Inter semibold instead of Newsreader.

## 7. Build order with parity gates

- [ ] **P1 Theme and canvas.** Theme module from `tokens.css`, fonts, Skia
  background, both themes. Gate: web screenshot of the background at 1440 and
  390 next to the RN web target.
- [ ] **P2 Shell.** Top chrome, pill tabs, search pill, avatar, expo-router
  screens. Gate: same comparison on any screen.
- [ ] **P3 Home.** `DesktopHomeView` structure, mobile switcher, widgets rail,
  greeting, proactivity pill. Gate: side by side at 1440 and 390.
- [ ] **P4 Chat.** Column, bubbles, composer, streaming with `expo/fetch`,
  thinking capsule, approval card, artifact card.
- [ ] **P5 Settings and Pair.** Settings mobile shell first, then the section
  bodies, then the pair screen.
- [ ] **P6 Tasks tab.** Two pane desktop, single pane phone.

After each screen: run the RN app on the web target, screenshot the same
viewport as the web reference, and read both images before calling the screen
done.

## 8. Decisions recorded

From the owner, 2026-12-02:

1. Screens in scope for v1: **Home, Chat, Tasks, Settings**. No landing
   screen. The `pair` screen stays, because the app needs a bearer token to
   run at all.
2. The **logo** is the same launcher mark as the Flutter app in `mobile/`.
   See section 9.
3. The React Native app is the primary build target now.

## 9. Logo and app identity

- Source: `mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`,
  the Flutter launcher mark: a two-tone blue F on transparency, `#54C5F8`
  light blue and `#0468D2` dark blue.
- The generator lives at `/root/.hermes/cache/scratch/make_vigil_icons.py`:
  upscale the 192px source to 1024, snap every pixel to the two logo colours,
  then compose each icon file. Vision review confirmed crisp edges and the
  correct mark geometry.
- Files written under `mobile-rn/assets/images/`: `icon.png` (white ground,
  mark at 72%), `android-icon-foreground.png` (mark at 60% inside the mask
  safe zone), `android-icon-background.png` (white plate),
  `android-icon-monochrome.png` (white silhouette for themed icons),
  `favicon.png`, `splash-icon.png`.
- `app.json`: name `Vigil`, scheme `vigil`, iOS icon set to `icon.png`,
  adaptive background `#FFFFFF`, splash plate `#E8EEF5` with image width 160.
- The template `assets/expo.icon/` directory is removed: it held the Expo
  symbol and nothing referenced it after the icon change.
- In-app brand stays the serif `vigil agent` wordmark from the website
  chrome. The launcher mark is for icons only, unless the owner says
  otherwise.

## 10. Open question: navigation shape

The website keeps the `Home` `Chat` `Tasks` pill group at the top at phone
width. The Flutter app uses a floating glass bottom navigation bar instead,
per `mobile/README.md`. This spec follows the website. If the two mobile apps
must match each other, the bottom bar wins and section 3 changes.
