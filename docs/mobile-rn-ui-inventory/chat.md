# VIGIL web chat screen — UI inventory / React Native build spec

Source of truth: `~/projects/virgil-agent` @ ~`2621bd0`, read-only inventory.

Files read in full:
`web/src/components/chat/{MessageStream,MessageItem,InputPill,ThinkingCapsule,ArtifactCard,InlineApprovalCard,AskUserQuestionCard,SubagentTray,LiveBrowserCard,MarkdownContent}.tsx`,
`web/src/routes/ChatRoute.tsx`,
`web/src/components/ui/c-message-3-utils/{bubble,message}.tsx`,
plus the screen shell ChatRoute delegates to (`web/src/components/hark/HarkUnifiedApp.tsx`), the composer chrome (`web/src/components/ui/handoff-beam.tsx`), the empty-state pill (`web/src/components/hark/HarkProactivityPill.tsx`), top chrome header (`web/src/components/hark/HarkTopChrome.tsx`, context only), and the token/class layer (`web/src/styles/tokens.css`).

Tailwind note: values are Tailwind 4 defaults unless arbitrary (`[…]`). Reference: `space-y-6`=24px, `space-y-4`=16px, `gap-1.5`=6px, `px-4`=16px, `py-3`=12px, `text-[11px]` etc. are literal px. `max-w-2xl`=672px, `max-w-xl`=576px, `max-w-4xl`=896px, `max-w-6xl`=1152px, `max-w-3xl`=768px. There are **no `lg:`/`xl:` breakpoint classes anywhere in the chat components** — the only breakpoints used are `sm:` (640px) and `md:` (768px).

Component index (38): MessageStream, MessageItem, MessageMeta, Divider, VigilSpark, Bubble, BubbleContent, Message, MessageContent, MessageHeader, MessageFooter, MetaDot, MarkdownContent, CodeBlock, ThinkingCapsule, StepStateMark, ReasoningStep, CommandExecutionCard, FileOperationCard, SandboxDocumentCard, WebSearchCard, GenericToolCard, InlineApprovalCard, AskUserQuestionCard, ArtifactCard, FormatIcon, ViewerIconButton, ViewerSegment, LiveBrowserCard, StatusPill, SubagentTray, InputPill, FileChipIcon, HandoffBeam, HarkUnifiedApp, EmptyBriefing, HarkProactivityPill, ChatRoute.

---

## 1. Screen layout (ChatRoute → HarkUnifiedApp)

`ChatRoute.tsx` is 5 lines: `return <HarkUnifiedApp />;` — all layout lives in `HarkUnifiedApp`.

### 1.1 Layer stack (outer → inner)

| Layer | Classes (exact) |
|---|---|
| Root | `relative h-dvh w-full overflow-hidden` |
| Top chrome (fixed) | `pointer-events-none fixed inset-x-0 top-0 z-40 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6 sm:py-5` (HarkTopChrome) |
| Left rail wrapper | `hidden md:block` — **desktop-only**; comment: "Panels rail is a desktop-only feature; never shown on mobile chat" |
| Left rail itself | `scroll-soft fixed left-4 top-[76px] z-30 flex max-h-[calc(100dvh-11rem)] w-[300px] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto pb-2 pr-1 md:left-6 md:top-24 md:max-h-[calc(100dvh-8rem)]` (300px rail) |
| Top fade | `top-fade pointer-events-none fixed inset-x-0 top-0 z-20 h-32` (128px tall gradient scrim) |
| Scroll container | `scroll-soft h-dvh overflow-y-auto overscroll-contain` |
| Chat column, rail open | `md:pl-[324px] md:pr-6` (300px rail + 24px gap); `''` when rail collapsed |
| **Chat column** | `mx-auto w-full max-w-[760px] px-4 pb-44 pt-28 sm:px-6 sm:pt-32` → max content width **712px** at `sm:` (760 − 2×24), 728px at mobile (760 − 2×16); top offset 112px → 128px; bottom reserve 176px for the composer |
| Inner stack | `space-y-4` (16px between the "load earlier" button and MessageStream) |
| Message list gap | `space-y-6` (24px between messages) |
| Composer dock | `pointer-events-none fixed bottom-4 z-40 flex flex-col items-center px-4 sm:bottom-6` + (`railOpen ? 'left-0 right-0 md:left-[324px] md:right-6' : 'inset-x-0'`) |
| Composer max width | wrapper `pointer-events-auto w-full max-w-[740px]`; InputPill root `relative w-full max-w-2xl mx-auto z-40` → effective composer max **672px** |
| Composer row gap (above pill) | `flex items-center gap-2.5` (10px) holding SubagentTray + InputPill |

### 1.2 Scroll behaviour (affects mobile implementation)
- `STICK_THRESHOLD = 120` px gap → auto-stick to bottom; jump button appears when gap > `240` px.
- Auto-scroll on message count / streamed text / streaming / step count changes, `behavior:'auto'`; manual jump uses `behavior:'smooth'`; `ResizeObserver` on the content child re-pins.
- Entering the chat (or session switch) force-jumps to bottom immediately + one `requestAnimationFrame` pass.

### 1.3 "Load earlier messages" (shown only when `messages.length >= 100 && hasMore`)
`flex justify-center` > button `rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-50`
Copy: **"Load earlier messages"** / **"Loading earlier turns..."** (disabled while loading).

### 1.4 Error banner (stream error, `role="alert"`)
`pointer-events-auto mb-2 flex w-full max-w-[740px] items-start justify-between gap-3 rounded-[18px] border border-[var(--tag-urgent-border)] bg-[var(--tag-urgent-bg)] px-4 py-2.5 text-[12.5px] leading-snug text-[var(--signal-vermilion)] backdrop-blur-md`
- Icon `AlertCircle size={15} strokeWidth={1.75}` + `mt-0.5 shrink-0`; message span `[overflow-wrap:anywhere]`
- Actions: **"Retry"** `font-semibold underline underline-offset-2 hover:opacity-80`; dismiss `flex h-5 w-5 items-center justify-center rounded-full hover:bg-[color-mix(in_srgb,var(--text)_10%,transparent)]` with `X size={13} strokeWidth={1.8}`, aria-label **"Dismiss error"**.

### 1.5 Active workspace pill (only when a project is active)
`mb-2 flex items-center justify-center` > `inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1 text-[11.5px] text-[var(--text)] shadow-[var(--shadow)] backdrop-blur-md`
Copy: `FolderKanban size={12}` (`text-[var(--text-muted)]`) + **`Workspace: `** + `<strong>{name}</strong>`; clear button `rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]`, `X size={12}`, aria-label **"Clear active project workspace"**.

### 1.6 Jump-to-bottom button
`fixed bottom-28 z-40 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--text)] shadow-md transition-transform hover:scale-105 active:scale-95 sm:bottom-32` + `left-1/2 -translate-x-1/2`, and `md:left-[calc(50%+150px)]` when rail open.
Icon `ArrowDown size={16} strokeWidth={1.8}`; aria-label **"Scroll to latest message"**.

### 1.7 Empty state — `EmptyBriefing` (rendered as `emptyHint` when 0 messages and not streaming)
- Wrapper `pb-6 pt-6`
- Date line `text-[11.5px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]` — `toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric'})`
- `<h1 className="mt-3 text-[clamp(1.9rem,4vw,2.65rem)] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text)]" style={{fontFamily:'var(--font-serif)'}}>` — `{timeOfDayGreeting()}.` + `<span className="block text-[var(--text-muted)]">How can I help?</span>` (30.4px → 42.4px fluid; serif = Newsreader)
- Waiting cards (max 3): `mt-7 space-y-2` → `HarkProactivityPill`:
  - Pill `hark-card group my-2 flex max-w-xl cursor-pointer items-center justify-between gap-4 rounded-full py-2 pl-5 pr-2 transition-all duration-200 hover:border-[var(--border-strong)]`
  - Summary `truncate text-[13.5px] font-medium text-[var(--text)]`
  - Verb button `flex h-[34px] shrink-0 items-center rounded-full bg-[var(--chrome-active-bg)] px-[18px] text-[12.5px] font-medium text-[var(--chrome-active-ink)] transition-transform hover:scale-[1.03] active:scale-95` — verb copy is data-driven: card verb → action verb → **"Draft"** (`reply`) → **"Clear"** (`dismiss`) → fallback **"Review"**
- No cards → suggestion chips `mt-7 flex flex-wrap gap-2`, each `rounded-full border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]`
  Exact strings: **"What needs me today?"**, **"Draft a reply to the last email"**, **"Summarise the open work"**
- Helper `mt-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]`: **"Ask below, or tap a verb to open a prepared conversation."**

### 1.8 Trailing slot while streaming (passed into MessageStream as `trailing`)
`w-full min-w-0 space-y-2` containing `<ThinkingCapsule active steps={chat.steps} />` and, when a browser preview exists, `<LiveBrowserCard preview={…} live />`.

---

## 2. MessageStream.tsx

Props: `messages, streamedText, streaming, trailing, emptyHint`.

- Root `<div className="w-full min-w-0">`; renders `emptyHint` when `messages.length === 0 && !streaming`.
- List `<ul className="w-full min-w-0 space-y-6" aria-live="polite" aria-relevant="additions text" aria-busy={streaming}>`; each item `<li className="group w-full min-w-0">` (the `group` enables hover-reveal meta).
- Day dividers: computed per message via `toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric'})`; emitted only when the day changes (see `Divider` in §3).
- Cold-start stagger: first render, first 8 messages get `staggerIndex = index`, later messages `0`.
- **Streaming row**: `<motion.div initial={{opacity:0, y:14}} animate={{opacity:1, y:0}} transition={enterSpring} className="flex w-full min-w-0 justify-start">`
  - `enterSpring = {type:'spring', stiffness:420, damping:26, mass:0.9}`
  - Content `w-full min-w-0 max-w-[88%] space-y-2 sm:max-w-[78%]`
  - Streaming bubble `bubble-assistant w-fit max-w-full min-w-0 rounded-[20px] rounded-bl-[7px] px-4 py-3` + `<MarkdownContent content={smoothStreamedText} />`
  - Caret `<span aria-hidden className="mt-1 inline-block h-[1.05em] w-[2px] animate-pulse bg-[var(--text)] align-middle" />` (2px wide, 1.05em tall, `animate-pulse` = Tailwind 2s ease-in-out infinite opacity)
- **Smoothed stream text** (`useSmoothedStreamText`): requestAnimationFrame pacing; frame dt clamped `8–64ms`; `charsPerMs = max(0.06, remaining/130)`, step `max(1, ceil(charsPerMs*dt))` → ~120–180ms catch-up, ≥1 char/frame; snaps to full text when not streaming or on text reset.

---

## 3. MessageItem.tsx (+ MessageMeta, Divider, VigilSpark)

