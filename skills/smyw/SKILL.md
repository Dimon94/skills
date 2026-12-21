---
name: smyw
description: "在写代码前，通过同源反向代理直映真实项目页面并叠加最小增量 Patch，让用户直观对比改动前后、滑块擦除、点选元素批注、复制评审反馈和确认方案。触发场景：改界面/加功能/做新需求前先看效果、需要用户确认原型/改版方案、\"先给我看看方案\"、\"先出个原型\"、\"不要直接写代码\"、\"show me\"、\"smyw\"。"
metadata:
  version: "0.3.0"
---

# smyw — Three-Adapter Zero-Ceremony Visual & Decision Review Shell

`smyw` hosts three zero-ceremony human visual/decision review sources sharing the same point-and-annotate UI, Markdown audit export, and confirmation workflow (plus a standalone manual `plan.json` reverse-proxy mode outside MMF delivery gates):

1. **UI Prototype (`prototype` adapter)**: Mounts a `prototype/UI.md` scratch directory or HTML file (expanding `<script type="application/json" id="smyw-views">` views, `?variant=` structural variants, and multi-HTML files onto side-by-side canvas artboards), supports DOM point-and-annotate, auto-increments version on HTML content changes (or honors `<meta name="smyw-version" content="N">`), and automatically freezes `.live-inbox/visual-baseline-v<N>.json` upon plan confirmation.
2. **`tla` Statecharts & Decision Tables (`statechart` adapter)**: Mounts a `tla` chart directory (`chart.mmd`, `report.md`; `report.md` wins over `chart.html` in auto-detect) plus optional `decision-table.md` (or a standalone `.mmd` file), projecting Violation Overlays (`breaks` / `mayBreak` / `repeats`), Counterexample Traces, and row-level Decision Table annotations.
3. **Morning Decision Audit (`audit` adapter)**: Mounts `decisions.tsv` (and optional `Attention.md`), rendering `Attention` exception digests and expandable per-row evidence pointers (read-only within the same directory), with row-level annotation and export.
4. **Standalone Same-Origin Reverse Proxy (`plan` adapter, manual only)**: Given a `plan.json`, overlays live-page incremental patches for ad-hoc UI reviews outside the MMF delivery gate.

Do not send non-visual artifacts (pure CLI tools, backend scripts, benchmarks) to `smyw`.

## Zero-Ceremony Mount Commands

```bash
# Auto-detect input type (or pass --adapter prototype|statechart|audit|plan)
node <skill_dir>/scripts/serve.mjs <prototype-dir|statechart-dir|decisions.tsv|plan.json> --check
node <skill_dir>/scripts/serve.mjs <prototype-dir|statechart-dir|decisions.tsv|plan.json> --daemon --open
```

`--daemon` reuses a running server only when its `codeVersion` matches the smyw code on disk; after an smyw upgrade the next `--daemon` call replaces the stale process on the same port, so open review URLs stay valid. Approval files carry a `smyw-binding` digest of the reviewed bytes (format owned by `scripts/approval.mjs`); files without one, or bound to other bytes, read as unapproved and the page asks the user to confirm again.

## Visual Delivery in Chat (Close-Up Crops)

Every `smyw` delivery includes **close-up crops** embedded inline in the chat reply alongside the live review URL:

