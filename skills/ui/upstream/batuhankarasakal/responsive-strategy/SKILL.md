---
name: responsive-strategy
description: "Make a product work at every size from the content out instead of from a list of devices — breakpoints placed where the content stops fitting (measured from the parts' minimum widths, gaps and padding, never 768 and 1024 because an iPad has them), components that answer to their own container with container queries (container-type inline-size on a named wrapper, queries in rem, cqi units) while media queries in em shape only the page; fluid type and space with clamp() between 360 and 1280 px whose middle term keeps a rem so zoom still works, max ≤ 2.5 × min so text reaches 200% (WCAG 1.4.4), the slope and intercept worked out (16 → 20 px is clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem)), modular scales whose ratio grows with the width (1.2 on a phone, 1.25 at 1280) and space pairs for gutters (16 → 40 px); mobile-first versus desktop-first and never both in one component, range syntax (width >= 48em) instead of 767.98px; the layout shifts between sizes — sidebar to rail to bottom tab bar (five destinations at most, 49 px plus the safe area) or a drawer, table to cards below the columns' minimum width, list and detail to one pane with Back, toolbars into a More menu, forms to one column, dialogs to sheets — and gliding those shifts in 320 ms when the user caused them; headroom between breakpoints that depend on each other; safe areas with viewport-fit=cover and env(safe-area-inset-*), using max() with the design's padding (34 px home indicator, 47–59 px notch and Dynamic Island); viewport units on phones (100vh is the tallest viewport and starts under the toolbar; dvh for app shells, svh for heroes, lvh for backgrounds) and the on-screen keyboard (iOS never shrinks dvh; interactive-widget=resizes-content on Android; visualViewport for the rest); input modality with hover and pointer media features (hover-only reveals gated by (hover: hover) and (pointer: fine), any-pointer: coarse for touch laptops, never touch from the width or the user agent), 16 px inputs so iOS doesn't zoom; and nothing fixed-width, reflow at 320 CSS px (WCAG 1.4.10), min-width: 0 on flex and grid children, zoom never disabled. Ships a zero-dependency runtime (fluid, fluidParts, typeScale, spaceScale and a CLI that prints them; measure, the content breakpoint finder; adapt, container sizes for JS with hysteresis; shift, the FLIP that glides keyed parts across a layout change; viewport, the keyboard and visual viewport as CSS variables; modality) with a CSS file, and a checker for the classic misses. Use when building or reviewing any layout, app shell, dashboard, marketing page, landing page, admin, settings, data table, card grid, form, chat or checkout that must work on phones, tablets, laptops and big screens, Tailwind sm:/md:/lg: breakpoints, CSS modules, styled-components, and whenever the user says \"make it responsive\", \"mobile version\", \"it breaks on mobile\", \"horizontal scroll on phone\", \"the table doesn't fit on mobile\", \"the sidebar takes too much space\", \"the bottom button is hidden behind the keyboard\", \"the footer is under Safari's toolbar\", \"100vh is wrong on iPhone\", \"content behind the notch / home indicator\", \"hover doesn't work on touch\", \"the menu only opens on hover\", \"text is too big on mobile / too small on desktop\", \"fluid typography\", \"clamp()\", \"container queries\", \"breakpoints\", \"mobile-first\", \"iOS zooms into the input\", or asks for a responsive audit, a breakpoint system, fluid type or space tokens, a mobile navigation pattern, or table-to-cards."
---

# Responsive strategy

Most responsive work is three media queries copied from a framework: 640, 768, 1024. The product is designed at 1440 and squeezed. At 800 px the sidebar still takes 240 and the table's five columns crush into "Ama…" and "$12,4…", and at 760 the table turns into a list for no reason except that 768 is an iPad. The invoice card looks right in the main column and broken in the side panel, because it asks the window how wide it is instead of the panel it sits in. The heading is 48 px on a phone and 48 px on a 27-inch display. The checkout is `height: 100vh`, so on an iPhone its Pay button starts under Safari's toolbar, and when the keyboard opens the button stays behind the keyboard. The tab bar sits on the home indicator. The row actions appear on hover, which a phone doesn't have, and the mega-menu opens on mouseenter. The landing page is 1200 px wide with a scrollbar on every phone. None of it looks wrong in the design file, which has three artboards. On a real device, at a size nobody drew, it falls apart.