### 3.1 Row entrance
`<motion.div initial={reduced ? {opacity:0} : {opacity:0, y:12}} animate={{opacity:1, y:0}} transition={reduced ? {duration:0.2} : {...enterSpring, delay}} className="w-full min-w-0">` where `delay = staggerIndex * 0.05` (0–0.35s), `enterSpring = {type:'spring', stiffness:420, damping:26, mass:0.9}`; `useReducedMotion()` collapses to a 0.2s opacity fade.

### 3.2 User message (right)
- Row `flex w-full min-w-0 justify-end`
- Column `group flex min-w-0 max-w-[88%] flex-col items-end gap-1.5 sm:max-w-[76%]` (gap 6px)
- Attachments row (if any) `flex flex-wrap justify-end gap-2` → `<ArtifactCard variant="attachment">`
- Bubble wrapper motion `{scale:0.96} → {scale:1}` with `transformOrigin:'bottom right'`, `{...enterSpring, delay: delay+0.03}` (reduced: `{duration:0.2}`), `min-w-0 max-w-full`
- `<Bubble variant="user"><BubbleContent>` → `<span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>`
- **Failure line** (when `local_state==='failed' && failure_reason`): `mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--signal-vermilion)]` + `AlertCircle size={13} strokeWidth={1.75}` + `<span className="[overflow-wrap:anywhere]">{failure_reason}</span>`
- Meta row aligned `end`, `sending={local_state==='sending'}`

### 3.3 Assistant message (left)
- Row `flex w-full min-w-0 justify-start`
- Column `group flex w-full min-w-0 max-w-[88%] flex-col items-start gap-1.5 sm:max-w-[78%]`
- Order: ThinkingCapsule (`w-full min-w-0`, only when `run_id && hasSemanticSteps`) → bubble/task-summary → browser previews (`w-full min-w-0 space-y-2 pt-1`) → deliverables (`w-full min-w-0 space-y-2 pt-1`) → meta
- Normal bubble `<Bubble variant="assistant" className="w-fit max-w-full"><MarkdownContent content={…} /></Bubble>`
- **Task Run Summary card** (content starts with `[TASK RUN SUMMARY |`):
  - Card `w-full rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] text-[var(--text)]`
  - Header `flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2`
  - Eyebrow `text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]` → **"Task Run Summary"**
  - Title `mt-0.5 text-[13.5px] font-semibold text-[var(--text)]` (default **"Background Task"**)
  - Status cluster `flex shrink-0 items-center gap-2 text-[11px] text-[var(--text-muted)]`: `<span className="capitalize">{status with _ → space}</span>` + optional `<span className="font-mono">· {runId.slice(0,8)}</span>` (default status **"unknown"**)
  - Document chips `mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-muted)]`, chip `rounded-md border border-[var(--border)] bg-[var(--surface-solid)] px-2 py-0.5 font-mono`
  - Body `mt-2.5` → MarkdownContent

### 3.4 `MessageMeta` (time / copy / report)
- Wrapper `space-y-1.5`
- Meta row: `flex items-center gap-2 px-1 text-[11px] text-[var(--text-muted)] opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100` + `justify-end` (user) / `justify-start` (assistant) → **hidden until hover/focus on the message group; 200ms fade**
- Time `<span className="tabular-nums">{hour:'numeric', minute:'2-digit'}</span>`; when `sending`: `inline-flex items-center gap-1` + `Clock size={11} strokeWidth={1.5}` + **"Sending"**
- Separator `<span aria-hidden>·</span>`
- Copy button `inline-flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]`
  - Idle: `Copy size={11} strokeWidth={1.5}` + **"Copy"**, aria-label **"Copy message"**
  - Copied (2000ms): `Check size={11} strokeWidth={2} className="text-[var(--text)]"` + **"Copied"** (`text-[var(--text)]`), aria-label **"Copied message"**
- Report (assistant only):
  - Button `inline-flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--signal-vermilion)]`, `ThumbsDown size={11} strokeWidth={1.5}` + **"Report miss"**, aria-label **"Report miss"**, title **"Flag response as a miss in Errata Ledger"**
  - Reported state `inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-[var(--signal-amber)]` → **"Reported"**
- Errata form (opens on toggle): `flex flex-wrap items-center gap-1.5 rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-2.5 py-2`
  - input `min-w-[200px] flex-1 bg-transparent text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]`, placeholder **"What went wrong or missed the mark?"**
  - submit `rounded-full bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--btn-primary-ink)] disabled:opacity-45` → **"Log errata"**
  - empty note fallback sent: `` `User reported miss on reply: ${messageSnippet}` `` (snippet = first 180 chars)

### 3.5 `Divider` (day separator)
`mb-5 flex items-center gap-3 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)]`
- Rules: `<span className="h-px flex-1 bg-[var(--border)]" />` ×2
- Label: `<span className="rounded-full bg-[var(--panel-inset)] px-2.5 py-1">{weekday, month, day}</span>`

### 3.6 `VigilSpark` (inline SVG mark, "zero emoji, crisp at 14px")
`viewBox="0 0 16 16" fill="currentColor" aria-hidden` + `h-3.5 w-3.5 shrink-0`
Path: `M8 1C8.55 4.6 11.4 7.45 15 8C11.4 8.55 8.55 11.4 8 15C7.45 11.4 4.6 8.55 1 8C4.6 7.45 7.45 4.6 8 1Z`

### 3.7 Attachment parsing constants (copy/logic, not visual)
- Marker `[Attached Files in /workspace]`
- Default prompt **"Please inspect the attached file(s) and help me with them."** (stripped from display when it is the whole head)

---

## 4. c-message-3-utils/bubble.tsx + message.tsx

### 4.1 Bubble variants (exact class strings)
| Variant | Classes |
|---|---|
| `user` (default) | `bubble-user rounded-[22px] rounded-br-[8px]` |
| `assistant` | `bubble-assistant rounded-[22px] rounded-bl-[8px]` |
| `default` | `bubble-user rounded-[22px] rounded-br-[8px]` |
| `muted` | `rounded-[20px] rounded-tl-[8px] border border-[var(--border)] bg-[var(--panel-inset)]` |

All bubbles get base: `min-w-0 max-w-full px-4 py-3 text-[14px] leading-[1.6] text-[var(--text)]` (16px/12px padding, 14px text, 22.4px line-height).
`BubbleContent`: `min-w-0 max-w-full [overflow-wrap:anywhere]`.
Directional cue = asymmetry only: user corner tightened bottom-right 8px, assistant bottom-left 8px (streaming assistant bubble in MessageStream uses 20px radius with `rounded-bl-[7px]`).

### 4.2 Surface CSS (tokens.css)
```css
.bubble-user      { background: var(--bubble-user); border: 1px solid var(--bubble-user-border); box-shadow: var(--shadow-rim); }
.bubble-assistant { background: var(--bubble-assistant); border: 1px solid var(--bubble-assistant-border); box-shadow: var(--shadow-rim);
                    backdrop-filter: blur(18px) saturate(130%); }
```
Dark: user `rgba(255,255,255,0.13)` / border `rgba(255,255,255,0.14)`; assistant `#15171C` / border `rgba(255,255,255,0.10)`.
Light: user `rgba(255,255,255,0.36)` / border `rgba(20,21,23,0.07)`; assistant `#FFFFFF` / border `rgba(20,21,23,0.06)`.
`--shadow-rim` = `inset 0 1px 0 0 rgba(255,255,255,0.09)` (dark) / `inset 0 1px 0 0 rgba(255,255,255,0.9)` (light).

### 4.3 Message primitives (defined; MessageItem does not use them — useful RN parity hooks)
| Component | Classes |
|---|---|
| `Message` | `flex w-full` + `justify-end`/`justify-start` |
| `MessageContent` | `flex min-w-0 max-w-[85%] flex-col gap-1.5` |
| `MessageHeader` | `flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-muted)]` |
| `MessageFooter` | `flex items-center justify-start gap-1.5 text-[12px] text-[var(--text-muted)]` |
| `MetaDot` | `size-1 shrink-0 rounded-full bg-[color-mix(in_srgb,var(--text)_40%,transparent)]` (4px dot) |

---

## 5. MarkdownContent.tsx (+ CodeBlock)

### 5.1 Root
`w-full max-w-full min-w-0 text-[14px] leading-[1.35] text-[var(--text)] [overflow-wrap:anywhere] {className}` → **sans 14px / 18.9px line-height**. Plugins: `remark-gfm`, `remark-math` (`singleDollarTextMath:false`), `rehype-katex` (+ `katex/dist/katex.min.css`).

### 5.2 Element typography (all sizes relative to 14px root)
| Element | Classes |
|---|---|
| `p` | `mb-2.5 last:mb-0 leading-[1.35] [overflow-wrap:anywhere]` |
| `ul` | `mb-2.5 last:mb-0 list-disc space-y-1 pl-5 marker:text-[var(--text-muted)]` |
| `ol` | `mb-2.5 last:mb-0 list-decimal space-y-1 pl-5 marker:font-medium marker:text-[var(--text-muted)]` |
| `li` | `leading-[1.35] pl-0.5 [overflow-wrap:anywhere]` |
| `h1` | `mb-3 mt-6 first:mt-0 text-[1.35em] font-semibold tracking-[-0.02em] text-[var(--text)]` (18.9px) |
| `h2` | `mb-2.5 mt-5 first:mt-0 border-b border-[var(--border)] pb-1.5 text-[1.18em] font-semibold tracking-[-0.015em] text-[var(--text)]` (16.5px) |
| `h3` | `mb-2 mt-4 first:mt-0 text-[1.06em] font-semibold tracking-[-0.01em] text-[var(--text)]` (14.8px) |
| `h4` | `mb-1.5 mt-3 first:mt-0 text-[0.96em] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]` (13.4px) |
| `blockquote` | `my-3.5 rounded-r-[10px] border-l-[3px] border-[var(--border-strong)] bg-[color-mix(in_srgb,var(--text)_3.5%,transparent)] py-2.5 pl-4 pr-3 text-[0.96em] text-[var(--text-muted)]` |
| `hr` | `my-5 border-0 border-t border-[var(--border)]` |
| `a` | `inline-flex items-baseline gap-0.5 font-medium text-[var(--text)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:decoration-[var(--text)]`; external (`^https?://`) gets `target="_blank" rel="noreferrer noopener"` + `ArrowUpRight size={12} strokeWidth={1.75} inline-block shrink-0 translate-y-[1px] text-[var(--text-muted)]` |
| inline `code` | `rounded-[6px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] px-1.5 py-0.5 font-mono text-[0.86em] font-medium text-[var(--text)] [overflow-wrap:anywhere]` (12px) |
| `strong` | `font-semibold text-[var(--text)]` |
| checkbox | `mr-2 h-3.5 w-3.5 translate-y-[1px] rounded accent-[var(--hark-control-bg)]` (read-only) |
| table wrapper | `my-4 w-full max-w-full overflow-hidden rounded-[12px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2.5%,transparent)] shadow-xs` + `scroll-soft w-full max-w-full overscroll-x-contain overflow-x-auto` |
| `table` | `w-max min-w-full border-collapse text-left text-[13.5px] leading-[1.45] tabular-nums` |
| `thead` | `border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_5%,transparent)]` |
| `th` | `whitespace-nowrap px-4 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text)]` |
| `td` | `min-w-[112px] max-w-[260px] whitespace-normal border-t border-[var(--border)] px-4 py-2.5 align-top leading-[1.45] text-[var(--text-muted)] [overflow-wrap:break-word]` |
| `pre` | passed through (children rendered by `code` handler) |

