# UI Prototype

Build several structurally distinct UI variants in the scratch directory and flip between them with a floating switcher bar. Pick one (or combine parts from several) and discard the rest.

When the question is about logic or state rather than appearance, use [LOGIC.md](LOGIC.md).

## When to Use This Branch

- "What should this page look like?"
- "Show me a few options for this dashboard before we decide."
- "Try a few different layouts for the settings page."
- Anytime the user would otherwise spend a day mentally comparing three vague sketches.

## Bring Real Context

Every variant looks fine on an empty canvas. Evaluate variants inside real application context—real header, sidebar, data, and density. Keep the prototype in the scratch directory without modifying production routes by capturing a host snapshot:

- **Host page already exists**: Save the rendered output from the running app (HTML and styles, or a full-page screenshot as backdrop) along with a real data sample (JSON) into the scratch directory. Each variant replaces only the region under comparison while leaving the surrounding host intact.
- **Brand-new page**: Identify the parent page it will live under and snapshot that host; if no host exists, build a minimal shell using the project's design tokens and a real data sample.

## Steps

### 1. Frame the Question and Pick N

Default to **3 variants**, max 5; beyond that you get noise rather than structural divergence. Write a one-line plan at the top of `index.html`:

> "Three variants for the settings page, switched via `?variant=`, mounted inside the `/settings` host snapshot."

### 2. Set Direction with a Lightweight Reference / Moodboard in Open Design Space

When visual style, information density, or layout direction is not yet settled (open UI design space), **lock the direction before building side-by-side variants** so you do not waste multiple prototypes on the wrong direction. If the project lacks a `DESIGN.md`, enter [ui](../ui/SKILL.md) (Explore branch) to initialize one first; run `ui-research` when comparable real-product prior art is needed. Explicitly skip the moodboard and state why if a clear `DESIGN.md` baseline already exists or the user already specified the direction.

- Collect 2-4 comparable products or mature UI references covering layout skeleton, information hierarchy, color/typography feel, and primary interactions.
- Create a lightweight reference / moodboard page in the scratch directory (e.g., `moodboard.html` or a screenshot board), annotating only two things per reference: 1-2 specific elements to borrow, and what to explicitly reject.
- Let the user pick the direction first (open directly in browser or mount in `smyw` for click annotations); proceed to structural variants once confirmed.

### 3. Build Structurally Distinct Variants

Every variant must preserve:

- The page's purpose and the data available to it.
- The project's component library and styling system (loaded via CDN or copied from the host snapshot into scratch).
- A directional name and **named divergence axis** (e.g., `Quiet` — minimal motion, borders over shadows; `Editorial` — generous whitespace, large type), never generic `Option A/B/C`. If the user wants another round after picking a favorite, run `riff <variant>` to generate a fresh set diverging around that direction. For craft bar details and replay-animation picker conventions, consult [emil prototype](../ui/upstream/emilkowalski/prototype/SKILL.md) while keeping all files in this scratch directory.

Variants must diverge in **structure**: layout, information hierarchy, or primary action—recoloring does not count. Three tweaked card grids are wallpaper, not a UI prototype. If two variants look too similar, rebuild one under an explicit constraint like "no card grid".

### 4. Wire Behind One Switcher Entry Point

Read `?variant=` in one page to render the selected variant. Keep the host snapshot and data loading above the switcher so only the region under comparison changes per variant.

### 5. Add a Floating Switcher Bar

Pin a small centered bar at the bottom of the page with three parts:

- **Left arrow**: switch to the previous variant (wrapping).
- **Variant label**: display the active variant key and name, e.g. `B (Sidebar Layout)`.
- **Right arrow**: switch to the next variant (wrapping).

Behavior:

- Clicking an arrow updates the URL query param so variants are shareable and survive refresh.
- Keyboard `<-` and `->` also switch variants; do not intercept arrow keys when focus is inside `<input>`, `<textarea>`, or `[contenteditable]`.
- Visually distinct from the page (high-contrast pill, subtle shadow) so it is clearly not part of the evaluated design.

### 6. Observe and Hand Over

Screenshot every variant and drive its primary interactions, saving screenshots named by variant in the scratch directory. Hand the user the URL, `?variant=` keys, and screenshots—or mount directly in `smyw` to collect DOM click annotations and freeze a visual comparison baseline upon confirmation. When mounting an interactive H5 prototype in `smyw`, wrap standalone stress-test or drill bars (**Preview Chrome**) in `data-smyw-chrome`, expose **Fixture State** switches via `smyw-controls`, and declare real product **Wireflow** overlays via `smyw-views` per [smyw](../smyw/SKILL.md#interactive-prototype-views-and-controls). The most useful feedback is often "B's header with C's sidebar"—that is the design the user actually wants.

### 7. Record the Answer

Record the winning variant and rationale per [SKILL](SKILL.md) Step 7. Rewrite the chosen design cleanly in production code during implementation; never copy prototype code into the repository.

## Anti-Patterns

- **Color- or copy-only variants.** Those are tweaks, not prototypes. Real variants diverge structurally.
- **Sharing too much code between variants.** Sharing a header is fine; sharing the whole layout defeats the purpose. Each variant must be free to overturn the layout.
- **Wiring real writes.** Read-only prototypes are enough; stub any write action a variant needs. The question is "what should it look like?", not "does the backend work?".
- **Promoting prototype code to production.** Variants are written under prototype constraints (no tests, minimal error handling); rewrite properly for production.
