---
name: ui
description: "UI/UX design, dynamic states, motion, responsive strategy, and verification entrypoint: research UI prior art, pick React UI libraries, initialize/update DESIGN.md, build The UI Stack (empty/loading/partial/error) & interruptible motion, stress-test or verify interactions, redesign an existing frontend, or persist UI/UX conventions and taste corrections to DESIGN.md."
---

# UI

Single progressive-disclosure entrypoint for UI work. Open only the 1–2 disclosed files that match the current branch; never load the full `upstream/` tree.

## Invariants

1. **Read-only upstream**: `upstream/emilkowalski/` and `upstream/batuhankarasakal/` hold locked Upstream Snapshots (sync via `sync-upstream-skills`); `upstream/external/` holds folded third-party UI skills (`better-*`, `frontend-design`, `webapp-testing`). Never edit them in place.
2. **Scratch prototypes & lock**: Build prototypes outside the repo via [prototype/UI.md](../prototype/UI.md) and confirm the visual baseline in [smyw](../smyw/SKILL.md) (`UI: confirmed <ref> sha256:<64-hex>`). Do not create in-repo `/prototypes/` routes.
3. **Dual-zone `DESIGN.md`**: Preserve `spec-preview`'s three managed As-Built headings (`UI 技术栈与源码坐标`, `Design Tokens`, `页面与路由清单`). Write normative intent, dynamic UX conventions, and `learn-taste` rules under `Design Intent` / `视觉与交互约束`, with real `repo://` paths only.
4. **Dynamic UX Floor & Persistence**: Every interactive or async view must cover **The UI Stack** (Ideal, Empty, Loading, Partial, Error), **Interruptible Animation**, and focus/reduced-motion rules per [dynamic-ux.md](references/dynamic-ux.md), and persist new project-level state/motion conventions into `DESIGN.md` during build/redesign.

## Route

### 1. Explore & Choose

- Research how real products and OSS solve a UI pattern → [ui-research](upstream/emilkowalski/ui-research/SKILL.md)
- Pick a React/Web UI library (read `package.json` first) → [pick-ui-library](upstream/emilkowalski/pick-ui-library/SKILL.md)
- Distinctive visual direction on open editorial/marketing briefs → [frontend-design](upstream/external/frontend-design/SKILL.md)
- Initialize or reshape `DESIGN.md` → [design-md-template.md](references/design-md-template.md) (run `spec-preview init-design` if missing, then `refresh-design`)
- Compare structural variants → [prototype/UI.md](../prototype/UI.md) (borrow named divergence axes, `riff <variant>`, and `PICKER.md` from [emil prototype](upstream/emilkowalski/prototype/SKILL.md)) → lock in [smyw](../smyw/SKILL.md)

### 2. Build Motion, Interaction & Static Craft

- **Stateful/interactive UI baseline (required for every interactive or async view)** → [dynamic-ux.md](references/dynamic-ux.md) (The UI Stack, Statechart/race hygiene, Productive vs. Expressive motion, interruptibility, and build-time `DESIGN.md` persistence)
- Single Web animation → [animate](upstream/emilkowalski/animate/SKILL.md)
- Multi-element sequence, stagger, or view swap → [choreograph](upstream/emilkowalski/choreograph/SKILL.md)
- Drag, swipe, drawer, or snap-point gesture → [gestures](upstream/emilkowalski/gestures/SKILL.md)
- React Native / Expo motion → [animate-expo](upstream/emilkowalski/animate-expo/SKILL.md)
- Sonner toast setup or troubleshooting → [ask-sonner](upstream/emilkowalski/ask-sonner/SKILL.md)
- OKLCH palettes, semantic color tokens, WCAG contrast → [better-colors](upstream/external/better-colors/SKILL.md)
- Type scales, line length, truncation, wrapping, punctuation → [better-typography](upstream/external/better-typography/SKILL.md)
- WCAG 2.2, keyboard/focus, ARIA, screen readers, zoom → [better-accessibility](upstream/external/better-accessibility/SKILL.md)
- Labels, empty states, error copy, confirmations → [better-writing](upstream/external/better-writing/SKILL.md)
- Grouping, alignment, reading order, RTL mirroring, translation room → [better-layout](upstream/external/better-layout/SKILL.md)
- Continuous corners on large radii → keep `border-radius`, add `corner-shape: superellipse(1.25)` inside `@supports (corner-shape: superellipse(1.25))`, set `corner-shape: round` on pills and circles (Chrome/Edge 139+; others fall back to plain radius; Kubai `vibedesign.tips/zh/004-continuous-corners`). Nested radii stay concentric per [better-ui surfaces](upstream/external/better-ui/surfaces.md) with a 4px floor.
- Content-driven breakpoints, `@container` queries, fluid `clamp()` scales, shell/table/dialog shape shifts, viewport/keyboard strategy → [responsive-strategy](upstream/batuhankarasakal/responsive-strategy/SKILL.md) (default to native CSS + its `fluid`/`type`/`space` CLI; copy its runtime only when JS container switching or iOS `--rs-kb` is needed; ignore uninstalled sibling cross-references and route motion to `animate`/`choreograph`)

### 3. Break, Fix & Review

