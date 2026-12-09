# Vigil Design Guide II: Stacked Panels

> Second design guide. It covers the **public surfaces**: the landing page (`/`) and the
> sign-in / pairing page (`/login`, `/pair`). The in-app (`/agent`) design is still governed by the
> root [`design.md`](../design.md). Where the two disagree on a public surface, this file wins.
>
> Source of truth in code: `web/src/routes/LandingRoute.tsx`, `web/src/routes/PairRoute.tsx`,
> and the `.vigil-landing` block in `web/src/styles/tokens.css`.

## 1. Intent

Confident, cinematic, product-led. Each section is its own colour world, stacked like sheets of
paper with large rounded top corners. Type does the talking: big, light and tightly tracked.
The look is modelled on Shopify's Fall '26 page, translated to Vigil's palette.

## 2. Rules

1. **No labels.** No eyebrow tags, kickers, section badges or status pills. A section is introduced
   by its headline alone.
2. **One headline per section**, sentence case, weight 300, tracking `-0.035em` to `-0.05em`.
   Where it helps, split it in two tones: the first clause in `--v-text-muted`, the payoff in
   `--v-porcelain`.
3. **Every section is a panel** (`.vigil-panel`) with a different background, overlapping the
   previous one by 72px (40px on mobile).
4. **Media over boxes.** Features are shown as image-style cards (art on top, bold title and muted
   body below the card), not as bordered text boxes.
5. **Pills for actions only.** Buttons are fully rounded. Cards and media are squircles.
6. **Restraint in copy.** Only claims the product backs up. Mock UI is illustrative and must read
   as an example.

## 3. Palette

| Role | Token / value | Use |
|---|---|---|
| Onyx | `#0a090c`, panel `#070809` | Base canvas, FAQ and connector panels |
| Platinum | `#f0edee` | Primary text, primary button, closing panel |
| Dark teal | `#07393c` | Hero and card gradients |
| Stormy teal | `#2c666e` | Glows, secondary fills, checks |
| Frosted blue | `#90ddf0` (`--v-teal`, `--v-frosted`) | The single accent: links, numerals, focus, glows |
| Cobalt | `#0c3f86` to `#050f2a` | Approval panel (the "hero feature" colour moment) |
| Forest | `#08423f` to `#030f0e` | Proof / stats panel |
| Graphite | `#16191b` to `#090a0b` | Workflow panel |
| Muted text | `--v-text-muted` `#7f979c` | Body copy on dark |
| Secondary text | `--v-text-secondary` `#b7c6c9` | Lead paragraphs |

Colour order of the page: teal hero, onyx, slate, cobalt, graphite, forest, onyx, platinum.
Never repeat a colour in adjacent panels. Amber and red remain state-only.

## 4. Typography

Plus Jakarta Sans Variable (`--v-font-display`), weights 200 to 800 available.

| Element | Size | Weight | Tracking |
|---|---|---|---|
| Hero H1 | `clamp(3.4rem, 9vw, 8rem)` | 300 | `-0.05em` |
| Section headline | `clamp(2.2rem, 4.8vw, 4rem)` | 300 | `-0.035em` |
| Stat numerals | `clamp(3.4rem, 7vw, 6rem)` | 300 | `-0.05em` |
| Card title | 16 to 17px | 600 | normal |
| Body on dark | 14 to 15px | 400 | normal, `leading-[1.6]` |
| Lead paragraph | 17 to 18px | 400 | normal |
| Step numerals | mono 13px, frosted blue | 400 | normal |

Only the wordmark uses the serif (`--font-serif`).

## 5. Shape and the squircle

- **Panels:** `border-radius: 72px 72px 0 0`, `corner-shape: squircle`, 1px inner top highlight.
- **Cards:** 32px. **Media tiles:** 28px. **Connector tiles:** 30 to 36px. **Inputs and buttons:** full pill.
- `corner-shape: squircle` gives G2-continuous corners in browsers that support it (Chromium 139+).
  Others fall back to a plain radius; the layout does not change.
- Utilities: `.vigil-sq` (squircle only), `.vigil-panel`, `.vigil-card`, `.vigil-media`.
- Note: these classes are unlayered CSS, so they override Tailwind `rounded-*` utilities on the
  same element. Put custom radii on a child, or add the class's radius via a variable.

## 6. Panels

| Class | Look |
|---|---|
| `.vigil-hero-bg` | Teal radial glows on onyx. Not stacked; the first sheet. |
| `.vigil-panel-onyx` | Near-black. |
| `.vigil-panel-slate` | Black-teal with a soft stormy-teal corner glow. |
| `.vigil-panel-cobalt` | Deep blue with a frosted-blue top glow. |
| `.vigil-panel-graphite` | Charcoal with a faint platinum top glow. |
| `.vigil-panel-forest` | Deep green-teal. |
| `.vigil-panel-platinum` | Light panel, dark text. Closing section and footer. |

Standard section padding: `pt-28 pb-28` (`sm:pt-36 sm:pb-36`), content max width 1200px.

## 7. Page structure (`/`)

1. **Hero.** Headline, one lead paragraph, primary and secondary pill, app window cropped by the next panel.
2. **Connector carousel.** Two-tone headline, then two rows of app tiles in the `.vigil-marquee`
   carousel moving in opposite directions. Tiles carry the brand colour (white glyph) or platinum for
   dark brands. Pauses on hover; stops under `prefers-reduced-motion`. Decorative, `aria-hidden`.
3. **Capabilities.** Four media cards, caption below.
4. **Approval gate.** Cobalt. One large card (Approval Card mock) and one tall side card.
5. **Workflow.** Overlapping media tiles on the left, numbered 01 to 04 list with hairline rules on the right.
6. **Proof.** Forest. Big numerals in black cards.
7. **FAQ.** Hairline accordion (`details`), plus icon rotates 45 degrees on open.
8. **Closing.** Platinum panel, dark pill button, footer.

## 8. Sign-in page (`/login`, `/pair`)

Same world as the hero: `vigil-landing vigil-hero-bg`. Left: large light headline and one line of
copy. Right: a dark squircle card holding the mode switch (pill segmented control), a light 26px
heading, pill inputs and a full-width platinum pill button. Wordmark top-left, a secondary pill
back to home top-right. Error text uses `--signal-vermilion`, notices `--signal-success-text`.
Auth logic is unchanged.

## 9. Components

- **Primary action:** `.vigil-action-primary`. Platinum fill, ink text, pill.
- **Secondary action:** `.vigil-action-secondary`. Frosted-blue hairline outline, translucent fill.
- **Mock cards:** platinum surface, ink text, soft deep shadow, floating over a gradient tile.
- **Stat cards:** `.vigil-card` with `bg-black/85`, numeral top-left, caption bottom-left.
- **Focus:** 2px frosted-blue outline, 3px offset.

## 10. Motion

- Carousel: 70s and 85s linear loops, opposite directions.
- Buttons: 180ms ease-out lift on hover, `scale(0.97)` on press.
- FAQ icon: 300ms rotate.
- All continuous motion must respect `prefers-reduced-motion`.

## 11. Known gaps

- The film and full product screenshot slots were removed. Re-add them as a media card when assets exist.
- Capability and approval art are CSS mocks, not real screenshots.
- The corner curve is `squircle`; an SVG-mask G2 curve would be needed for pixel-exact continuity in browsers
  without `corner-shape`.
- Not yet visually verified in a browser at all breakpoints.
