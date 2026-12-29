# Dynamic UX & State Contract

Mandatory behavioral baseline for every interactive or async view/component built or redesigned via `ui`. Pair with the upstream execution skills linked below; do not duplicate their internals.

## 1. The UI Stack (5 Required States)

Every data-driven or interactive view must explicitly handle all five states—never stop at Ideal:

- **Ideal**: populated steady state.
- **Empty (Empty State Taxonomy)**: distinguish (a) first-use / no data yet, (b) user-action empty (zero search/filter matches, cleared list), and (c) error-caused empty. State why it is empty and give one clear next action; copy rules → [better-writing](../upstream/external/better-writing/SKILL.md).
- **Loading**: apply a **200–300ms delay threshold** before revealing skeletons/spinners so fast responses do not flash; once shown, hold for a minimum visible duration (~300ms) and reserve final layout geometry to keep zero layout shift → [fix-layout-shift](../upstream/emilkowalski/fix-layout-shift/SKILL.md).
- **Partial**: sparse data (1 item, missing optional fields, mid-sync) without broken alignment or awkward voids; stress-test → [break-ui](../upstream/emilkowalski/break-ui/SKILL.md).
- **Error (Error Recovery Pattern)**: separate inline validation, recoverable transient failures (keep user input intact and provide Retry/Back), and fatal boundaries. Render feedback adjacent to the failing source; never strand the user.

## 2. Statechart & Concurrency Hygiene

- Model async and interactive flows with an explicit **Statechart** or discriminated union (`idle | loading | empty | partial | ready | error | mutating`) so impossible combinations (such as `isLoading && isError`) cannot be represented.
- Guard boundaries against rapid input: keep submits idempotent (prevent duplicate requests without locking unrelated controls), cancel or discard stale async responses on rapid search/tab switches, and pair any **Optimistic UI** update with visible pending feedback and deterministic rollback on failure.

## 3. Motion, Microinteraction & Accessibility

- **Interruptible Animation** (**Craft Floor**): every open/close/switch transition (dialogs, drawers, menus, tabs, accordions) must animate from its current position and velocity, reverse cleanly mid-flight, and never block clicks behind `isAnimating` guards or non-reversible `@keyframes` → [interrupt-ui](../upstream/emilkowalski/interrupt-ui/SKILL.md).
- **Productive vs. Expressive Motion**: separate high-frequency utility transitions (crisp, ~150–220ms) from rare focal transitions (rhythmic, ~260–400ms). Implement single transitions via [animate](../upstream/emilkowalski/animate/SKILL.md), sequences via [choreograph](../upstream/emilkowalski/choreograph/SKILL.md), and drag/snap physics via [gestures](../upstream/emilkowalski/gestures/SKILL.md).
- **Microinteraction anatomy**: for each primary control, define Trigger → Rules → Feedback (first visual acknowledgment within 100–200ms) → Loops & Modes.
- **Reduced motion & focus continuity**: honor `prefers-reduced-motion: reduce` with instant or opacity-only fallbacks; restore or move focus intentionally on open, close, and item deletion, and announce async status/errors via ARIA live regions → [better-accessibility](../upstream/external/better-accessibility/SKILL.md).

## 4. Build-Time Persistence into `DESIGN.md`

- Whenever a build or redesign establishes or changes reusable project conventions for The UI Stack, motion bands, microinteractions, optimistic rollback, or error recovery, write them under `DESIGN.md` › `Design Intent` › `5. Dynamic UX & State Contract` (never duplicate one-off screen copy).
- Record concrete values and token names (for example: loading delay `250ms`, productive band `180ms`, drawer close `pointer-events: none`), then run `spec-preview refresh-design`.
- Post-hoc user corrections and manual value edits remain the job of [learn-taste](../upstream/emilkowalski/learn-taste/SKILL.md).

## Completion Criterion

1. All 5 **The UI Stack** states are implemented (or explicitly marked N/A with reason) using an exhaustive state model with no impossible boolean states.
2. Every animated open/close/switch passes mid-flight interruption (30% / 70% reversal) and zero layout shift, with `prefers-reduced-motion` fallback and intact focus.
3. Project-level dynamic UX conventions established in this task are written to `DESIGN.md`, and `spec-preview refresh-design` exits 0.
