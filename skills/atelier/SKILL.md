---
name: atelier
description: 初始化与演进跨平台项目 DESIGN.md（Web / iOS / Android / Desktop），并在 UI 设计、原型构建与视觉评审时提供审美品味、反模式护栏与平台惯例参考。用于项目缺少 DESIGN.md、从 0 到 1 定视觉方向、UI 改版、多端品味校准或原型首稿评审。
---

# Atelier

Cross-platform design governance and `DESIGN.md` initialization skill. Keeps project **Design Intent** and **As-Built UI Baseline** inside one `DESIGN.md` without drift, enforces a universal **Craft Floor**, and loads platform-specific idioms on demand.

## Modes

Choose one entry branch before acting:

- **Mode A — Initialize / Reshape `DESIGN.md`**: target project has no `DESIGN.md`, is starting 0→1 UI work, or is intentionally changing visual direction.
- **Mode B — UI Design, Prototyping & Critique**: project already has `DESIGN.md` and you are designing a screen, building `prototype` variants, or auditing UI quality.

## Mode A: Initialize or Reshape `DESIGN.md`

1. **Detect repo shape & baseline**:
   - Single-app repo → root `DESIGN.md`. Multi-app Monorepo → `<app-dir>/DESIGN.md` indexed in root `AGENTS.md` via `设计基线：repo://<app-dir>/DESIGN.md` (share brand personality & semantic palette; override **Platform-Idiomatic Adaptation** per app).
   - **Brownfield** (existing UI source): scan real directories, token files, and routes first; never invent a new design system that breaks existing screens unless the user explicitly asked for a redesign.
   - **Greenfield** (no UI source yet): keep the three As-Built managed sections as valid placeholders with zero fake file paths.
   - Done when: target `DESIGN.md` path, mode (greenfield vs. brownfield), and target platform(s) are confirmed.

2. **Reference Decomposition (before writing a single token)**:
   - Read [references/archetypes-and-cases.md](references/archetypes-and-cases.md).
   - Never copy a screenshot verbatim. Decompose any reference into: (a) core mechanism that makes it work, (b) flaws or demo-only ornaments to reject, (c) fit with this product's real content and user moment.
   - Separate **style reference** (material, rhythm, layout grammar) from **quality reference** (execution fidelity).
   - Replace vague adjectives ("premium", "clean", "airy") with **Feeling → Visual Scene → Concrete Treatment** plus a one-sentence usage moment.
   - Done when: direction is concrete enough that two engineers would produce the same visual family.

3. **Lock Craft Floor, Archetype, Density & Platform Slice**:
   - Apply [references/craft-floor.md](references/craft-floor.md) by default (non-negotiable floor; never turn personal style preferences into mandatory rules).
   - Load ONLY the target platform file(s):
     - Web → [references/platforms/web.md](references/platforms/web.md)
     - iOS → [references/platforms/ios.md](references/platforms/ios.md)
     - Android → [references/platforms/android.md](references/platforms/android.md)
     - Desktop → [references/platforms/desktop.md](references/platforms/desktop.md)
   - Select one **Style Archetype**, one **Information Density** mode (`Compact Tool` / `Balanced App` / `Editorial Breathing`), and platform-agnostic **Multi-Tier Design Tokens** (Primitive → Semantic roles).
   - Done when: every axis has one explicit choice and explicit exclusions ("what we reject").

4. **Write Dual-Zone `DESIGN.md` & Pass Mechanical Gate**:
   - Follow [references/design-md-template.md](references/design-md-template.md).
   - Keep `spec-preview`'s three managed headings (`UI 技术栈与源码坐标`, `Design Tokens`, `页面与路由清单`) strictly factual; place all normative rules under `Design Intent` and `视觉与交互约束` so `spec-preview refresh-design` preserves them byte-for-byte.
   - Reference real repo files with `repo://...`; never write fictional file paths anywhere in `DESIGN.md`.
   - Run `spec-preview` zero-dangling-reference verification (`node <spec-preview>/spec-preview.mjs refresh-design` on existing files, or `init-design` first if absent) and confirm exit code 0.
   - Done when: `DESIGN.md` is written and passes zero-dangling-reference verification.

5. **0→1 First-Draft Loop (when prototyping the first screen)**:
   - Hand off to [prototype/UI.md](../prototype/UI.md) to build 3 structurally distinct variants on the same real data, then run the 5-step critique loop in [references/archetypes-and-cases.md](references/archetypes-and-cases.md) (blind test → break card boxes → 200% zoom self-audit → pull-back holistic check).
   - If the foundation fails the blind test or feels templated, rebuild the layout from scratch instead of patching 20 rounds.

## Mode B: UI Design, Prototyping & Critique Reference

1. **Read project `DESIGN.md` first**: treat its **Design Intent** and **As-Built UI Baseline** as the primary constraint. If `DESIGN.md` is missing on a non-trivial UI task, run Mode A first.
2. **Load only matching slices**: open [references/craft-floor.md](references/craft-floor.md) and the single matching file under `references/platforms/`.
3. **Run Pre-Delivery Critique**:
   - **Action-zone stability**: dynamic loading/progress may expand or contract; interactive action controls keep stable coordinates (zero Layout Shift).
   - **Hierarchy & focal point**: one primary action per viewport; one focal hero (never two competing realistic centerpieces); kill decorative micro-copy in corners.
   - **Material restraint**: apply expressive surfaces (glass, elevation, tint) only to interactive or focal elements so contrast reads cleanly against quiet matte surfaces.
   - **Parameterize when stuck**: when a motion curve, streaming reveal, or material feel is hard to tune verbally, build a tiny scratch GUI with sliders to dial exact parameters before locking them into code.
4. **Delegate pixel-level execution (zero duplication)**:
   - Surface radii, layered shadows, optical alignment, icon stroke/state → `better-ui`
   - OKLCH ramps, semantic color mapping, measured WCAG contrast → `better-colors`
   - Grouping, responsive breakpoints, RTL mirroring → `better-layout`
   - Type scales, line length, truncation, tabular numbers → `better-typography`
   - Keyboard flows, focus rings, ARIA, screen readers, reduced motion → `better-accessibility`
   - Labels, empty states, error copy, confirmations → `better-writing`
   - Cross-discipline UI audit → `better-interface`
   - Distinctive web visual direction on open editorial/marketing briefs → `frontend-design`
   - Multi-variant structural exploration & annotation → [prototype](../prototype/SKILL.md) + [smyw](../smyw/SKILL.md)

Done when: UI changes align with `DESIGN.md`, pass the Craft Floor critique with zero P0/P1 visual or interaction regressions, and leave `spec-preview` baseline checks green.