### 5.3 CodeBlock (fenced code)
- Outer `hark-card my-4 w-full max-w-full min-w-0 overflow-hidden rounded-squircle-md p-1` (squircle 20px, 4px padding)
- Inner `overflow-hidden rounded-squircle-sm border border-[var(--border)] bg-[color-mix(in_srgb,var(--hark-card-fg)_4%,var(--hark-card-bg))]` (squircle 18px)
- Header `flex items-center justify-between border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] px-3.5 py-2`
  - Shell langs (`bash sh zsh shell console terminal`) → `Terminal size={13} strokeWidth={1.6}`; else `FileCode2 size={13} strokeWidth={1.6}`; both `shrink-0 text-[var(--text-muted)]`
  - Language label `truncate font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)]`, fallback **`text`**
  - Line count (>1 line) `rounded-full bg-[color-mix(in_srgb,var(--text)_7%,transparent)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]` → **`{n} lines`**
  - Copy button `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border border-transparent px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border)] hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95`
    - Copied (2000ms): `Check size={12} strokeWidth={2} text-[var(--text)]` + **"Copied"**; idle `Copy size={12} strokeWidth={1.5}` + **"Copy"**; aria-label **"Copy code to clipboard"** / **"Copied code"**
- `pre` `scroll-soft max-w-full overscroll-x-contain overflow-x-auto p-3.5 font-mono text-[13px] leading-[1.65] text-[var(--text)]`, `<code className="block min-w-0">`

### 5.4 KaTeX overrides (tokens.css)
`.katex-display { overflow-x:auto; overflow-y:hidden; max-width:100%; margin:0.85em 0; padding:0.5rem 0.75rem; border-radius:10px; background:color-mix(in srgb,var(--text) 3.5%,transparent); border:1px solid var(--border); scrollbar-width:thin; }`; `.katex { font-size:1.04em; line-height:1.3; }`

---

## 6. ThinkingCapsule.tsx

Props: `active, paused, steps, summary, defaultOpen, onPause, onResume, onStop`. Renders `null` when `!active && items.length === 0`.

### 6.1 Container + status pill
- Container `my-1.5 w-full max-w-2xl min-w-0` `role="status" aria-live="polite"` → **672px cap**
- Pill row `flex flex-wrap items-center gap-1.5`
- `pillSurfaceClass` = `group inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-3.5 py-1.5 text-left text-[12.5px] font-medium text-[var(--text-secondary)] backdrop-blur-md transition-colors`
  - When `showReasoningDetails` (theme toggle) it's a `<button>` adding `cursor-pointer hover:border-[var(--border-strong)] hover:text-[var(--text)]` with `aria-expanded`; otherwise a plain `<div>`.
  - `aria-label`: active → (`paused ? 'Paused by user' : 'Vigil is thinking'`), else the summary text.
- Pill content: `thinking-dots` span (`thinking-dots shrink-0 text-[var(--text)]`, 3 × 4px dots, gap 3px, height 12px) + `<span className="truncate text-[var(--text)]">{displaySummary}</span>` + (active && elapsed>0) `<span className="shrink-0 tabular-nums text-[var(--text-secondary)]">· {elapsedSeconds}s</span>` + chevron `<motion.span animate={{rotate: open?180:0}} transition={spring}>` `ChevronDown size={13} strokeWidth={1.75}` (`spring = {type:'spring', stiffness:420, damping:30}`)
- **Summary copy (exact templates)**:
  - active + paused → **"Paused by user"**
  - active, latest tool has no result, tool=`bash` → **`Running $ {command.slice(0,42)}{cmd.length>=42?'…':''}`**
  - active, `deliver_file`/`generate_document` pending → **"Preparing document..."**
  - active, other tool pending → **`Running {tool_name with _ → space}...`**
  - active, tool has result → **"Synthesizing response..."**
  - active, reasoning stage w/ 0 tools → **"Thinking..."**
  - active fallback → **`Working through {n} steps...`** or **"Thinking..."**
  - inactive → **`Executed {n} action(s)`** (`action` when n===1) or **"Thought process"**
- Control pills (only when handlers passed — MessageItem passes none, so they are desktop-chat-session extras):
  - shared `inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] backdrop-blur-md transition-colors`
  - Pause: `hover:border-[var(--border-strong)] hover:text-[var(--text)]`, `Pause size={11} strokeWidth={2}`, label **"Pause"**, aria-label **"Pause run"**
  - Resume: text `text-[var(--text)]`, `Play size={11} strokeWidth={2}`, **"Resume"**, aria **"Resume run"**
  - Stop: `hover:border-[var(--signal-error-border)] hover:text-[var(--signal-error-text)]`, `Square size={10} strokeWidth={2}`, **"Stop"**, aria **"Stop run"**

### 6.2 Timeline (left rail)
- Reveal: `<motion.div initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} transition={{duration:0.24, ease:[0.22,1,0.36,1]}} className="overflow-hidden">`
- `<ol className="relative mt-2.5 ml-3 space-y-2.5 border-l border-[var(--border-strong)] pl-4">` → 12px indent, 1px rail, 10px item gap, 16px content pad
- Item entrance `initial={{opacity:0, y:8, scale:0.985}} animate={{opacity:1,y:0,scale:1}} transition={{type:'spring', stiffness:460, damping:32, mass:0.8}}`, `className="relative min-w-0"`
- Node `absolute -left-[25px] top-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-solid)]` (18px circle on the rail)
- Visibility rule: with `showReasoningDetails` → all items and open-state toggles; without → only `approval_required` items are listed (no chevron).

### 6.3 StepStateMark (running / pending / ok / error)
`<AnimatePresence mode="wait" initial={false}>` + motion `initial/animate {opacity,scale}` 0↔1, `exit`, `transition={{duration:0.14, ease:[0.22,1,0.36,1]}}`
| State | Render |
|---|---|
| running | `RotateCw size={12} strokeWidth={2} className="shrink-0 animate-spin text-[var(--text-muted)]"` |
| pending | `<span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)] opacity-50" />` |
| error | `inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--signal-vermilion)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--on-vermilion)] shadow-xs` + `XCircle size={11} strokeWidth={2}` + `` `exit ${exitCode}` `` or **"failed"** |
| ok | `Check size={13} strokeWidth={2} className="shrink-0 text-[var(--text-muted)]"` |

### 6.4 Shared tool-card surface (all four card types)
`w-full min-w-0 overflow-hidden rounded-[12px] border border-[var(--panel-border)] bg-[var(--panel-bg)] backdrop-blur-md transition-colors hover:border-[var(--border-strong)]`
(SandboxDocumentCard omits the hover rule and adds `p-3`.)

### 6.5 ReasoningStep
- `group/thought relative py-0.5 text-[13px] leading-[1.6] text-[var(--text-secondary)]`; `<p className="[overflow-wrap:anywhere] whitespace-pre-wrap ${!expanded && isLong ? 'line-clamp-2' : ''}">`
- Clamps at `content.length > 220`; toggle button `mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]` → **"Read more"** / **"Show less"** + `ChevronDown size={11}` `transition-transform duration-200` + `rotate-180` when expanded.

### 6.6 CommandExecutionCard (`bash`)
- Header `flex items-center justify-between gap-3 px-3 py-2 font-mono text-[12px]` (+ `cursor-pointer select-none` when expandable; Enter/Space toggles)
- `$` `select-none font-semibold text-[var(--text-secondary)]`; command `truncate text-[var(--text)]` fallback **`bash`**
- Copy btn `rounded p-1 text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] group-hover:opacity-100 focus:opacity-100 sm:opacity-60` — `Check size={11} text-[var(--signal-success-text)]` when copied (1800ms) else `Copy size={11} strokeWidth={1.5}`; aria **"Copy command"**
- Chevron `ChevronDown size={13} strokeWidth={1.5}` + `text-[var(--text-muted)] transition-transform duration-200` (+`rotate-180`)
- Drawer motion duration `0.24`, ease `[0.22,1,0.36,1]`; drawer `overflow-hidden border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_85%,transparent)]`; body `space-y-2.5 p-3 font-mono text-[11.5px]`
- Section labels `mb-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)]`: **"Command"**, **"Output"**; **"Stderr"** uses `text-[var(--signal-error-text)]`
- Presets: command `pre` `scroll-soft overflow-x-auto rounded-[7px] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] p-2.5 leading-relaxed text-[var(--text)] whitespace-pre-wrap [overflow-wrap:anywhere]` prefixed **`$ `**; stdout `pre` same + `max-h-52` `text-[var(--text-muted)]`; stderr `pre` `scroll-soft max-h-40 overflow-auto rounded-[7px] border border-[var(--signal-error-border)] bg-[var(--signal-error-bg)] p-2.5 leading-relaxed text-[var(--signal-error-text)]`
- Expand triggers: `command.length > 72 || command.includes('\n')` or has output.
- Fallback error `<p className="text-[var(--signal-error-text)]">{errorText}</p>`

### 6.7 FileOperationCard (`read|read_document|write|edit`)
- Header button `flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12.5px]` (`cursor-pointer` / `cursor-default` when no details)
- Verb labels: **"Read"** (read), **"Inspected"** (read_document), **"Wrote"** (write), **"Edited"** (edit) — `shrink-0 font-medium text-[var(--text-secondary)]`; path `truncate font-mono text-[12px] text-[var(--text)]` (default `/workspace`)
- Drawer motion `{duration:0.18}` (default easing); drawer shell identical to §6.6; body `space-y-2 p-3`
- Edit diff grid `grid gap-1.5 font-mono text-[11px]`: `-` pre `scroll-soft max-h-36 overflow-auto rounded-[7px] border border-[var(--signal-error-border)] bg-[var(--signal-error-bg)] p-2 text-[var(--signal-error-text)]`; `+` pre with `--signal-success-*`
- Preview pre `scroll-soft max-h-48 overflow-auto rounded-[7px] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-muted)]`; error `<p className="font-mono text-[11px] text-[var(--signal-error-text)]">`