This skill makes size a system: **breakpoints come from the content, never from devices — each component changes shape at its own container's width, where its parts stop fitting; type and space move continuously between two sizes with clamp() that still zooms; the layout changes shape only where the content runs out, and those shifts glide when the user caused them; and every screen answers to the real viewport (the toolbar, the keyboard, the notch) and to the input in hand, not to the screen's width.**

## The system

| Decision | The rule | The numbers | In code |
| --- | --- | --- | --- |
| Where a breakpoint goes | Where the content stops fitting: the sum of the parts at their minimum useful widths, the gaps and the padding. Round up to the next 0.25rem | A table of customer 176 + contact 120 + status 96 + amount 96, three 12 px gaps, 2 × 8 px padding = **540 px → 33.75rem** | `measure(el)` |
| Who asks | Components ask their container (`@container`); only the page shell asks the viewport (`@media`) | queries in **rem** for containers, **em** for media (both follow the user's text size; px media queries don't) | `container(540)`, `media(800)` |
| Which way | Base styles for the narrowest shape, then `width >=` (mobile-first). Desktop-first (`width <`) only for a dense desktop tool whose phone view is designed on purpose. One direction per component | range syntax `(width >= 48em)`: no 767.98 px, no overlap at exactly 768 | |
| What is fluid | Page gutters, section spacing, page titles and display type. Not control text, icons, borders, radii, row heights or density | gutters **16 → 40 px**, sections **32 → 80**, body **16 → 18**, titles **22 → 28** in apps, display **40 → 55** | `fluid`, `spaceScale`, `typeScale` |
| Between which sizes | From the narrowest phone you design for to where the content column stops growing | **360 → 1280 px** (320 if you support the first iPhone SE or 400% zoom of 1280) | `RANGE` |
| How fluid | `clamp(min, intercept + slope·100vw, max)` with min, max and intercept in **rem**; for a component, `cqi` instead of `vw` | **max ≤ 2.5 × min** or zoom can't reach 200% | `fluidParts().zoomSafe` |
| When the layout changes shape | Only at a content breakpoint; an outer layout that depends on an inner one breaks first, with headroom | shell 800 px measured → **51rem** (16 px of headroom) | |
| How it changes | Instantly on a window drag; gliding in **320 ms** `cubic-bezier(.65,0,.25,1)` when the user caused it (opened a panel, collapsed the sidebar, rotated, moved a split) | arrivals fade in **200 ms** after 35% | `shift(root, mutate)` |
| How tall the screen is | `100dvh` for app shells with a bottom bar, `100svh` for heroes, `100lvh` for backgrounds; always after a `100vh` fallback | iOS Safari's toolbar: lvh − svh ≈ 80–150 px on a phone | `.rs-screen`, `.rs-hero` |
| The keyboard | A bottom bar stays above it: `interactive-widget=resizes-content` on Android, the visual viewport on iOS | a phone keyboard covers **≈ 40%** of the screen (≈ 290–340 px) | `viewport()` → `--rs-kb` |
| The notch and home indicator | `viewport-fit=cover`, then content padding `max(design, env(safe-area-inset-*))` | bottom **34 px** in portrait (21 in landscape), top **47–59 px**, sides ≈ 47–59 px in landscape | `.rs-safe-bottom` |
| The input in hand | Hover is an extra: hide anything until hover only inside `(hover: hover) and (pointer: fine)` | **44 px** targets under `(any-pointer: coarse)` (sizes belong to hit-targets) | `modality()`, `.rs-reveal` |
| What never happens | Horizontal scroll at **320 CSS px** (WCAG 1.4.10), a layout block with a fixed px width, `user-scalable=no`, an input under **16 px** on touch (iOS zooms the page) | | checker |

### The fluid math

A fluid value is the straight line through two points — (360 px wide, 16 px) and (1280 px wide, 20 px) — held flat outside them:

