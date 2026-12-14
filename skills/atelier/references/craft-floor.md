# Universal Craft Floor & Anti-Pattern Guardrails

The **Craft Floor** is the cross-platform baseline that applies to every UI regardless of visual style. Style Archetypes vary by product; the Craft Floor does not.

> Provenance: distilled from primary material by Kubai (`@Kubai087`, `vibedesign.tips`), Ian (`@ianneo_ai`, X Article `2131337752050639230`, `denotes.dev`), Vercel Web Interface Guidelines, and installed `frontend-design` / `better-*` skills.

## 1. Layout Stability & Spatial Continuity (Pass/Fail)

- **Action-zone stability (Kubai `2131985783229939940`)**: only elements expressing progress or changing state may expand or contract; interactive controls (Stop, Confirm, Submit, Nav) keep fixed coordinates across state transitions.
  - *Fail smell*: a "Stop" or "Submit" button shifts sideways when a status badge or spinner appears beside it.
- **UI continuity across transitions (Kubai `vibedesign.tips`)**: preserve shared spatial anchors during expand/collapse, route changes, and horizontal scrolling (e.g. a tooltip on horizontally scrolled sibling items tracks direction smoothly instead of flickering out).
- **Predictable overflow & limited space**: decide explicitly how overflow behaves (truncate + reveal, wrap, scroll container, or collapse into menu) and contain scroll inside overlays (`overscroll-behavior: contain` on Web; native sheet detents on mobile).
- **Cascading menus & hover intent**: use hover/switch delays and safe-triangle geometry so diagonal cursor movement never prematurely closes a submenu.

## 2. Hierarchy, Restraint & Focal Clarity

- **Four AI-slop defects to eliminate (Ian `denotes.dev`)**:
  1. *No focal point*: every block shouts at equal visual weight; user cannot tell where to look first.
  2. *Hollow copy*: generic marketing fluff that fails to explain what the product actually does.
  3. *Over-decorated chrome*: excessive gradients, glows, and badges burying real content.
  4. *Inconsistent craft*: mismatched spacing, radii, and shadows that look stitched together.
- **Three human/design-lead decisions never delegated to generic defaults (Ian)**:
  1. What goes first (primary focal element)?
  2. What gets cut completely?
  3. Between structural variants, which foundation scales best to multi-screen expansion?
- **Single focal hero**: allow at most one dominant realistic visual centerpiece per viewport; never pit two competing perspectives against each other (e.g. side-view lamp + front-view 3D dial).
- **One primary action per viewport**: keep one clear high-weight primary button; demote secondary actions to quiet/ghost/outline treatments so bottom-of-screen visual weight stays balanced.
- **Break default card boxes**: do not wrap every piece of content in identical rounded cards; let content, imagery, and controls sit directly on the canvas when structure already groups them.

## 3. Surfaces, Geometry & Typography Craft

- **Material contrast restraint**: apply expressive materials (Liquid Glass, blur, specular highlights, tactile depth) only to interactive or focal controls while keeping underlying content surfaces quiet and matte.
- **Concentric corner radii**: nested surfaces with even inset follow `outerRadius = innerRadius + padding` (up to ~24px padding; beyond that, treat as separate surfaces).
- **Optical over mathematical alignment**: visually center asymmetric glyphs (play triangles, `+/-` icons, curved sliders) and replace text math symbols (`+`, `-`, `×`) with crisp vector icons.
- **Subtle edge containment on bright canvases**: when light surfaces risk melting into a light backdrop, add a hairline luminous/neutral edge rather than a heavy dark border or muddy gray canvas.
- **CJK + Latin typography hygiene**: pair balanced CJK/Latin metrics, keep comfortable line length (<80ch for body), use tabular numerals for live counters/tables, and default timestamps in feeds to relative time ("5m ago", "Yesterday") with exact timestamp on hover/tap (Ian `2132291204624846964`).

## 4. Interaction Patterns & AI-Native UX

- **Choose the right control & overlay (Kubai `vibedesign.tips`)**:
  - Switch = immediate live effect; Checkbox = multi-select or deferred form submit; Radio = mutually exclusive ≤5 visible options; Select = >5 options.
  - Tooltip = non-interactive short hint; Popover = contextual mini-action; Drawer/Sheet = secondary workflow keeping context; Dialog = blocking decision.
  - Toast = transient confirmation; Notification = persistent actionable event.
- **Feedback with spatial focus (Ian `2131954397823570304`)**: prefer stage-spotlight state transitions (gently dim surroundings on focus, shift the active highlight to error tint on invalid input, warm back on fix) over jarring raw red boxes.
- **Reversible actions over modal nagging (Ian `2131657188225741128`)**: execute low-risk actions immediately and offer an inline Undo toast instead of interrupting with "Are you sure?".
- **AI-native interface vocabulary (Kubai `2132276886772269225` + Ian `2131657188225741128`)**:
  - Multi-line composer consolidating attachments and model switching; starter prompts on empty state; slash `/` commands in place.
  - Streaming text pacing: **word-by-word** for live conversational chat (matches reading speed); **sentence-by-sentence** for long summaries and short structured replies.
  - Collapsible reasoning trace ("Thought for 4s"), inline source citations linking to origin, step-by-step tool execution display, and inline diff (red strike / green insert).
- **Respect reduced motion**: every entrance, exit, and spring animation must degrade cleanly under `prefers-reduced-motion` / OS reduce-motion settings.

## 5. Anti-Over-Prescription Rule (Kubai `2131206608906834348`)

A design harness fails when it over-constrains aesthetic choices into a single house template. Enforce Sections 1–4 as the **floor**; let product domain, platform idioms, and the chosen Style Archetype drive palette, typography, and personality.