### 6.8 SandboxDocumentCard (`deliver_file|generate_document`)
- Card `... p-3` (shared shell)
- Icon tile `flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] text-[var(--text)]` + `FileDown size={15} strokeWidth={1.6}`
- Title `truncate text-[13px] font-semibold text-[var(--text)]`; format chip `shrink-0 rounded bg-[color-mix(in_srgb,var(--text)_8%,transparent)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]`
- Meta `flex items-center gap-2 text-[11px] text-[var(--text-muted)]`: filename `truncate font-mono`, `·`, `tabular-nums` size formatted `B` / `KB (1dp)` / `MB (2dp)`
- Buttons: **Save** `inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_12%,transparent)]` + `FileDown size={12} strokeWidth={1.75}`
  **Copy/Copied/Path** `inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]` (copied 1800ms → `Check size={12}` + **"Copied"** in `text-[var(--signal-success-text)]`; no body → **"Path"**)
  chevron `ChevronDown size={13}` + `transition-transform duration-200` rotate-180
- Body `mt-2.5 border-t border-[var(--border)] pt-2.5` > `pre` `scroll-soft max-h-56 overflow-auto rounded-[8px] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text)] whitespace-pre-wrap`

### 6.9 WebSearchCard (`web_search|web_fetch|exa_*|*search*`)
- Header button `flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12.5px]`
- Labels **"Fetched"** (fetch/contents) / **"Searched"** — `shrink-0 font-medium text-[var(--text-secondary)]`; query `truncate text-[var(--text)]` wrapped in curly quotes `“{query}”`; else url `truncate font-mono text-[11.5px] text-[var(--text)]` + ` (+{n-1})`
- Expand only when output exists; plain conditional div (no height motion): `border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_85%,transparent)] p-3` > `pre` `scroll-soft max-h-52 overflow-auto rounded-[7px] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap [overflow-wrap:anywhere]`

### 6.10 GenericToolCard (everything else, incl. `skill_load|manage_tasks|ask_user|gmail_*`)
- Label templates: `` `Loaded skill ${name}` ``, `` `Tasks (${operation ?? 'update'})` ``, `` `Asked: ${question}` ``, else `tool_name.replace(/_/g,' ')`; `truncate font-medium text-[var(--text)]`
- Header `flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12.5px]`; expand disabled when no args+result
- Drawer motion duration `0.24` ease `[0.22,1,0.36,1]`; body `space-y-2 p-3 font-mono text-[11px]`; args pre `scroll-soft max-h-40 overflow-auto rounded-[7px] bg-[color-mix(in_srgb,var(--text)_4%,transparent)] p-2 text-[var(--text-muted)]`; result pre `... max-h-44 ... text-[var(--text)]`
- Gmail drafts with subject/body render `HarkEmailCard` (component outside this inventory).

### 6.11 Timeline node icons (`getTimelineNodeIcon`)
thought → `thinking-dots` span; approval → `ShieldAlert size={11} strokeWidth={1.75} text-[var(--text)]`; compaction → `Archive 11/1.75 text-[var(--text-muted)]`; `bash` → `Terminal`; read/read_document/write/edit → `FileCode2`; deliver_file/generate_document → `FileDown text-[var(--text)]`; web_search/web_fetch/exa_*/…search → `Globe`; `skill_load` → `Puzzle`; `manage_tasks` → `ListChecks`; `ask_user` → `HelpCircle text-[var(--text)]`; `gmail*` → `Mail`; `calendar*` → `Calendar`; default → `FileText` (all 11px / 1.75 stroke, muted unless noted).
Compaction row copy: `py-0.5 text-[12px] text-[var(--text-muted)]` → **"Context history compacted"**.

---

## 7. InlineApprovalCard.tsx (approval pending)

- **Loading**: `approval-surface my-2 flex items-center gap-2.5 p-5 text-[12.5px] text-[var(--text-muted)]` + `Loader2 size={14} className="animate-spin"` + **"Loading prompt..."**
- **Main**: `approval-surface my-2.5 overflow-hidden p-5`
- Header `flex flex-wrap items-center justify-between gap-2.5`:
  - Title `truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text)]` → **"Approval Required"**
  - Tool chip `shrink-0 rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]` → tool name (fallback **`action_execution`**)
- Args block `mt-3.5 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5`:
  - Label `text-[11px] font-medium text-[var(--text-muted)]` = tool name
  - `pre` `scroll-soft mt-1.5 max-h-44 overflow-auto text-[12px] leading-relaxed text-[var(--text-secondary)]` = `JSON.stringify(args, null, 2)`
  - No args → `mt-1.5 text-[12px] text-[var(--text-muted)]` → **"No arguments passed"**
- Actions `mt-4 flex flex-wrap items-center justify-between gap-2.5`, pending row `flex w-full flex-wrap items-center gap-2`:
  - **Approve** `flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[13px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50` — `Check size={14} strokeWidth={2}` (or `Loader2 size={13} animate-spin` while its own mutation is pending)
  - **Deny** `flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--verb-pill-secondary-bg)] px-5 text-[13px] font-medium text-[var(--verb-pill-secondary-text)] transition-colors hover:bg-[var(--verb-pill-secondary-hover-bg)] active:scale-[0.98] disabled:opacity-50` — spinner only while pending
- Decided state `text-[12px] font-medium text-[var(--text-muted)]`:
  - approved → `inline-flex items-center gap-1.5 text-[var(--text)]` `Check 13/2` + **"Approved"**
  - rejected → `inline-flex items-center gap-1.5 text-[var(--signal-vermilion)]` `X 13/2` + **"Denied"**
- Routing: `gmail_send` → `HarkEmailCard mode="approval"`; `ask_user`/`question`/`questions[]` → `AskUserQuestionCard`.
- **Surface CSS** `.approval-surface { background: var(--approval-bg); border: 1px solid var(--approval-border); border-radius: 24px; box-shadow: var(--shadow), var(--shadow-rim); backdrop-filter: blur(24px); }`
  Dark `rgba(21,23,28,0.92)` / `rgba(255,255,255,0.12)`; light `#FFFFFF` / `rgba(255,255,255,0.88)`.

---

## 8. AskUserQuestionCard.tsx

- Root `hark-card my-2.5 overflow-hidden rounded-[24px] p-5`; returns `null` when no questions.
- Context/status row (only if `context` or decided): `mb-3 flex items-center justify-between gap-2`
  - context `text-[12.5px] text-[var(--text-muted)]`
  - approved chip `inline-flex items-center gap-1 rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]` + `Check size={12} strokeWidth={2.2}` + **"Answered"**
  - rejected chip same but `text-[var(--signal-vermilion)]` + `X size={12} strokeWidth={2.2}` + **"Skipped"**
- Decided view: `space-y-2.5`; per question `space-y-1`, question `text-[13px] font-medium text-[var(--text)]`, answer box `rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset)] px-3.5 py-2 text-[12.5px] text-[var(--text)]` — arrays joined `', '`, fallback **"Answered"**
- Pending view: rendered by `A2UISurface` from a compiled A2UI v0.9 payload (`catalog_id: urn:vigil:a2ui:catalog:panels:v1`, `size:'lg'`, `icon:'sparkles'`):
  - Root `Column gap:relaxed`; per question `Column gap:tight`
  - Title `Text emphasis:primary` with prefix `` `${header}: ` `` or `` `Q${n}: ` `` when multiple questions
  - `ChoiceGroup` (options with `label`/`description`, `multi_select`, value pointer `/selections/{id}`)
  - `TextField` placeholders: with options → **"Type another option or add details..."**; without → **"Type your answer..."** (pointer `/custom/{id}`)
  - `Divider`, then `Row align:between gap:normal` with ghost **"Skip"** and primary **"Confirm"** / **"Confirm answers"** (multi-question) / **"Confirming..."** (while `isPending`)
  - Recommended default option gets description `` `${desc} · Recommended` `` or **"Recommended default"**
  - `disabled={status !== 'pending' || isPending}`
  - Skip submits `decision_note: 'User skipped answering the questions.'`
  - Exact A2UI component styling lives in `components/widgets/A2UISurface.tsx` (outside this inventory — needs a follow-up pass for pixel parity of the choice rows/buttons).

---

## 9. ArtifactCard.tsx

Props: `item`, `compact`, `variant: 'deliverable' | 'attachment'`. Opens viewer via `?artifact=<key>` query param.

### 9.1 Attachment variant (user messages)
- Image: button `group relative block max-w-[260px] cursor-pointer overflow-hidden rounded-[20px] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]`; `<img className="max-h-[220px] w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]" />`; placeholder `hark-card flex h-28 w-44 items-center justify-center rounded-[20px] text-[12px] text-[var(--text-muted)]` → **"Loading image..."** or filename; aria **`Open {name}`**
- Non-image: `inline-flex h-[52px] max-w-[280px] cursor-pointer items-center gap-3 rounded-[22px] bg-[var(--btn-primary-bg)] px-4 text-left text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]` + FormatIcon `text-current opacity-85` + `min-w-0 flex-1 truncate text-[13.5px] font-medium` filename

### 9.2 Deliverable, non-compact, non-html
- Image: `group my-2 block max-w-[280px] … rounded-[20px] shadow-sm …` with `max-h-[260px]` image
- Other: wrapper `my-2` + button `inline-flex h-[52px] max-w-full cursor-pointer items-center gap-3 rounded-[22px] bg-[var(--btn-primary-bg)] px-4 text-left text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]`

