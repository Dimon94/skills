# Platform Slice: Web (SaaS / Tools / Editorial / Mobile Web)

Load when the target app runs in a browser. Combine with [craft-floor.md](../craft-floor.md) and delegate pixel-level rules to installed `better-*` / `frontend-design` skills rather than duplicating values here.

## Platform Idioms

- **URL & browser state as first-class UI**: filters, tabs, modal states that users share, and prototype variants belong in URL query/hash params; Back/Forward and refresh must restore meaningful state.
- **Pointer-aware interactions**: gate hover-only affordances behind `@media (hover: hover)` so touch devices never latch stuck hover states; remove default tap flash on custom controls (`-webkit-tap-highlight-color: transparent`).
- **Keyboard & command surfaces**: every primary flow works keyboard-only; power tools expose `⌘K` / `Ctrl+K` command palettes and visible focus rings (`:focus-visible`).
- **Mobile-native feel on Mobile Web (Kubai `vibedesign.tips`)**: respect viewport safe-area insets (`env(safe-area-inset-*)`), prevent background body scroll behind sheets/drawers (`overscroll-behavior: contain`), keep inputs ≥16px to prevent iOS Safari auto-zoom, and use touch-friendly hit targets (≥44px).
- **Responsive architecture**: reflow layout structure across breakpoints (e.g. persistent sidebar → collapsible drawer or bottom nav on mobile) rather than shrinking desktop grids into cramped columns.

## Density & Archetype Defaults

- **SaaS / Workspace**: `Compact Tool` or `Balanced App`, **Quiet Utility** archetype; hairline borders, semantic CSS custom properties, tabular numerals in tables.
- **Landing / Editorial**: `Editorial Breathing`, **Editorial Precision** or **Expressive Brand**; open with the single most characteristic visual/interactive moment of the domain—skip the generic "big number + small label + gradient card grid" default.

## Pointer Delegation (Pixel-Level Polish)

- Surfaces, concentric radii, layered shadows, optical alignment, SVG icons → `better-ui`
- OKLCH ramps, contrast measurement → `better-colors`
- Spacing, grouping, breakpoints, RTL → `better-layout`
- Type scales, wrapping, CJK/Latin rendering, tabular numbers → `better-typography`
- WCAG 2.2, ARIA, keyboard navigation, reduced motion → `better-accessibility`
- Interface copy, error messages, empty states → `better-writing`
- Open-ended web visual direction → `frontend-design`