```
slope      = (max − min) / (to − from)          = (20 − 16) / (1280 − 360) = 0.004348  → 0.4348vw
intercept  = min − slope × from                 = 16 − 0.004348 × 360      = 14.435 px → 0.9022rem
value      = clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem)
```

The rem term is what makes it zoomable: `4vw` alone shrinks as the user zooms in (zooming halves the CSS width), so text gets smaller when someone asks for it bigger. With a rem intercept and **max ≤ 2.5 × min**, the text still reaches 200% at every width (WCAG 1.4.4). Display type that must grow more than 2.5× (a 16 → 64 px hero) needs a min of at least 26 px, or a second step at a breakpoint. `node scripts/responsive-strategy.js fluid 16 20` prints it, and says when it isn't zoom-safe.

A modular scale is fluid too: the base and the ratio both grow (16 px × 1.2 on a phone, 18 px × 1.25 at 1280), so headings spread apart on a wide screen and stay close on a phone, where a 1.25 ratio makes an h1 too big for two words on a line:

| Step | 360 px | 1280 px | Use |
| --- | --- | --- | --- |
| −1 | 13.33 | 14.4 | captions, meta |
| 0 | 16 | 18 | body |
| 1 | 19.2 | 22.5 | h4, lead |
| 2 | 23.04 | 28.13 | h3 |
| 3 | 27.65 | 35.16 | h2 |
| 4 | 33.18 | 43.95 | h1 |
| 5 | 39.81 | 54.93 | display |

The scale's ratios belong to type-system and the space steps to spacing-system; this skill decides how they move between sizes. In a product UI (an app, a dashboard), keep control text fixed at the design system's size (13–14 px) and make only the page gutter and the page title fluid: an app whose buttons grow with the window feels like a web page, not a tool.

### Shapes, not devices

A layout has a few shapes. Each change of shape is decided by content, and each has a pattern that keeps the same things in the same order.

| From → to | When (the content rule) | The pattern |
| --- | --- | --- |
| Sidebar (200–240 px) → rail (56 px) | the main column would drop under its content's minimum | icons stay, labels clip and fade, the active item keeps its fill; a tooltip names each icon on hover and focus |
| Rail → bottom tab bar | under ~30rem the rail costs over 12% of the width, and the thumb is at the bottom | **5 destinations at most**, 49 px plus `env(safe-area-inset-bottom)`, icon over a 10 px label, never icons alone; the tab bar hides while the keyboard is open |
| Rail → drawer | more than 5 destinations, or a tree | a menu button in the header; the drawer comes from the leading edge, at most 85% of the width and 320 px, with a scrim |
| Table → cards | the container is narrower than the columns' minimum widths | each row becomes a card with the name, the two values people compare and the status, in the same order and sort; headers stay for screen readers |
| List + detail → one pane | the detail would be narrower than ~26rem | the list is the page; the detail pushes in with a Back that returns to the same scroll position |
| Toolbar → toolbar + More | the actions don't fit (measured, not at a breakpoint) | the lowest-priority actions move into a More menu first; the primary action never does |
| Two-column form → one column | a field would be narrower than its longest expected value | one column, labels above the fields, the primary button full width at the bottom |
| Dialog → bottom sheet | under ~30rem, or on a coarse pointer | the sheet's motion belongs to surface-morph |
| Hover card, tooltip → tap | by input, never by width | a tap or a long press opens it (hover-intent owns the timings) |

Layouts that need no breakpoint at all — a stack, a cluster that wraps, `repeat(auto-fit, minmax(min(16rem, 100%), 1fr))` grids, a sidebar that wraps under its content — belong to layout-primitives: use them first, and reach for a query only where a component has to change shape.

### Display sizes

On a cover video, a slide or a large demo, slow every duration by 1.5× (a shift in ~480 ms) and hold each shape for a moment before the next. Keep the easings.

## The style