### 9.3 Inline card (html format, or `compact`)
`my-2.5 w-full min-w-0 max-w-full overflow-hidden rounded-squircle-md border border-[var(--border)] bg-[var(--hark-card-bg)]` (squircle 20px)
- Header `flex items-center gap-1 pl-3.5 pr-2 py-2`; open button `flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1 text-left` + FormatIcon (16/1.7, default color `text-[var(--text-muted)]`) + `truncate text-[13px] font-medium text-[var(--text)]`
- `ViewerIconButton` = `inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95` — Pin (`Pin size={15} strokeWidth={1.7}`, `fill-current text-[var(--text)]` when pinned, aria **`Pin {name} to home`** / **`Unpin {name}`**) and Download (`Download 15/1.7`, aria **`Download {name}`**)
- Body `px-3.5 pb-3.5` per format:
  - **image**: `flex flex-col items-center justify-center overflow-hidden rounded-[8px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2%,transparent)] p-2`; zoom btn `group/img relative block max-h-[340px] cursor-zoom-in overflow-hidden rounded-[6px]`; img `max-h-[320px] w-auto max-w-full object-contain transition-transform duration-200 group-hover/img:scale-[1.01]`; empty `flex h-32 w-full items-center justify-center text-[12px] text-[var(--text-muted)]` → **"Loading image preview..."** / **"Image ready for download"**
  - **pdf**: `overflow-hidden rounded-[8px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2%,transparent)]`; iframe `h-[340px] w-full border-0`; fallback pre `max-h-48 overflow-y-auto whitespace-pre-wrap font-mono text-[12px] leading-[1.6] text-[var(--text-muted)]`; empty h-28 → **"Loading PDF preview..."** / **"PDF document ready"**
  - **xlsx/csv**: tab row `flex flex-wrap gap-1 border-b border-[var(--border)] pb-2`; tab `cursor-pointer rounded-[6px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors`, active `bg-[var(--text)] text-[var(--bg)]`, idle `text-[var(--text-muted)] hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]`; table box `scroll-soft max-h-[280px] overflow-auto rounded-[8px] border border-[var(--border)]`; table `w-full border-collapse text-left font-mono text-[12px]`; thead `sticky top-0 bg-[color-mix(in_srgb,var(--surface-solid)_95%,transparent)] text-[var(--text)] shadow-xs`; th `border-b border-r border-[var(--border)] last:border-r-0 px-3 py-1.5 font-semibold whitespace-nowrap` (fallback **`Col {n+1}`**); tbody `divide-y divide-[var(--border)]`, rows `hover:bg-[color-mix(in_srgb,var(--text)_4%,transparent)]`, max 20 body rows; td `border-r border-[var(--border)] last:border-r-0 px-3 py-1.5 whitespace-nowrap text-[var(--text-muted)]`; empty → **"Spreadsheet ready for download."** (`text-[12px] text-[var(--text-muted)]`)
  - **html**: `overflow-hidden rounded-[10px] bg-[var(--surface-solid)]` > sandboxed iframe `h-[280px] w-full border-0 bg-[var(--surface-solid)]`
  - **markdown/docx/text**: btn `relative block max-h-72 w-full cursor-pointer overflow-hidden text-left`; markdown `className="text-[13px]"` fallback **`*Document ready.*`**; else pre `whitespace-pre-wrap font-mono text-[12px] leading-[1.6] text-[var(--text-muted)]` fallback **"Document ready."**; fade `pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--hark-card-bg)] to-transparent`

### 9.4 DocumentModal viewer (shared modal; `maxWidthClass` given per use)
- Action button `inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[13.5px] font-semibold text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.02] active:scale-95` + `Download size={15} strokeWidth={1.85}` + **"Download"**
- Image body: `rounded-[22px] object-contain`; fallback `text-[13px] text-white/70` → **"Loading image..."** / **"Image preview unavailable."**
- HTML toolbar `flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-4`; segment group `flex items-center gap-0.5 rounded-[9px] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] p-0.5`
  - `ViewerSegment` `inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors`; active `bg-[var(--hark-card-fg)] text-[var(--hark-card-bg)]`; idle `text-[var(--text-muted)] hover:text-[var(--text)]`
  - Segments: **Preview** (`Eye 12/1.8`), **Code** (`Code 12/1.8`), **375** (`Smartphone`), **768** (`Tablet`), **Full** (`Monitor`)
- HTML code view pre `scroll-soft h-full overflow-auto whitespace-pre px-5 py-4 font-mono text-[12.5px] leading-[1.72] text-[var(--text)]` → fallback **"No HTML content available."**
- PDF iframe `src="…#toolbar=0&navpanes=0"` `h-full w-full border-0 bg-[var(--surface-solid)]` → fallback **"Loading document..."** / **"PDF preview unavailable."**
- Sheets in modal: tabs `shrink-0 cursor-pointer rounded-[7px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors` (active `bg-[var(--hark-card-fg)] text-[var(--hark-card-bg)]`, idle hover color-mix 7%); table th `border-b border-[var(--border)] px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.04em] whitespace-nowrap text-[var(--text-muted)]`, up to 400 rows, tr `border-b border-[var(--border)] last:border-0 hover:bg-[color-mix(in_srgb,var(--text)_4%,transparent)]`, td `px-4 py-2 font-mono tabular-nums whitespace-nowrap text-[var(--text)]`; empty `px-4 py-6 text-[13px] text-[var(--text-muted)]` → **"Loading table..."** / **"No rows to display."**
- Text/markdown/docx article `mx-auto w-full max-w-[72ch] px-6 py-9 sm:px-10`; docx paragraphs `space-y-4 text-[14.5px] leading-[1.75] text-[var(--text)]`, fallback **"Loading document..."** / **"Document preview unavailable."**; plain text pre `whitespace-pre-wrap font-mono text-[13px] leading-[1.75] text-[var(--text)]` → **"No text preview available."**
- `FormatIcon` mapping: xlsx/csv → `FileSpreadsheet 16/1.7`; image → `ImageIcon 16/1.7`; html → `FileCode2 16/1.7`; pdf/docx/default → `FileText 16/1.7`.

### 9.5 Format detection
`md|markdown` → markdown; `pdf` → pdf; `docx` → docx; `xlsx|xlsm` → xlsx; `csv` → csv; `png jpg jpeg gif webp bmp svg ico` + `screenshot` → image; `html|htm|micro_app` → html; else text. Browser screenshot paths (`browser_*` tools) are excluded from the deliverable list.

---

## 10. LiveBrowserCard.tsx

- Card `hark-card my-2.5 w-full max-w-[620px] overflow-hidden rounded-[24px]` — **620px cap**
- Header `flex h-12 items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--surface-solid)] px-3.5`
  - URL bar `flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[var(--panel-inset-strong)] px-3.5` + `Lock size={11}` (`text-[var(--text-muted)]`) + `truncate text-[12px] font-medium text-[var(--text)]` (scheme stripped; fallback host or **`about:blank`**)
  - Element count chip `hidden … sm:inline-flex items-center gap-1 rounded-full bg-[var(--panel-inset)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]` + `MousePointerClick size={10}` + count (**desktop-only**)
  - Control toggle `inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors` — active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]` + `Hand size={10}` + **"Interactive"**; idle `bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]` + `Eye size={10}` + **"Control"**
  - Expand `inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.02] active:scale-95` + `Maximize2 size={11} strokeWidth={2}` + label **`hidden sm:inline` → "Full screen"** (icon-only on mobile); aria **"Full screen browser preview"**
- `StatusPill`:
  - error `flex h-7 items-center gap-1.5 rounded-full bg-[var(--signal-vermilion)] px-3 text-[11px] font-semibold text-[var(--on-vermilion)]` + `AlertCircle size={12} strokeWidth={2}`
  - ok/running `flex h-7 items-center gap-1.5 rounded-full bg-[var(--hark-card-fg)] px-3 text-[11px] font-semibold text-[var(--hark-card-bg)]` + dot `h-1.5 w-1.5 rounded-full bg-current` (`animate-pulse` when running)
  - Labels: **"Live"**, **"Control"**, **"CUA"** (cdp driver), **"Snapshot"**, **"Running"**, **"Error"**, **"CUA Live"**
- Viewport `relative h-[260px] bg-[var(--surface-solid)] sm:h-[310px]` (**260px mobile / 310px ≥640px**)
  - Live iframe `h-full w-full border-0 bg-white`; screenshot `h-full w-full object-cover object-top`
  - Empty `flex h-full flex-col items-center justify-center gap-2 px-8 text-center`:
    - error: `AlertCircle size={18} strokeWidth={1.7} text-[var(--signal-vermilion)]` + `text-[12px] leading-relaxed text-[var(--text-muted)]` = `preview.error` or **"The browser could not open this page."**
    - idle: `Globe size={18} strokeWidth={1.7} text-[var(--text-muted)]` + `text-[12px] text-[var(--text-muted)]` = `` `Opening ${host}...` `` or **"Opening the browser..."**
  - Floating pill for running/error `absolute bottom-3 right-3`
- History (only when >1 step): `flex items-center gap-1.5 overflow-x-auto border-t border-[var(--border)] px-3.5 py-2`; chip `shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors`, selected `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]`, idle `bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]`, label `` `${index+1}. ${step.label}` ``
- Expanded modal `maxWidthClass="max-w-6xl"`; action button `inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold shadow-sm transition-transform active:scale-95` — active `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]`, idle `chrome-pill text-[var(--text)]`; labels **"Interactive"** / **"Take Control"** (`Hand`/`Eye` 14)
  - modal fallbacks: screenshot `h-auto max-w-full rounded-[14px] object-contain`; empty `Globe size={20}` + `text-[13px] text-[var(--text-muted)]` = `preview.error` or **"This browser session has closed."**
- Action label copy: **"Open {host}"**, **"Navigate"**, **"Click {selector}"**, **"Click (x, y)"**, **"Type \"{first18 chars}…"`**, **"Scroll {direction}"**, **"Key {key}"**, **"Snapshot"**, **"CUA: {goal first24}"**, **"CUA Task"**. Error default **"The browser step failed."**

---

## 11. SubagentTray.tsx (composer-area badge)

Renders `null` when nothing visible. Wrapper `mb-2 flex flex-col items-center` `aria-label="Background subagents"`.

### 11.1 Collapsed pill
`inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text)] shadow-[var(--shadow)] backdrop-blur-md`
- Toggle button `flex min-w-0 cursor-pointer items-center gap-2 text-left`: `Bot size={13}` muted, dot `h-2 w-2 shrink-0 rounded-full` (+ `animate-pulse` when active; color amber/vermilion/emerald/muted), `truncate font-medium` label, `ChevronUp size={13}` muted
- Dismiss (only when no active + finished exist) `ml-0.5 rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]` + `X size={12}`, aria **"Dismiss finished subagents"**