Apply each step's fixes before running the next. Static renders alone never verify interactive UI—exercise state transitions (**The UI Stack**), mid-flight interruption, and layout stability.

- Worst-case / schema-backed data stress test → [break-ui](upstream/emilkowalski/break-ui/SKILL.md)
- Layout shift on load or click → [fix-layout-shift](upstream/emilkowalski/fix-layout-shift/SKILL.md)
- Mobile Web native feel & hardware fixes (tap highlight, 300ms delay, overscroll, `touch-action`, `theme-color`, real-device verification) → [mobile-native](upstream/emilkowalski/mobile-native/SKILL.md)
- Responsive static audit (px component media queries, `100vh`, hover-only reveals, fixed widths, non-zoom-safe `clamp`) → run `node skills/ui/upstream/batuhankarasakal/responsive-strategy/scripts/check-responsive-strategy.mjs <dir> --check`
- Mid-animation interruption → [interrupt-ui](upstream/emilkowalski/interrupt-ui/SKILL.md)
- Dropped frames / 60fps → [animation-performance](upstream/emilkowalski/animation-performance/SKILL.md)
- Pre-PR motion review (Approve / Block) → [review-animations](upstream/emilkowalski/review-animations/SKILL.md)
- Optional whole-screen static audit (a11y/layout/writing/type/color) → [better-interface](upstream/external/better-interface/SKILL.md)
- Playwright local Web app testing & screenshots → [webapp-testing](upstream/external/webapp-testing/SKILL.md)

### 4. Existing App Upkeep

Run in order (subtract first):

1. Remove unnecessary motion → [remove-animations](upstream/emilkowalski/remove-animations/SKILL.md)
2. Audit remaining motion and write fix plans → [improve-animations](upstream/emilkowalski/improve-animations/SKILL.md)
3. Propose missing motion → [find-animation-opportunities](upstream/emilkowalski/find-animation-opportunities/SKILL.md) (build accepted ones with `animate`)

### 5. Brownfield Redesign

Overhaul an existing frontend in this order; each step ends with its result written to `DESIGN.md` or shipped, before the next starts:

1. **Flow audit**: walk every primary user task end to end in the running app; list dead ends, redundant steps, missing feedback, and wrong control choices (overlay vs. page, toggle vs. select). Done when each task has a before/after step list and the user approved the flow changes.
2. **System lock**: fill `Design System Stack` in `DESIGN.md` per [design-md-template.md](references/design-md-template.md) (component stack via `pick-ui-library`, icon set, token source, spacing base unit, corner style). Done when one token file and one component directory are named as the only sources.
3. **Tokens**: color + dark mode → `better-colors`; type → `better-typography`; spacing on the base unit with one step per nesting level → `better-layout`; radii and continuous corners → Section 2. Done when components read only tokens and a grep for raw hex/px in component styles returns only documented exceptions.
4. **Converge components**: migrate callers onto the single component source and delete the parallel copies. Done when no duplicate primitive (button, input, dialog) remains.
5. **Responsive & mobile**: `responsive-strategy` + its checker, then `mobile-native`. Done when the checker exits 0.
6. **i18n**: externalize every user-visible string for each requested locale, then give room per `better-layout`. Done when switching locale leaves no hard-coded string.
7. **Verify**: `break-ui` + `interrupt-ui` + `fix-layout-shift`, then `webapp-testing` interaction checks across **The UI Stack** states × light/dark × mobile/desktop × each locale. Done when every finding is fixed or listed as accepted and every interaction/screenshot cell was inspected.

### 6. Closeout & Taste

- **Build/redesign closeout (automatic)**: persist newly established project conventions for **The UI Stack**, motion bands, microinteractions, or error recovery into `DESIGN.md` (`Design Intent › 5. Dynamic UX & State Contract`), then run `spec-preview refresh-design`.
- **User-correction closeout**: run in the same session whenever the user corrected UI or edited values by hand → [learn-taste](upstream/emilkowalski/learn-taste/SKILL.md) (non-UI engineering mistakes stay in `correct` / `retro`).

## References

- General Web design-engineering fallback → [emil-design-eng](upstream/emilkowalski/emil-design-eng/SKILL.md)
- Apple physical motion and materials → [apple-design](upstream/emilkowalski/apple-design/SKILL.md)
- Reverse-lookup a motion term → [animation-vocabulary](upstream/emilkowalski/animation-vocabulary/SKILL.md)
- Non-Web platform idioms → [ios](references/platforms/ios.md) · [android](references/platforms/android.md) · [desktop](references/platforms/desktop.md)
- Secondary numeric lookup for radii, shadows, optical alignment, and icon states (after `emil-design-eng`) → [better-ui](upstream/external/better-ui/SKILL.md)

## Done Criteria

- Name the disclosed file(s) followed and satisfy each file's completion criterion.
- Confirm all 4 invariants hold; for any interactive or async UI, verify **The UI Stack** (all 5 states), **Interruptible Animation** (mid-flight reversal), zero layout shift, and `prefers-reduced-motion` via interaction checks—not static render alone.
- Persist any new or changed state, empty/error, or motion conventions to `DESIGN.md` and run `spec-preview refresh-design` (exit 0) whenever `DESIGN.md` changed.