- **Measure the breakpoint, don't pick it.** Make the window narrower until the first thing breaks — a label wraps, a value truncates, a column crushes, something scrolls sideways — and put the change there. In code: the parts' minimum widths + gaps + padding, or `measure(el)`, which tries widths until the content stops fitting. Do it in the longest locale you ship (German and Finnish run 30–40% longer than English; i18n-layout owns that), with real data, not "Lorem".
- **Components ask their container.** A card, a table, a stat tile or a form is placed in a main column, a side panel, a dialog and a grid cell; only its container knows how much room it has. Put `container: <name> / inline-size` on its wrapper and write `@container <name> (width < 33.75rem)`. Media queries are for the page shell (the sidebar, the header, the overall grid) and for things that really are about the viewport (safe areas, the keyboard, orientation).
- **Container setup has three traps.** An element can't query itself: the container is the wrapper, the styles go on its children (and a container's own properties resolve `cqi` against the next container up). Inline-size containment means the container's width can't come from its content: inside a shrink-to-fit parent (an auto-width flex item, an inline-block, an auto grid track, an absolutely positioned box) it collapses to zero, so give it a width (`flex: 1; min-width: 0` or `width: 100%`). `container-type: size` also contains the height and collapses it unless the height is set; use it only for fixed-height panels.
- **Queries in rem and em, written as ranges.** `@media (width >= 48em)` and `@container card (width < 22.5rem)`: they follow the user's default text size, and a user with 20 px text gets the narrow layout sooner, which is right. Range syntax removes `max-width: 767.98px` and the classic overlap where `max-width: 768px` and `min-width: 768px` both apply at exactly 768.
- **One direction.** Mobile-first: the base is the narrowest shape, each query adds room. Desktop-first only for a dense desktop tool whose small view is designed on purpose; then every query is `width <`. A component written in both directions ends up with rules that undo each other.
- **Fluid between two sizes, fixed outside them.** `clamp()` from 360 to 1280 px; nothing grows past where the content column stops (`max-inline-size` on the column, ~65–75ch for text). Line length stays 45–75 characters at every width: wider screens get more columns or more margin, never longer lines.
- **Fluid values keep a rem.** Min, max and intercept in rem, the slope in `vw` (page) or `cqi` (component). Never `font-size: 4vw`, never a clamp whose middle is only `vw`, never max over 2.5 × min for text.
- **Space breathes, components don't.** Page gutters (16 → 40 px), section spacing (32 → 80 px) and the gap between cards are fluid; padding inside a button, an input, a table cell or a menu item is fixed, and so are icon sizes, borders, radii and row heights.
- **An outer breakpoint leaves headroom for an inner one.** When the shell's sidebar collapses to give the main column room, put the shell's breakpoint 8–16 px above the width where the main column's content would break; otherwise, for those few pixels (or for the length of the sidebar's animation), the table flips to cards and back. The demo: the table needs 540, the shell measures 800, the query is 51rem.
- **Shifts glide when the user caused them.** A sidebar collapsing on a toggle, a panel opening, a split moving, a rotation: `shift(root, mutate)` measures the keyed parts, applies the change and glides each one from where it was (320 ms `cubic-bezier(.65,0,.25,1)`, transforms only; a key may move to another element, so the rail's icon becomes the tab bar's). Diagonal moves across a reflowing card arc (`arc: true`): down first when they move down, across first when they move up, so a value never crosses the text beside it. A window being dragged can simply change shape; it happens once per crossing.
- **Same content, same order.** A shape change rearranges, it never hides what people came for: the card keeps the row's name, its two key values and its status; the tab bar keeps the destinations; the More menu keeps the actions. Hiding a column on mobile is fine only if the detail view shows it.
- **Screens use the dynamic viewport.** `min-height: 100vh; min-height: 100dvh` for app shells, chat and checkout, so the bottom bar sits above Safari's toolbar; `100svh` for heroes (they don't grow and reflow as the toolbar hides); `100lvh` only for a background that must reach under the toolbars. `100vh` alone on a phone is the tallest viewport, so its bottom ~80–150 px start under the browser's own toolbar. Never set a height from `window.innerHeight` once at load.
- **The keyboard is part of the viewport.** A bottom action bar or a chat composer stays visible above the keyboard. With `<meta name="viewport" content="…, interactive-widget=resizes-content">`, Chrome on Android shrinks the layout viewport and dvh with the keyboard. iOS Safari ignores that and never changes dvh: it only shrinks the visual viewport, so `viewport()` reports the covered height as `--rs-kb` and the bar uses `bottom: var(--rs-kb)` (or the page's layout height uses `var(--rs-vvh)`). Hide the tab bar while typing; scroll the focused field above the bar.
- **Safe areas: backgrounds to the edge, content inside.** With `viewport-fit=cover`, every fixed bar and every edge-to-edge screen pads with `max(<design padding>, env(safe-area-inset-*))`: the tab bar is 49 px + the bottom inset (34 px on a Face ID iPhone in portrait), the header clears the status bar, landscape content clears the notch on both sides. Without `viewport-fit=cover` the insets are zero and the browser letterboxes; with it and no `env()`, content sits under the notch.
- **Hover is an extra, never the only way.** Hide row actions, card overlays and "…" buttons only inside `@media (hover: hover) and (pointer: fine)`; elsewhere they're visible at rest. Reveal on `:hover` and `:focus-within`. Menus open on click and tap; hover may open them sooner with a mouse. Put `:hover` styles inside `(hover: hover)` too, or iOS keeps them stuck after a tap. `(any-pointer: coarse)` catches a laptop with a touch screen; the sizes for coarse pointers (44 px) belong to hit-targets.
- **Never detect touch or "mobile" from the width or the user agent.** An iPad Pro is 1024–1366 px wide and has a finger; a narrow desktop window has a mouse; a foldable changes width mid-session. Width is for layout, `pointer` and `hover` are for input, and both can change while the page is open (`modality()` follows them).
- **Nothing is fixed-width.** Layout blocks get `inline-size: min(100% - 2rem, 75rem)` or `max-inline-size`, never `width: 1200px`; a min-width over 320 px on a block scrolls sideways on a phone. Flex and grid children that hold text get `min-width: 0` (and `minmax(0, 1fr)` tracks), or one long word pushes the whole layout wider. Media get `max-inline-size: 100%; block-size: auto` with `width` and `height` attributes, and `sizes` that match the layout. User content (URLs, hashes, emails) gets `overflow-wrap: anywhere`. Everything reflows at 320 CSS px (1280 at 400% zoom) with no horizontal scroll, except tables, maps and code that scroll inside their own frame.
- **Never block zoom.** No `maximum-scale=1`, no `user-scalable=no`. To stop iOS zooming into a field on focus, make the field's text 16 px on touch (`font-size: max(16px, 1em)` under `(pointer: coarse)`), not the page unzoomable.

## Workflow

### 1. Find what's fixed, device-shaped or hover-only

```bash
node <this-skill>/scripts/check-responsive-strategy.mjs src
```

It lists width media queries in px inside component styles (and px media queries elsewhere, breakpoints that overlap at the same width, and layout decided from `innerWidth` or the user agent), `100vh` heights with no `dvh`/`svh` after them (and Tailwind `h-screen`/`min-h-screen`), things revealed only on `:hover` or opened only on mouseenter, with no path for touch or keyboard, fixed px widths and min-widths on layout blocks (and Tailwind `w-[1200px]`), viewport-only font sizes, clamps with no rem and clamps that can't zoom to 200%, small inputs that make iOS zoom, `viewport-fit=cover` with no safe-area padding and bottom bars that sit on the home indicator, viewport metas that block zoom or set a fixed width, and `@container` queries with no container. `✗` is almost certainly a problem; `?` needs a look in context. `?` findings fold per file; `--all` lists each one. Read every finding before changing anything.

### 2. Measure the content breakpoints in the browser

Open the page, then for each component that changes shape run `measure()` on it in the console and drag the window slowly from 1920 to 320 px, noting the first thing that breaks at each step:

```js
const { measure } = await import("/src/lib/responsive-strategy.js");
measure(document.querySelector(".invoice-table"))        // { width: 540, rem: "33.75rem", query: "@container (width < 33.75rem)" }
```

Measure with the longest real data (the longest customer name, the biggest amount, the longest locale). Then check the shell: its breakpoint is the sidebar plus the main column's measured minimum plus the main column's padding, plus 8–16 px of headroom.

### 3. Write the responsive sheet

Before touching code, write one line per decision: the fluid range and the fluid tokens (gutter, section space, titles, the type steps if it's a content site); the page shell's shapes and the measured width of each change; each component that changes shape, its container, its breakpoint and its narrow shape; the screen height unit of each full-height screen; what stays above the keyboard; which bars need safe areas; what is hover-only today and its touch path; and the widths you will test. Most products need about fifteen lines. A blank line is a size the user will find first.

### 4. Bring in the runtime and the CSS

Copy `scripts/responsive-strategy.js` and `scripts/responsive-strategy.css` into the project (e.g. `src/lib/`) so it doesn't depend on this skill being installed. The JS is one ES module with no dependencies; its generators also run in Node, so the tokens can be produced at build time:

```bash
node scripts/responsive-strategy.js type 16:1.2 18:1.25 --steps -2..5 > src/styles/type-steps.css
node scripts/responsive-strategy.js space 16 20 > src/styles/space-steps.css
node scripts/responsive-strategy.js fluid 16 28 --from 390 --to 880 --unit cqi       # a component-relative value
```

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
```

```css
.invoices { container: invoices / inline-size; }
.invoice-row { display: grid; grid-template-columns: minmax(11rem, 1fr) 7.5rem 6rem 6rem; gap: 12px; }
@container invoices (width < 33.75rem) {                    /* measured: four columns need 540 px */
  .invoice-row { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name amount" "contact status"; }
}
.checkout { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; }
.checkout-bar { position: sticky; bottom: var(--rs-kb, 0px); padding-bottom: max(12px, env(safe-area-inset-bottom)); }
```

```js
import { viewport, modality, adapt, shift } from "./lib/responsive-strategy.js";
viewport();                                   // --rs-kb, --rs-vvh, --rs-vh, [data-rs-keyboard] on <html>
modality();                                   // [data-rs-pointer], [data-rs-hover], [data-rs-input] on <html>
sidebarToggle.onclick = () => shift(shell, () => shell.classList.toggle("collapsed"));   // the parts glide 320 ms
```

In a project with its own tokens, keep them and map: the CSS file's `--step-*`, `--space-*`, `--rs-gutter` and `--rs-measure` are defaults to replace with the generated values, and its breakpoints (51rem, 30rem, 33.75rem) are the demo's measurements, to be replaced with yours.

### 5. Wire it in React (and other frameworks)

CSS container queries need no JS. Use the runtime where JS has to know the size — rendering a different component, or animating the change:

```jsx
import { adapt, shift } from "./lib/responsive-strategy.js";

function useContainerSize(ref, points, opts) {              // { cards: 0, table: 540 } → "cards" | "table"
  const [size, setSize] = useState(null);
  useLayoutEffect(() => adapt(ref.current, points, { ...opts, onChange: setSize }).destroy, []);
  return size;
}

function Invoices({ rows }) {
  const ref = useRef(null), size = useContainerSize(ref, { cards: 0, table: 540 });
  return <section ref={ref} className="invoices">{size === "table" ? <InvoiceTable rows={rows} /> : <InvoiceCards rows={rows} />}</section>;
}
```

- **Animate a shape change React renders:** give the parts `data-rs-key` (the same key in both components: `data-rs-key={"amount-" + row.id}`), then `shift(ref.current, () => flushSync(() => setCollapsed(c => !c)))`. `adapt(el, points, { animate: true })` does it for size changes.
- **Server rendering:** never choose the component from `window.innerWidth` during render (the server has no window and hydration flips it). Render the CSS-query version, or render nothing size-dependent until `adapt()` reports, with a skeleton of the same height.
- **Tailwind:** `@container` on the wrapper and `@md:` / `@[33.75rem]:` variants on the children (v4 built in, v3 with `@tailwindcss/container-queries`); `h-dvh`, `min-h-svh` (3.4+); `pb-[max(12px,env(safe-area-inset-bottom))]`; hover-only reveals as `[@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`.
- **Vue and Svelte:** the same, with a template ref and `onMounted` / `$effect`.

### 6. Verify

- **Drag test.** Drag the window from 1920 to 320 px and back, slowly: every change of shape happens where something would otherwise break, nothing truncates important values, nothing scrolls sideways, and nothing flips twice near a breakpoint.
- **Widths.** 320, 360, 390, 430 (phones), 768 and 820 (tablets upright), 1024 and 1180 (tablets sideways), 1280, 1440, 1920; a phone sideways (844 × 390); 200% and 400% browser zoom at 1280 (= 640 and 320 CSS px).
- **Components in every container.** Each component that queries its container, placed in the main column, a side panel, a dialog and a grid cell, takes the right shape in each, at the same window width.
- **Fluid values.** At 360 and 1280 the values are the min and the max; in between they move with no step; at 200% zoom text is twice as big (`getComputedStyle(h1).fontSize`).
- **A real phone.** In iOS Safari: the bottom bar is above the toolbar on load and after scrolling; the keyboard opens and the bar rides above it; the tab bar clears the home indicator; nothing sits under the notch in landscape; focusing a field doesn't zoom the page. On Android Chrome, the same with the keyboard.
- **Touch.** With a touch device (or device emulation with touch), every hover-only reveal is visible or reachable by tap, menus open on tap, nothing waits on mouseenter.
- **Shifts.** Toggle the sidebar and open the side panel: the keyed parts glide and land without a jump; with reduced motion, the layout changes at once.
- **Run the checker again** and report what is fixed and what is left as `?` on purpose.

State what you could not check (a real iPhone, an Android keyboard, a foldable, VoiceOver), rather than implying it was.

## Edge cases

- **Short viewports.** A phone sideways is ~390 px tall minus the browser's toolbar. Under `@media (height < 30em)` compact the header, hide the tab bar's labels, and never let fixed header + fixed footer take more than a third of the height.
- **Foldables and split screens.** The width changes while the page is open (and an iPad app in Split View can be 320 px wide): everything above must hold for a live resize, which container queries and `adapt()` do; `matchMedia` checked once at load doesn't.
- **Big screens.** Past 1280–1440 px, content stops growing: the column keeps its `max-inline-size`, extra room becomes margin or a third pane, never longer lines or bigger controls. Very wide dashboards may add columns of cards (auto-fit), not stretch them.
- **Print.** `@media print` drops the shell (sidebar, tab bar, toolbars), sets the content to the page width and turns cards back into a table if it fits.
- **Text size settings.** Users with a 20 px default font get em/rem breakpoints at 1.25× the px; check that the narrow shapes hold at that size (they will, if the breakpoints were measured in rem).
- **Dynamic content.** A list whose items load later, or a name that changes, can push a component past its breakpoint while it's on screen; that's fine with container queries (it just changes shape) but measure with the longest data so it doesn't happen on every page.
- **Fixed-size canvases** (maps, editors, charts, video): they may keep a fixed aspect ratio (`aspect-ratio`) but never a fixed width; a chart re-renders its axis labels on resize (`ResizeObserver`), it isn't scaled with CSS.
- **Scrolling tables instead of cards.** Some data must stay a table (comparisons, spreadsheets). Then pin the first column, scroll the rest inside the table's frame with edge fades (scroll-craft's `edges()`), and keep the page itself from scrolling sideways (table-behaviors owns the table's internals).
- **Old browsers.** Container queries: Chrome 105, Safari 16, Firefox 110; dvh/svh/lvh: Chrome 108, Safari 15.4, Firefox 101; range syntax: Chrome 104, Safari 16.4, Firefox 63; `interactive-widget`: Chromium on Android only. Fall back with the `100vh` line first, a media query beside a container query for the one or two components that matter, and `--rs-vh` from `viewport()`.

## Runtime reference

```
fluid(min, max, { from: 360, to: 1280, unit: "vw" | "cqi", base: 16, precision: 4 }) → "clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem)"
fluidParts(min, max, opts) → { css, slope, intercept, zoomSafe, at(width) → px }
typeScale({ min: [16, 1.2], max: [18, 1.25], steps: [-2, 5], prefix: "--step", from, to, unit }) → { tokens, rows, css }
spaceScale({ min: 16, max: 20, sizes: SPACE, pairs: "adjacent" | [[a, b]…], prefix: "--space", from, to, unit }) → { tokens, rows, css }
rem(px) · em(px) · media(px, ">=" | "<") · container(px, { name, dir })        units and query strings
measure(el, { min: 160, max: 1920, test: fits }) → { width, rem, query }      the narrowest width where it still fits
fits(el) → boolean                          nothing scrolls sideways, truncates or sticks out
adapt(el, { cards: 0, table: 540 }, { attr: "data-size", onChange, animate, hysteresis: 8 }) → { size, destroy }
shift(root, mutate, { duration: 320, easing, keys: "[data-rs-key]", fade: true, arc: false }) → Animation[]
  [data-rs-key]  parts that glide (a key may move to another element) · [data-rs-shift="size"] plain surfaces that also scale
  [data-rs-arc]  "x" | "y" | "none" per part
viewport({ root, threshold: 120 }) → { keyboard(), destroy }   --rs-vh --rs-vvh --rs-kb, [data-rs-keyboard]
modality({ root }) → { destroy }            [data-rs-pointer=fine|coarse|none] [data-rs-hover=hover|none] [data-rs-any-coarse] [data-rs-input]
constants   RANGE { from: 360, to: 1280 } · ZOOM_SAFE 2.5 · SPACE · T { shift: 320, fadeIn: 200, fadeOut: 160 } · ARC
            EASE cubic-bezier(.65,0,.25,1) · OUT cubic-bezier(.2,0,0,1) · VIEWPORT_META · VIEWPORT_META_APP
CLI         node responsive-strategy.js fluid <min> <max> [--from --to --unit] · type <size:ratio> <size:ratio> [--steps a..b] · space <min> <max>
CSS hooks   .rs-screen .rs-screen-fixed .rs-hero .rs-cover-bg .rs-app .rs-shell .rs-side .rs-nav .rs-nav-label .rs-main .rs-tabs
            .rs-list .rs-table .rs-row .rs-head .rs-cell .rs-primary .rs-num [data-label] .rs-safe .rs-safe-top .rs-safe-bottom
            .rs-dock .rs-dock-fixed .rs-hide-with-keyboard .rs-reveal .rs-target .rs-measure .rs-wrap-anywhere
            --step--1…--step-5 --space-2xs…--space-xl --space-s-l --space-l-2xl --rs-gutter --rs-measure --rs-side --rs-rail
            --rs-tabbar --rs-target --rs-cols --rs-line --rs-muted --rs-pad --rs-kb --rs-vh --rs-vvh
```

## Checker reference

```
node scripts/check-responsive-strategy.mjs [dirs…] [options]
  --only <rules>   comma separated: component-media, breakpoints, viewport-height, hover-only, fixed-width,
                   fluid-type, safe-area, viewport-meta, container
  --json           machine-readable output
  --check          exit 1 when there are ✗ findings (CI, pre-commit)
  --all            list every ? finding instead of folding them per file
```

It reads JS/TS, JSX/TSX, Vue, Svelte, Astro, HTML and CSS/SCSS/Less, `<style>` blocks and styled-components / `css` templates, and skips `node_modules`, build folders, dot-folders, tests, fixtures, stories and minified bundles. A file counts as a component when it's a CSS module, a styled-components or Vue/Svelte/Astro component, or lives under `components/`, `ui/` or `widgets/`. Project facts (container queries in use, `viewport-fit=cover`, safe-area padding, dvh, Tailwind and its version) are per package, so one good example in a monorepo doesn't excuse the rest. It knows Tailwind's `sm:`–`2xl:` and `@container` variants, `h-screen`, `min-h-screen`, `h-dvh`, `w-[…]`, `group-hover:` and `hover:` with `focus-within:`, and React's, Vue's and Svelte's mouse events. It is a regex heuristic, not a parser: it can't see styles a component library applies at runtime, it can't tell that a hover-only element has a touch alternative elsewhere in the tree, and it reads a whole file as one component. Confirm each finding in context.