### 11.2 Expanded panel
`w-full overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface-solid)] shadow-[var(--shadow)] backdrop-blur-xl`
- Header `flex items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2`; left toggle `flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-[12px] font-medium text-[var(--text)]`
- **"Clear finished"** `rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]`; collapse `rounded-full p-1 …` + `ChevronDown size={14}`, aria **"Collapse subagents"**
- List `max-h-[260px] divide-y divide-[var(--border)] overflow-y-auto`; row `px-3.5 py-2.5 text-[12px]`
  - dot `h-2 w-2 shrink-0 rounded-full` (+`animate-pulse` when queued/running); role `truncate font-semibold text-[var(--text)]`
  - status chip `shrink-0 rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]` → **"Queued" / "Running" / "Completed" / "Failed" / "Stopped"**
  - effort chip `shrink-0 rounded-full bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] capitalize text-[var(--text-muted)]`
  - steps `shrink-0 text-[11px] tabular text-[var(--text-muted)]` → `` `${n} step(s)` ``
  - Active actions: **Steer**/**Close** `rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] transition-opacity hover:opacity-85`; **Stop** `inline-flex items-center gap-1 rounded-full bg-[var(--tag-urgent-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--signal-vermilion)] transition-opacity hover:opacity-85 disabled:opacity-40` + `Square size={10} fill="currentColor"`
  - Finished actions: **View** `inline-flex items-center gap-1 rounded-full bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90` + `Eye size={11}`; dismiss `rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]` + `X size={12}` aria **`Dismiss {role} subagent badge`**
  - Summary preview `mt-1.5 line-clamp-3 whitespace-pre-line pl-4 text-[11.5px] leading-snug text-[var(--text-muted)]`, fallback **"Finished in background."**
  - Doc chips `mt-1.5 flex flex-wrap gap-1.5 pl-4`; chip `inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text)] hover:bg-[var(--panel-inset-strong)]` + `FileText size={10}` muted + `max-w-[160px] truncate` name + `Download size={10}` muted (non-artifact chips lose the hover + Download and use `text-[var(--text-muted)]`)
  - Steer form `mt-2 flex flex-wrap items-center gap-1.5 pt-1`:
    - input `h-8 min-w-[180px] flex-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-3 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]` placeholder **"Steer subagent mid-run..."** (Enter submits)
    - select `h-8 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-2.5 text-[11px] text-[var(--text)] outline-none` aria **"Steering priority"** → options **"Next turn"** (`next_step`), **"Urgent"** (`urgent`)
    - Send `inline-flex h-8 items-center gap-1 rounded-full bg-[var(--btn-primary-bg)] px-3 text-[11px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40` + `Send size={11}` + **"Send"**
- Badge labels: single `` `${role} · ${Status}` ``; multi `` `${n} subagents · ${parts.join(', ')}` `` with parts **`{n} running`**, **`{n} completed`**, **`{n} failed`**, **`{n} stopped`**
- Dot colours: completed → `var(--signal-emerald)`, failed → `var(--signal-vermilion)`, cancelled → `var(--text-muted)`, else `var(--signal-amber)`; summary dot: active amber → failed vermilion → completed emerald → muted

### 11.3 Subagent modal (`maxWidthClass="max-w-3xl"`, title `` `Subagent · {role}` ``)
- Body `space-y-4 overflow-y-auto rounded-[26px] border border-[var(--border)] bg-[var(--panel-bg)] p-5 text-[13px] text-[var(--text)] shadow-2xl`
- Provenance `rounded-2xl border border-[var(--border)] bg-[var(--panel-inset)] p-4 text-[12px]`; title `font-semibold text-[var(--text)]` **"Provenance"**; dl `mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3`; dt `text-[11px] text-[var(--text-muted)]`: **"Subagent Run"** (dd `font-mono text-[11.5px]`, 12 chars), **"Status"**, **"Reasoning"** (`capitalize`, fallback **"default"**), **"Steps / Cost"** (dd `tabular`, `` `${steps} steps · $${cost.toFixed(4)}` ``), **"Context Injection"** → **"Compressed summary injected"** / **"Queued for next follow-up"**, **"Completed"**
- Documents `rounded-2xl border border-[var(--border)] bg-[var(--panel-inset)] p-4`, title `text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]` → **"Referenced & Generated Documents"**; chips `inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1 text-[12px]` + `FileText 13` muted + `font-medium` name + relation `text-[10.5px] uppercase text-[var(--text-muted)]`; download `rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[11px] font-medium hover:opacity-85` + `Download 11` + **"Download"**
- Compressed summary `rounded-2xl border border-[var(--border)] bg-[var(--panel-inset-strong)] p-4`, title **"Compressed Provenance Summary (Used for Follow-up Context)"**, body `mt-2 max-h-[28vh] overflow-y-auto text-[12.5px]` (MarkdownContent)
- Archived output `rounded-2xl border border-[var(--border)] bg-[var(--panel-bg)] p-4`, title **"Archived Full Output (Excluded from Compaction)"**; error `mt-2 whitespace-pre-wrap text-[12.5px] text-[var(--signal-vermilion)]`; body `mt-2 max-h-[45vh] overflow-y-auto text-[13px]`, fallback **"(No output produced.)"**

---

## 12. InputPill.tsx (composer)

### 12.1 Root + drop zone
Root `relative w-full max-w-2xl mx-auto z-40` (+ optional `className`), hosts `onDragOver/Leave/Drop`.
Notice line above composer (priority: dragActive → steerNotice → notice):
- drag: `mb-2 px-3 text-[12px] font-medium text-[var(--text)]` → **"Drop files here to attach them to your message"**
- else: `mb-2 px-3 text-[12px] text-[var(--text-muted)]` = `steerNotice || notice`

### 12.2 Pending files row
`mb-2.5 flex flex-wrap items-end gap-2.5 px-1`, motion `{opacity:0,y:8} ⇄` `spring = {type:'spring', stiffness:400, damping:30}`
- Image chip `hark-card group relative h-[96px] w-[96px] overflow-hidden rounded-[20px]`; img `h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]`; remove `absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-black/80 active:scale-95` + `X size={12} strokeWidth={2}`; aria **`Preview {file}`** / **`Remove {file}`**
- File chip `hark-card relative inline-flex max-w-[260px] items-center rounded-[20px] text-[13.5px] text-[var(--text)]`; open btn `flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3.5 pl-4 pr-10 text-left` + FileChipIcon + `truncate font-medium text-[var(--text)]`; remove `absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text)_14%,transparent)] text-[var(--text)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_24%,transparent)] active:scale-95` + `X 12/2`
- `FileChipIcon` (all `shrink-0 text-[var(--text-muted)]`): images (`png jpg jpeg gif webp bmp svg` or `image/*`) → `ImageIcon 17/1.65`; `xlsx xlsm csv tsv` → `FileSpreadsheet 17/1.65`; `html htm json yaml yml py ts tsx js sh sql` → `FileCode2 17/1.65`; `pdf docx pptx md txt` → `FileText 17/1.65`; else `Paperclip 16/1.6`

### 12.3 Composer surface (HandoffBeam + `.composer-black`)
```jsx
<HandoffBeam phase={phase} analyser={recording ? analyser : null} palette="mono" radius={28}
  className={`composer-black ${dragActive ? 'ring-2 ring-[var(--text)]/40' : ''}`}
  phaseLabels={{ idle:'Ready', listening:'Listening', thinking:'Vigil is thinking', speaking:'Vigil is replying' }}>
```
- `.composer-black { background: var(--composer-bg); border: 1px solid var(--composer-border); box-shadow: var(--composer-shadow); }` → dark `#15171C` / `rgba(255,255,255,0.12)` / `0 18px 44px rgba(9,12,20,0.45)`; light `rgba(255,255,255,0.92)` / `rgba(255,255,255,0.84)` / `0 18px 44px rgba(20,21,23,0.10)`
- Host `relative w-full overflow-hidden` + `borderRadius: 28` (prop `radius={28}`) → **28px radius**; drag state adds `ring-2 ring-[var(--text)]/40`
- Beam: `<canvas>` absolutely pinned `inset-x-0 bottom-0`, `height = min(22, hostHeight)` (reach 22px), palette `"mono"` = current text colour (black/white in both themes); phase morph spring `{stiffness:64, damping:16, mass:1}`; attack 70ms / release 260ms; thinking shimmer pass 1.5s; idle breath 0.2Hz; span fractions `[idle .16, listening .6, thinking .3, speaking .5]`; live region announces the phase label.
- Beam phase mapping: `recording → 'listening'`; `streaming && hasReplyTokens → 'speaking'`; `streaming → 'thinking'`; else `'idle'`.

### 12.4 Row inside composer
`flex items-end gap-1.5 py-2 pl-4 pr-2` (8/16/8/16 padding, 6px gap)
- Textarea region `flex min-h-10 flex-1 items-center` (min 40px); `sr-only` label **"Message Vigil"** (id `vigil-composer`)
- Recording indicator replaces textarea: `flex items-center gap-3 px-1 text-[13px] text-[var(--text-muted)]` + ping `relative flex h-2 w-2` (`absolute … animate-ping rounded-full bg-[var(--text)] opacity-60` + `relative inline-flex h-2 w-2 rounded-full bg-[var(--text)]`) + **"Listening..."**
- Textarea `max-h-[160px] w-full resize-none bg-transparent py-1.5 text-[14.5px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[color-mix(in_srgb,var(--text)_48%,transparent)] disabled:opacity-60`, `rows={1}`, auto-grows to `min(scrollHeight, 160)`px; Enter (without Shift) submits.
- Placeholders (exact): files attached → **"Add a message about your attached file(s)..."**; streaming with steer → **"Steer Vigil mid-run..."**; default → **"Message Vigil"**
- Buttons (all `flex h-9 w-9 shrink-0 items-center justify-center rounded-full` = 36px circles):
  | Button | Classes | Icon |
  |---|---|---|
  | Attach (aria **"Attach a file"**) | `text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95 disabled:opacity-40` | `Plus size={18} strokeWidth={1.6}` |
  | Mic (aria **"Record voice"**/**"Stop recording"**, `aria-pressed`) | same as attach; when recording inline-style `color: var(--text); background: color-mix(in srgb, var(--text) 14%, transparent)` | `Mic size={17} strokeWidth={1.6}` |
  | Steer send (only when `canSteerNow`, aria **"Send steering instruction"**) | `transition-transform duration-200 ease-spring active:scale-95`, style `background: var(--btn-primary-bg); color: var(--btn-primary-ink)` | `ArrowUp size={17} strokeWidth={1.85}` |
  | Send / Stop (aria **"Send"** / **"Stop generating"**) | `transition-transform duration-200 ease-spring active:scale-95 disabled:opacity-45`; streaming → primary bg + stop; canSend → primary bg + send; else `background: color-mix(in srgb, var(--text) 8%, transparent); color: var(--text-muted)` | streaming: `Square size={14} strokeWidth={2}`; else `ArrowUp size={17} strokeWidth={1.85}` |
- Send gates: `canSteerNow = isStreaming && onSteer && draft.trim() && !disabled`; `canSend = (draft.trim() || files) && !isStreaming && !disabled`
- Notice copies (exact): **"Transcribing audio..."**, **"Simulated transcript — add GROQ_API_KEY in Settings → Connectors for real speech."**, **"No speech recognized."**, **"Voice transcription failed. You can type your message instead."**, **"This browser exposes no microphone to the page."**, **"Microphone permission was declined, so nothing is being captured."**, **"Steering queued"** (auto-clears after **2500ms**)
- Preview modal: `DocumentModal maxWidthClass="max-w-4xl"`, title = filename; image `rounded-[22px] object-contain`; else iframe wrapper `hark-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] bg-[var(--surface-solid)]`

---

## 13. Interactive states (code-visible)