1. **Frame one key region or state per shot**: Capture each primary section, key component, changed area, and interactive `panels[]` overlay/state individually using element-level or tight viewport captures at legible 1:1 scale (render pure SUT with `[data-smyw-chrome]` hidden). Deliver multiple labeled close-up crops rather than a single full-page or zoomed-out canvas screenshot.
2. **Store outside the repo and embed inline**: Save PNGs to a scratch/temp path outside the project tree, then embed every crop directly in the reply (Markdown `![<region or state>](/abs/path/to/crop.png)`, or the host's file-send tool) captioned with what it shows.
3. **Fail explicitly when capture is unavailable**: If no headless browser or screenshot tool exists in the environment, state that plainly instead of omitting the crops silently.

Done when: every key section, changed area, and declared panel/state of the prototype has its own legible **close-up crop** embedded inline in the chat reply alongside the live review URL (or the missing capture capability is explicitly reported).

## Interactive Prototype Views and Controls

In `prototype` mode, keep **Canvas vs. Controls Separation**: the design canvas renders only the pure product UI (SUT) and real **Wireflow** triggers, while stress tests, accessibility toggles, and lifecycle drills (**Preview Chrome** / **Fixture State**) move out of the artboard into `smyw`'s host Controls bar.

1. **Isolate Preview Chrome**: Wrap any standalone debug/stress-test/simulation bar in `data-smyw-chrome`. It stays visible when opening the HTML directly, and `smyw` automatically hides `[data-smyw-chrome]` inside the design canvas.
2. **Expose Fixture States & Play Actions via `smyw-controls`**: Declare `<script type="application/json" id="smyw-controls">` so `smyw` renders a host Controls bar above the canvas (`select`, `toggle`, `action`):

```html
<script type="application/json" id="smyw-controls">
[
  { "id": "preset", "label": "规模压测", "kind": "select", "param": "preset", "default": "12",
    "options": [{ "value": "5", "label": "5 Bots" }, { "value": "12", "label": "12 Bots" }, { "value": "20", "label": "20 Bots" }] },
  { "id": "reduced", "label": "降级动效", "kind": "toggle", "param": "reduced", "onValue": "1", "offValue": "0", "default": "0" },
  { "id": "quiet-finish", "label": "Quiet Run 静默收回", "kind": "action", "action": "click:#btn-quiet-finish" }
]
</script>
```

3. **Model Real Wireflows via `smyw-views`**: Keep primary screens at top level (vertical stack) and branch every real-control-triggered overlay (`modal` / `drawer` / `popover`), expanded view, or subpage to the right under `panels[]`:

```html
<script type="application/json" id="smyw-views">
[
  {
    "id": "main",
    "name": "主工作台默认态 (12 Bots)",
    "query": "preset=12",
    "viewport": 960,
    "changes": [
      { "id": "chg-dock", "type": "added", "title": "左动右叠分栏 Dock" }
    ],
    "panels": [
      {
        "id": "roster",
        "name": "Bot 名册搜索弹层",
        "kind": "popover",
        "fromSelector": "#btn-open-roster",
        "triggerLabel": "点击 Open Roster / +N",
        "query": "preset=12&roster=open",
        "extract": "#roster",
        "width": 360
      },
      {
        "id": "roster-running",
        "name": "名册 · Running 筛选",
        "kind": "state",
        "parent": "roster",
        "fromSelector": "[data-rfilter='running']",
        "triggerLabel": "切 Running Tab",
        "query": "preset=12&roster=open&rfilter=running",
        "extract": "#roster",
        "width": 360
      }
    ]
  }
]
</script>
```

- **Fail-close `--check` gates**:
  - `panels[].fromSelector` pointing inside `[data-smyw-chrome]` fails closed—Wireflow connects real product controls (SUT) only; move stress-test/drill controls into `smyw-controls`.
  - Single-artboard HTML containing hidden overlays (`role="dialog"`, `<dialog>`, or hidden `.modal`/`.drawer`/`.popover`/`.roster`) or un-exposed multi-state switchers fails unless expanded via `smyw-views` / `smyw-controls` or opted out via `<meta name="smyw-single-view" content="true">`.
  - Flat-dumping `>= 4` non-variant top-level views with `0` `panels[]`, missing `fromSelector`/`triggerLabel`/`afterAction`-or-`query`, dangling/cyclic `parent`, or `param`/`query` without reading `URLSearchParams`/`location.search` all fail closed.
- Done when: `--check` exits `0`, the canvas shows pure product design with labeled Wireflow connectors, stress-test/drill controls run from the `smyw` host Controls bar, and **close-up crops** are delivered in chat per `Visual Delivery in Chat (Close-Up Crops)`.

## Same-Origin Reverse Proxy Workflow (`plan` Compatibility Mode)

1. **Align with project goals, architecture, and existing page structure**:
   - Review project goals (repo instructions, `GLOSSARY.md`, relevant accepted ADRs, and source code) and read `codebase-design/SKILL.md` in the runtime directory to identify deep Modules, narrow Interfaces, real Seams, and state ownership; when working from a Spec, reuse its Implementation Decisions directly.
   - Locate the target page's source and local dev server URL (e.g., `http://localhost:3000/risk/orders`; if not running, confirm the port with the user, or use a standalone `html` page for greenfield features).
   - Record reusable DOM selectors/IDs and framework CSS classes from the existing page (e.g., `.ant-card`, `.el-button`, Tailwind utilities)—**do not read the entire design-system CSS**.
2. **Author the plan manifest and minimal incremental patch** (format in [references/plan-format.md](references/plan-format.md)):
   - Write under `.smyw/<feature>/` at the project root:
     - `plan.json` (`title`, `summary`, `target`, `pages`, `flows`, `backend`, `questions`; set `pages` to `[]` when there are no UI changes—the shell defaults to the Spec Contract tab and hides the UI Plan tab).
     - `patches/<page>.js` (only when UI changes exist; use the injected `window.__smyw` SDK for incremental additions/edits/removals and modal/drawer interactions, aligning numbered pins with `__smyw.mark(el, id, type)`; if the target project lacks overlay styles, use `__smyw.modal()` / `__smyw.drawer()` for neutral theme-matched containers).
   - Map `pages`, `flows`, and `backend` in `plan.json` to the `codebase-design` architecture from step 1: route interactions and state transitions through public Seams, organize `backend` by deep Modules, narrow Interfaces, and state owners, and document goal-aligned architectural trade-offs in `note`.
   - Validate with zero errors before serving (`--check` verifies that CSS classes used in patches/new pages exist in the project's stylesheets and enforces `Wireflow` integrity—no dangling or cyclic `panels[]` triggers/parents, valid `flows[]` targets, and mandatory wireflows for multi-page/overlay plans):
     ```bash
     node <skill_dir>/scripts/serve.mjs .smyw/<feature>/plan.json --check
     ```
3. **Start the live reverse-proxy review server** (background daemon detached from the current process group; idempotent on repeat calls):
   ```bash
   node <skill_dir>/scripts/serve.mjs .smyw/<feature>/plan.json --target http://localhost:3000 --daemon --open
   ```
   - Done when: the command exits `0` and prints a live-probed review URL `http://127.0.0.1:<port>/__smyw/`; send that URL with **close-up crops** in chat per `Visual Delivery in Chat (Close-Up Crops)`.
4. **Handle current-version feedback**:
   - Ask the user to click "Copy Markdown" in Feedback & Decisions and paste it back into the session (or download and send `.md`). Exports include current-version annotations and structured canvas edits (`smyw-edit@1`).
   - Apply feedback by updating `patches/<page>.js` and `plan.json`, incrementing `version`, and re-running `--check`. The page hot-reloads while preserving per-version annotations. Answer same-version questions directly in chat.
   - For in-page chat, launch with `--driver queue` and use `bridge.mjs wait --brief` / `bridge.mjs reply` (or `--driver claude` for direct Claude integration).
5. **Confirm, implement, and close out**:
   - Ask the user to confirm the plan in Feedback & Decisions. Read `.live-inbox/approved-v<N>.md` for the current version, stop the proxy via `node <skill_dir>/scripts/bridge.mjs stop .smyw/<feature>/plan.json`, then implement the confirmed plan in project source code. In in-page chat mode, confirmation lives in the right-hand Agent panel.

## Principles

- **Review UI and architecture together**: Previews validate UI and code architecture side by side; `pages`, `flows`, and `backend` must align with `codebase-design` deep Modules, narrow Interfaces, and Seams.
- **Never pollute project source**: During review, all changes live strictly under `.smyw/<feature>/patches/`; never touch product code.
- **Reuse existing UI along the shortest path**: Inherit existing DOM and framework class names and write only incremental deltas; unchanged regions cost 0 tokens.
- **No static mock copy for interactive flows**: Bind real click handlers in patches for modals, drawers, accordions, and form interactions so the user can test them directly in the interactive After view.
