# Reference Decomposition, 5-Step First-Draft Workflow & Case Index

Use this reference during **Mode A (Initialize / Reshape `DESIGN.md`)** and **0→1 First-Draft Prototyping**.

## 1. Five-Step First-Draft Workflow (Ian `2131337752050639230`)

A weak first draft cannot be rescued by 20 rounds of shadow and color tweaks. Establish the foundation before scaling to additional screens.

1. **Decompose the Reference Before Designing**
   - Inspect the reference interactively; extract *why* it works (the structural/material mechanism) and what flaws or demo-only ornaments to strip out.
   - Example: Liquid Glass holds up only when (a) rich light/color/scale exists beneath the glass to refract, and (b) controls invite direct dragging/sliding. Without both, glass turns into blurry plastic.
   - Separate **style reference** (mechanics & material) from **quality reference** (1–2 high-craft screens setting the execution bar).
   - Ground adjectives via **Feeling → Visual Scene → Concrete Treatment** + a one-sentence usage moment.
2. **Explore 3 Structurally Distinct Variants & Run the Blind Test**
   - Keep the first pass focused on layout skeleton, focal hero, and material intent; defer micro-token obsession so the structure stays fluid.
   - Render 3 variants side-by-side using identical realistic domain data (via `prototype/UI.md`).
   - **Blind Test**: hide variant names—can you tell A, B, and C apart solely by layout skeleton and focal hierarchy? If only the hero image changed while the lower half shares the same controls, reject and rebuild from scratch.
3. **Break Default Card Boxes & Ground Every Element**
   - Strip unnecessary rounded container frames and nested card stacks so the hero and controls emerge naturally from the product world (colors and metaphors traceable to the domain).
   - Keep one focal hero per screen; trim dead whitespace and remove illegible decorative micro-copy in corners.
   - When generating imagery/visuals, compose clean negative space where overlaid controls will sit.
4. **200% Zoom Self-Audit → Targeted Critique → Benchmark Alignment**
   - Inspect cropped regions at 200% zoom first to catch plastic white halos, misaligned icons, and inconsistent blur.
   - Critique with concrete defects (where an edge washes out, where spacing crowds, where alignment slips)—never vague prompts like "make it more premium".
   - Polish Variant A to target fidelity first, then align B and C to A's craft bar. Always bound local fixes: *"modify only the marked region; leave approved areas untouched."*
   - When a visual or motion detail resists verbal tuning, apply **Kubai's Parameterize-to-GUI trick** (`2132276886772269225` / Ian `2132285877196116026`): expose its parameters as live sliders in a scratch playground, dial by eye, then freeze the winning values.
5. **Pull-Back Holistic Check & Scale Selection**
   - Place all variants side-by-side on one canvas and step back to check canvas temperature harmony, bottom-of-screen visual weight balance, light-edge separation, and copy/number consistency.
   - Pick the variant with the **strongest foundation for multi-screen expansion**, not the flashiest single shot.

## 2. Composable Style Archetypes (Choose One & Subtract)

Pick one starting archetype that fits the product domain, then adapt to the target platform. Never mix incompatible archetypes on one screen.

| Archetype | Best For | Visual Mechanics | Explicit Guardrail |
| --- | --- | --- | --- |
| **Quiet Utility** | Dev tools, Linear-like SaaS, desktop workspaces | Crisp neutral surfaces, hairline structural borders, high signal-to-noise, keyboard-first affordances | Avoid decorative gradients, oversized marketing padding, or noisy card shadows |
| **Editorial Precision** | Content platforms, docs, publishing, financial/data briefs | Strong typographic hierarchy, disciplined grid & line length, generous whitespace, restrained accent | Avoid SaaS card walls, all-caps eyebrow clutter, or gratuitous motion |
| **Tactile Material / Glass** | Consumer mobile apps, media/IoT controllers, spatial tools | Light/refraction or subtle physical elevation reserved for interactive controls over quiet matte canvases | Never frost the entire screen; ensure real underlying color/depth and WCAG contrast |
| **Expressive Brand / Consumer** | Lifestyle, creative tools, social/community products | Domain-rooted palette, memorable hero moment, playful yet tight micro-interactions | Spend boldness in one place; keep navigation and core actions calm and predictable |

## 3. Curated Case & Principle Index (Verified Primary Provenance)

| Source | Concrete Insight / Case | Where It Applies |
| --- | --- | --- |
| Kubai (`2131985783229939940`) | Only progress/changing content resizes; action zones keep fixed coordinates | All platforms — Craft Floor |
| Kubai (`2132276886772269225`) | Parameterize hard-to-describe effects into a slider GUI; word-by-word vs sentence-by-sentence AI streaming | AI UX & scratch prototyping |
| Kubai (`2131935123679613357`) | Horizontal scroll keeps sibling tooltip visible and tracks scroll direction | Web / Desktop carousels & lists |
| Kubai (`2131206608906834348`) | Design harnesses easily over-correct; constrain floor, not creative voice | `DESIGN.md` governance |
| Kubai (`2132012770208235632`) | LEGO "Build Together": 1–2 clear pieces/steps per page with focused visual cue | Onboarding & step-by-step UX |
| Kubai (`vibedesign.tips` 30 tips) | UI continuity, concentric radii, CJK+Latin CSS, safe-triangle menus, mobile-native web feel, empty/loading/overlay selection | Cross-platform Craft Floor |
| Ian (`2131337752050639230`) | 5-step 0→1 workflow: Reference Decomposition, Blind Test, Single Focal Hero, 200% Zoom, Holistic Pull-Back | Mode A + `prototype/UI.md` |
| Ian (`2131657188225741128`) | 9 AI-native UI patterns (multi-line composer, streaming, collapsible thinking, citations, `/`, inline diff, undoable toast, starter prompts, tool steps) | AI product interfaces |
| Ian (`2131954397823570304`) | Stage-spotlight form focus & error transitions instead of flat red borders | Forms & validation states |
| Ian (`2132291204624846964`) | Relative timestamps by default, exact timestamp on hover/tap | Feeds, logs, messaging |
| Ian (`denotes.dev`) | 4 AI-slop defects (no focus, hollow copy, excess chrome, inconsistent details) + 3 human priority calls | Pre-delivery Design Critique |