| State | Where / exact treatment |
|---|---|
| **Hover (generic button/link)** | `:where(button, a):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 3px; }`; hover styles are per-element (see below) |
| Hover — meta row reveal | message group hover → `opacity-0 → group-hover:opacity-100`, `transition-opacity duration-200`, plus `focus-within:opacity-100` |
| Hover — quiet buttons | `hover:bg-[var(--panel-inset)] hover:text-[var(--text)]` (Copy); `hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]` (tray/collapse) |
| Hover — icon buttons | `hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95` (attach/mic/download/pin/copy-command) |
| Hover — pills/borders | `hover:border-[var(--border-strong)]` (capsule, suggestions, load-earlier, tool cards) |
| Hover — primary scale | `hover:scale-[1.01]` (approve, file chips), `hover:scale-[1.02]` (full screen, download, control), `hover:scale-105` (jump button), `hover:scale-[1.03]` (proactivity verb) |
| Hover — error accents | report miss `hover:text-[var(--signal-vermilion)]`; stop pill `hover:border-[var(--signal-error-border)] hover:text-[var(--signal-error-text)]` |
| Hover — links | `hover:decoration-[var(--text)]` |
| **Active / press** | `active:scale-95` (most buttons), `active:scale-[0.98]` (approve/deny/file chips/image cards), `active:scale-[0.97]` (verb-pill class) |
| **Focus** | global focus-visible ring (`--focus-ring`, 2px, offset 3px); command copy `focus:opacity-100`; meta row `focus-within:opacity-100` |
| **Disabled** | textarea `disabled:opacity-60`; attach/mic `disabled:opacity-40`; send `disabled:opacity-45`; approve/deny `disabled:opacity-50`; load-earlier `disabled:opacity-50`; Stop/Send (tray) `disabled:opacity-40`; errata submit `disabled:opacity-45`; generic `.btn:disabled {opacity:0.6; pointer-events:none}` |
| **Streaming** | `aria-busy` on list; 2px pulsing caret; composer shows Square stop + primary bg; phase label in beam; capsule summary templates + `· {n}s` elapsed; `Steer Vigil mid-run...` placeholder + steering send button; `Steering queued` notice (2.5s) |
| **Sending (user msg)** | meta shows `Clock` + **"Sending"** instead of time |
| **Failed** | user msg: vermilion `AlertCircle` + failure reason under bubble; stream error banner with Retry/Dismiss; tool cards error pill / stderr block |
| **Approval pending** | capsule `defaultOpen={hasApproval}`; `InlineApprovalCard` pending → Approve/Deny row; decided → **"Approved"** / **"Denied"**; ask_user → `AskUserQuestionCard` with **Confirm/Skip**, decided → **"Answered"** / **"Skipped"** |
| **Loading** | approvals `Loading prompt...` + spin; artifacts `Loading image...` / `Loading PDF preview...` / `Loading table...` / `Loading document...`; load-earlier `Loading earlier turns...` |
| **Copied** | copy affordances flip to Check + **"Copied"** for 2000ms (message, markdown) / 1800ms (command, doc) |
| **Reported** | **"Report miss"** → **"Reported"** in `--signal-amber` |
| **Reduced motion** | framer `useReducedMotion` → message fades only, `duration: 0.2`; beam frozen pose at `STATIC_CLOCK 0.8` @10fps; `@media (prefers-reduced-motion: reduce)` in tokens.css forces `animation-duration:0.01ms !important`, `transition-duration:0.01ms !important`, `scroll-behavior:auto` |

---

## 14. Animations, durations, easings

| Name | Value | Where |
|---|---|---|
| `enterSpring` | `type:'spring', stiffness:420, damping:26, mass:0.9` | MessageStream trailing row; MessageItem row; user bubble scale (delay +0.03s) |
| Stagger delay | `staggerIndex * 0.05`s, first 8 msgs on cold start | MessageItem |
| Reduced entrance | `{duration: 0.2}` opacity only | MessageItem / user bubble |
| Chips spring | `type:'spring', stiffness:400, damping:30` | InputPill file chips in/out (`y: 8`) |
| Capsule chevron spring | `type:'spring', stiffness:420, damping:30` | ThinkingCapsule rotate 0→180 |
| Timeline item spring | `type:'spring', stiffness:460, damping:32, mass:0.8` (`y:8`, `scale:0.985`) | ThinkingCapsule items |
| Drawer reveal | `duration: 0.24, ease: [0.22, 1, 0.36, 1]` (height 0 ⇄ auto + opacity) | capsule timeline, command card, generic tool card |
| Drawer reveal (fast) | `duration: 0.18` (default ease) | FileOperationCard drawer |
| Step mark swap | `duration: 0.14, ease: [0.22, 1, 0.36, 1]`, `scale 0.78 ⇄ 1` | StepStateMark |
| Chevron rotate (tool cards / read-more) | Tailwind `transition-transform duration-200` + `rotate-180` | all expandable cards |
| Meta reveal | `transition-opacity duration-200` | MessageMeta |
| Copied timer | 2000ms (message, markdown), 1800ms (command, doc) | copy buttons |
| Steering notice | 2500ms | InputPill |
| `thinking-dot` keyframes | `1.2s ease-in-out infinite`; delays `0 / 0.16s / 0.32s`; opacity 0.35→1 & `translateY(-2px)` at 30% | `.thinking-dots` (capsule + timeline thought node) |
| Tailwind utilities used | `animate-pulse` (caret, status dots, subagent dot), `animate-ping` (mic), `animate-spin` (RotateCw/Loader2) | — |
| `--ease-spring` | `linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 23.4%, 0.849 28%, 0.937 32.6%, 0.995 37.6%, 1.019 42.2%, 1.026 47.1%, 1.021 54%, 1.001 68.8%, 0.996 82.5%, 1)` | `.btn`, `.verb-pill`, body `background 0.5s`; also Tailwind `ease-spring` on composer send buttons |
| Body theme transition | `background 0.5s var(--ease-spring), color 0.4s` | tokens.css |
| Card transition | `background 0.4s var(--ease-spring)` (`.card`) / `transition: background 0.3s` (`.btn`) | tokens.css |
| Beam internals | morph spring `stiffness:64 damping:16 mass:1`; attack `70ms`, release `260ms`; shimmer pass `1.5s`; idle breath `0.2Hz`; listen floor `0.07`; `SHIMMER_W 0.22`; attract cycle `9.5s` | HandoffBeam (canvas) |
| Stream text pacing | rAF, dt clamp 8–64ms, catch-up ~130ms | MessageStream |

---

## 15. Responsive classes (what mobile must decide)

| Element | Mobile (base) | ≥640px (`sm:`) | ≥768px (`md:`) |
|---|---|---|---|
| Chat column | `max-w-[760px] px-4 pt-28 pb-44` | `sm:px-6 sm:pt-32` | — |
| User message column | `max-w-[88%]` | `sm:max-w-[76%]` | — |
| Assistant message column | `max-w-[88%]` | `sm:max-w-[78%]` | — |
| Streaming message column | `max-w-[88%]` | `sm:max-w-[78%]` | — |
| Left rail (panels) | hidden (`hidden md:block`) | — | shown; shifts column `md:pl-[324px] md:pr-6`, composer `md:left-[324px] md:right-6`, jump `md:left-[calc(50%+150px)]` |
| Jump button | `bottom-28` | `sm:bottom-32` | — |
| LiveBrowser viewport | `h-[260px]` | `sm:h-[310px]` | — |
| LiveBrowser element-count chip | `hidden` | `sm:inline-flex` | — |
| LiveBrowser "Full screen" label | icon only | `sm:inline` | — |
| Command copy button | `opacity-0 … group-hover:opacity-100` (hidden on touch) | `sm:opacity-60` (always faintly visible) | — |
| Top chrome | `px-4 py-4 gap-2` | `sm:px-6 sm:py-5 sm:gap-3`; brand text `sm:inline-flex`; ⌘K `sm:inline`; nav tab `sm:px-5 sm:text-[13px]` | home/cycle button `hidden md:flex` |
| Subagent modal provenance | `grid-cols-2` | `sm:grid-cols-3` | — |
| Artifact modal article | `px-6 py-9` | `sm:px-10` | — |
| Empty-state h1 | `clamp(1.9rem, 4vw, 2.65rem)` fluid | — | — |

**No `lg:`/`xl:` classes exist in these components.** Mobile-only decisions: keep everything except the left rail (desktop), the ⌘K kbd hint, the element-count chip, and the always-visible command copy button; bubbles widen from 76/78% to 88%.

---

## 16. Icons & assets

All icons are `lucide-react` (stroke SVGs), with sizes/strokes noted in each section. Full list used by the chat screen:
`AlertCircle, ArrowDown, ArrowUp, Archive, Bot, Check, ChevronDown, ChevronUp, Clock, Code, Copy, Download, Eye, FileCode2, FileDown, FileSpreadsheet, FileText, FolderKanban, Globe, Hand, HelpCircle, Image (as ImageIcon), ListChecks, Lock, Loader2, Mail, Calendar, Maximize2, Mic, MousePointerClick, Paperclip, Pause, Pin, Play, Puzzle, RotateCw, Send, ShieldAlert, Smartphone, Square, Tablet, Terminal, ThumbsDown, Monitor, X, XCircle`.

Non-icon assets:
- Inline SVG `VigilSpark` (16×16 4-point star, path in §3.6).
- `thinking-dots` — 3 CSS circles (4px, gap 3px), not an image.
- Fonts: `--font-sans` `Inter` (system fallbacks), `--font-serif` `Newsreader` (used only by the empty-state h1), `--font-mono` `ui-monospace/SFMono-Regular/Menlo/Consolas/'Liberation Mono'/monospace`; an `@font-face 'Plus Jakarta Sans Variable'` (`/fonts/jakarta-var.woff2`, weight 200–800) is declared in tokens.css but not referenced by any chat element.
- `katex/dist/katex.min.css` for math.
- Runtime imagery: artifact blobs/screenshots (`URL.createObjectURL`), iframes (PDF `#toolbar=0&navpanes=0`, sandboxed HTML micro-apps, live browser view), composer beam canvas (procedural, no asset).
- Canvas/composer beam: `palette="mono"` (no colour asset).

---

## 17. CSS variables used by the chat screen

Values: **D** = `:root, [data-theme='dark']`, **L** = `[data-theme='light']`. "Via" column: `jsx` = referenced directly in a chat component's class/style; `<class>` = referenced by a utility class the screen uses.

| Variable | Dark (D) | Light (L) | Via |
|---|---|---|---|
| `--text` | `#F5F7FA` | `#141517` | jsx (+ many color-mix) |
| `--text-secondary` | `#C6CDD8` | `#3B424E` | jsx |
| `--text-muted` | `#9CA6BA` | `#515B6B` | jsx |
| `--bg` | `#15171C` | `#E8EEF5` | jsx (sheet tab active text) |
| `--surface-solid` | `#15171C` | `#FFFFFF` | jsx (+ color-mix 85%/95%) |
| `--border` | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.84)` | jsx + `.card/.bubble/.approval-surface` |
| `--border-strong` | `rgba(255,255,255,0.20)` | `rgba(20,21,23,0.18)` | jsx (+ timeline rail) |
| `--card` | `rgba(21,23,28,0.92)` | `rgba(255,255,255,0.74)` | jsx (suggestion chips, load-earlier) |
| `--panel-bg` | `rgba(24,30,44,0.56)` | `rgba(255,255,255,0.50)` | jsx (tool cards, workspace pill) |
| `--panel-border` | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.68)` | jsx (tool card border) |
| `--panel-inset` | `rgba(255,255,255,0.055)` | `rgba(255,255,255,0.56)` | jsx |
| `--panel-inset-strong` | `rgba(255,255,255,0.09)` | `rgba(255,255,255,0.78)` | jsx |
| `--bubble-user` | `rgba(255,255,255,0.13)` | `rgba(255,255,255,0.36)` | `.bubble-user` |
| `--bubble-user-border` | `rgba(255,255,255,0.14)` | `rgba(20,21,23,0.07)` | `.bubble-user` |
| `--bubble-assistant` | `#15171C` | `#FFFFFF` | `.bubble-assistant` |
| `--bubble-assistant-border` | `rgba(255,255,255,0.10)` | `rgba(20,21,23,0.06)` | `.bubble-assistant` |
| `--composer-bg` | `#15171C` | `rgba(255,255,255,0.92)` | `.composer-black` |
| `--composer-border` | `rgba(255,255,255,0.12)` | `rgba(255,255,255,0.84)` | `.composer-black` |
| `--composer-shadow` | `0 18px 44px rgba(9,12,20,0.45)` | `0 18px 44px rgba(20,21,23,0.10)` | `.composer-black` |
| `--hark-card-bg` | `rgba(21,23,28,0.92)` | `rgba(255,255,255,0.74)` | jsx + `.hark-card` + gradient fade |
| `--hark-card-fg` | `#F5F7FA` | `#141517` | jsx (status pill, code block, active segments) |
| `--hark-card-border` | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.84)` | `.hark-card` |
| `--hark-control-bg` | `#FFFFFF` | `#141517` | jsx (markdown checkbox `accent`) |
| `--chrome-pill-bg` | `rgba(24,30,44,0.56)` | `rgba(255,255,255,0.54)` | jsx + `.chrome-pill` |
| `--chrome-pill-border` | `rgba(255,255,255,0.12)` | `rgba(255,255,255,0.68)` | jsx + `.chrome-pill` |
| `--chrome-active-bg` | `#FFFFFF` | `#141517` | jsx (proactivity verb button) |
| `--chrome-active-ink` | `#141517` | `#FFFFFF` | jsx |
| `--btn-primary-bg` | `#FFFFFF` | `#141517` | jsx (send, approve, view, chips) |
| `--btn-primary-ink` | `#141517` | `#FFFFFF` | jsx |
| `--verb-pill-secondary-bg` | `rgba(255,255,255,0.08)` | `rgba(20,21,23,0.05)` | jsx (Deny button) |
| `--verb-pill-secondary-text` | `#F5F7FA` | `#141517` | jsx |
| `--verb-pill-secondary-hover-bg` | `rgba(255,255,255,0.14)` | `rgba(20,21,23,0.09)` | jsx |
| `--approval-bg` | `rgba(21,23,28,0.92)` | `#FFFFFF` | `.approval-surface` |
| `--approval-border` | `rgba(255,255,255,0.12)` | `rgba(255,255,255,0.88)` | `.approval-surface` |
| `--shadow` | `0 20px 50px rgba(9,12,20,0.55), 0 4px 14px rgba(9,12,20,0.40)` | `0 20px 50px rgba(20,21,23,0.06), 0 4px 14px rgba(20,21,23,0.03)` | jsx + `.approval-surface/.chrome-pill` |
| `--shadow-rim` | `inset 0 1px 0 0 rgba(255,255,255,0.09)` | `inset 0 1px 0 0 rgba(255,255,255,0.9)` | `.bubble-*/.approval-surface/.chrome-pill` |
| `--signal-vermilion` | `#E5532D` | `#E5532D` | jsx (errors, failed, denied) |
| `--signal-emerald` | `#16A34A` | `#16A34A` | jsx (subagent completed) |
| `--signal-amber` | `#D97706` | `#D97706` | jsx (report reported, active subagents) |
| `--signal-error-bg` | `rgba(229,83,45,0.12)` | `rgba(229,83,45,0.10)` | jsx (stderr/diff blocks) |
| `--signal-error-border` | `rgba(229,83,45,0.30)` | `rgba(229,83,45,0.28)` | jsx |
| `--signal-error-text` | `#FF8B73` | `#B42318` | jsx |
| `--signal-success-bg` | `rgba(22,163,74,0.12)` | `rgba(22,163,74,0.10)` | jsx (diff `+` block) |
| `--signal-success-border` | `rgba(22,163,74,0.30)` | `rgba(22,163,74,0.28)` | jsx |
| `--signal-success-text` | `#4ADE80` | `#15803D` | jsx (copied check, diff text) |
| `--on-vermilion` | `#141517` | `#141517` | jsx (error pills on vermilion) |
| `--tag-urgent-bg` | `rgba(229,83,45,0.14)` | `rgba(229,83,45,0.10)` | jsx (error banner, Stop) |
| `--tag-urgent-border` | `rgba(229,83,45,0.28)` | `rgba(229,83,45,0.22)` | jsx (error banner) |
| `--font-sans` | `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | same | `body` font |
| `--font-serif` | `'Newsreader', Georgia, serif` | same | jsx (empty-state h1) |
| `--font-mono` | `ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace` | same | `font-mono` utility |
| `--letter-spacing-heading` | `-0.015em` | `-0.015em` | `h1–h4` (markdown headings) |
| `--r-squircle-sm` | `18px` | `18px` | `.rounded-squircle-sm` (code block inner) |
| `--r-squircle-md` | `20px` | `20px` | `.rounded-squircle-md` (code block, artifact card) |
| `--ease-spring` | spring `linear(...)` curve (§14) | same | body/btn transitions, `ease-spring` utility |
| `--focus-ring` | `#FFFFFF` | `#141517` | global `:focus-visible` |
| `--bg-from` | `#212A40` | `#6991BB` | `.top-fade` (128px scrim) + body canvas |
| `--bg-mid` | `#455477` | `#9BB8D8` | body canvas (visible behind chat) |
| `--bg-to` | `#455477` | `#CFDCEB` | body canvas + `.top-fade` |
| `--cloud-1` | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.94)` | body canvas radial gradient |
| `--cloud-2` | `rgba(255,255,255,0.05)` | `rgba(238,243,249,0.62)` | body canvas radial gradient |
| `--sky-accent` | `#FFFFFF` | `#141517` | `::selection` background (chat text selection) |
| `--chrome-home-bg` | `#FFFFFF` | `rgba(255,255,255,0.66)` | top chrome `.chrome-control` (screen chrome, context) |
| `--chrome-home-ink` | `#141517` | `#141517` | top chrome (context) |
| `--chrome-control-border` | `rgba(255,255,255,0.18)` | `rgba(255,255,255,0.80)` | top chrome avatar border (context) |
| `--chrome-inactive` | `rgba(255,255,255,0.55)` | `#515B6B` | top chrome inactive nav (context) |
| `--avatar-bg` / `--avatar-fg` | `#141517` / `#FFFFFF` | `#141517` / `#FFFFFF` | top chrome avatar (context) |

Defined in tokens.css but **not** used by the chat screen (do not port): `--glass`, `--card-hover`, `--card-strong`, `--card-highlight`, `--accent*`, `--specular-rim*`, `--approval-text`, `--approval-text-muted`, `--surface-approval`, `--border-approval`, `--tag-decision-*`, `--tag-autonomous-*`, `--tag-proactive-*`, `--tag-urgent-text`, `--urgency-*`, `--verb-pill-bg/-text/-hover-bg/-secondary-border`, `--r-inner`, `--r-control`, `--r-card`, `--r-squircle-lg`, `--r-squircle-xl`, `--radius-*`, `--horizon`, `--grain-opacity`, `--sun-accent`.

---

## 18. Surface cheat-sheet (for RN equivalents)

| Surface | Radius | Padding | Border | Blur | Shadow | Tokens |
|---|---|---|---|---|---|---|
| User bubble | 22px, BR 8px | 16/12px | 1px `--bubble-user-border` | none | `--shadow-rim` (inset rim) | `--bubble-user` |
| Assistant bubble | 22px, BL 8px | 16/12px | 1px `--bubble-assistant-border` | 18px sat 130% | `--shadow-rim` | `--bubble-assistant` |
| Streaming bubble | 20px, BL **7px** | 16/12px | same as assistant | 18px | `--shadow-rim` | `.bubble-assistant` |
| Thinking capsule pill | full | 14/6px | 1px `--chrome-pill-border` | `backdrop-blur-md` (12px) | none | `--chrome-pill-bg` |
| Tool card | 12px | 8/12px (header) | 1px `--panel-border` | `backdrop-blur-md` | none | `--panel-bg`, hover `--border-strong` |
| Approval surface | **24px** | 20px | 1px `--approval-border` | 24px | `--shadow`, `--shadow-rim` | `--approval-bg` |
| Ask-user card | 24px | 20px | 1px `--hark-card-border` | 24px | `0 16px 40px rgba(9,12,20,0.16)` | `.hark-card` |
| Artifact / code / file chip card | squircle 20px (md) / 18px (sm) | varies | 1px `--border` | 24px | `0 16px 40px rgba(9,12,20,0.16)` | `.hark-card` |
| Live browser card | 24px | 0 (header 12/14px) | 1px `--hark-card-border` | 24px | `0 16px 40px …` | `.hark-card` |
| Composer | **28px** | 8/16/8/16 | 1px `--composer-border` | none (solid) | `--composer-shadow` `0 18px 44px …` | `.composer-black` |
| Subagent tray (collapsed) | full | 12/6px | 1px `--border` | `backdrop-blur-md` | `--shadow` | `--surface-solid` |
| Subagent tray (expanded) | 22px | header 8/14px | 1px `--border` | `backdrop-blur-xl` (24px) | `--shadow` | `--surface-solid` |
| Error banner | 18px | 10/16px | 1px `--tag-urgent-border` | `backdrop-blur-md` | none | `--tag-urgent-bg` |
| File chip (attachment pill) | 22px | 0 / 16px L-R | none | none | `shadow-sm` | `--btn-primary-bg` |
| Input file chip | 20px | 14/16px (py-3.5 pl-4) | none | 24px | none | `.hark-card` |
| Proactivity pill (empty state) | full | 8/20/8/8 (py-2 pl-5 pr-2) | 1px `--hark-card-border` | 24px | `0 16px 40px …` | `.hark-card` |
| Day divider label | full | 4/10px | none | none | none | `--panel-inset` |
| Task Run Summary | 18px | 14/16px | 1px `--border` | none | none | `--panel-inset-strong` |
