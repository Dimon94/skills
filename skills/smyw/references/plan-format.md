# smyw `plan.json` and Incremental Patch Specification

`smyw` mounts live project pages via a same-origin reverse proxy: **Before = live project page (0 tokens)**, **After = live project page + minimal AI-authored incremental patch**.

## 1. Directory Structure

Place plan files under `.smyw/<feature>/` at the project root (already in `.gitignore`; never pollute product source):

```text
.smyw/<feature>/
  plan.json              # Plan manifest (pages, changes, flows, backend, open questions)
  patches/<page>.js      # Incremental After DOM / interaction patch (reuses project CSS classes)
  patches/<page>.css     # Optional: minimal extra styles only when the project lacks a matching class
```

## 2. `plan.json` Schema

```json
{
  "id": "risk-console-ai",
  "title": "Order Risk Review Console: AI Risk Attribution & Bulk Disposition",
  "summary": "Explain in 2–3 plain sentences what changed and why.",
  "stage": "prototype",
  "version": 1,
  "target": "http://localhost:3000",
  "pages": [
    {
      "id": "risk-orders",
      "name": "Order Review Queue",
      "path": "/risk/orders",
      "patch": "patches/risk-orders.js",
      "css": "patches/risk-orders.css",
      "viewport": 1400,
      "changes": [
        { "id": "chg-kpi", "type": "added", "title": "Add 4-card KPI bar", "note": "Reuse existing Statistic + Progress" },
        { "id": "chg-filter", "type": "modified", "title": "Upgrade filter bar with bulk block", "note": "Replaces legacy clear button" }
      ]
    }
  ],
  "flows": [
    {
      "id": "flow-1",
      "name": "AI-Assisted High-Risk Order Review",
      "change": "modified",
      "note": "Introduce AI pre-attribution to eliminate manual log lookup",
      "steps": [
        { "id": "s1", "actor": "system", "text": "Async AI attribution when risk score >= 85", "before": { "text": "Enqueue order when risk score >= 85" }, "fn": "RiskAttributionJob.precompute()", "change": "modified" },
        { "id": "s2", "actor": "user", "text": "Manually copy device fingerprint to log platform", "change": "removed" },
        { "id": "s3", "actor": "user", "text": "Inspect attribution and one-click fill reason", "page": "risk-orders", "target": "chg-ai", "change": "added" },
        { "id": "s4", "actor": "db", "text": "Update risk_orders and write device_blacklist", "before": { "text": "Update risk_orders.status only" }, "change": "modified" }
      ]
    }
  ],
  "backend": [
    {
      "id": "be-1",
      "name": "RiskAttributionService",
      "kind": "service",
      "change": "added",
      "note": "AI attribution and relation graph service",
      "items": [
        { "id": "b1", "kind": "api", "name": "GET /api/risk/orders/:id/ai-summary", "change": "added", "note": "Return precomputed attribution summary" }
      ]
    },
    {
      "id": "db-risk-orders",
      "name": "risk_orders (order risk table)",
      "kind": "model",
      "change": "modified",
      "items": [
        { "id": "f1", "kind": "field", "name": "status: ENUM('pending','blocked','approved','escalated')", "change": "modified", "before": { "name": "status: ENUM('pending','blocked','approved')" } },
        { "id": "f2", "kind": "field", "name": "ai_summary: TEXT", "change": "added", "note": "Precomputed AI attribution text" },
        { "id": "f3", "kind": "index", "name": "idx_risk_orders_status_score", "change": "added" }
      ]
    }
  ],
  "questions": [
    { "id": "q1", "q": "Require secondary verification when bulk-blocking > 20 orders?", "options": ["Confirmation modal only (Recommended)", "SMS verification code"] }
  ]
}
```

### Field Reference
- `id`: Stable plan ID (recommended so saved annotations and question selections survive `plan.json` updates).
- `target`: Local dev server URL (e.g., `http://localhost:3000`, `http://localhost:5173`) or local static directory path relative to `plan.json`. Overridable via CLI `--target`.
- `pages[]`:
  - **No UI changes**: Set to `[]` (requires at least one of `flows`, `backend`, or sibling `spec-draft.md`). The shell opens the Spec Contract tab by default when `spec-draft.md` exists and hides the UI Plan tab.
  - **Existing page modification**: Provide `path` (project route, e.g., `/risk/orders`) + `patch` (incremental JS patch) + optional `css`.
  - **Greenfield page**: Provide `html` (standalone HTML path relative to `plan.json`); the shell renders it in single-view interactive mode.
  - `changes[]`: Each `id` matches `__smyw.mark(el, id, type)` in the patch; clicking the sidebar entry or canvas pin highlights the element and opens the annotation drawer.
  - `panels[]` (optional; recommended for modals, drawers, popovers, and nested subpages): Expands progressively to the right of the After canvas, drawing connectors from the triggering element (`fromSelector` / `from`) to Before-vs-After comparison cards. Nest secondary/tertiary panels via `parent: "<panelId>"` (e.g., button 1 opens drawer → button 2 inside drawer opens confirmation modal). Common fields: `id`, `name`, `kind` (`modal | drawer | popover | subpage`), `change` (`added | modified | removed`), `from` (main-page change ID), `fromSelector` (trigger selector), `parent` (parent panel ID), `triggerLabel` (connector label), `width`, `afterAction` (supports `;`-chained steps like `"click:#p-open-graph;click:#d-graph-block-all"`), `extract` (isolated selector such as `"#d-graph .ant-drawer"`), and `beforeAction` / `beforeExtract` / `beforePath` (for Before comparison on modified overlays).
- `flows[]`: The Flow Changes view renders a **Before-vs-After multi-swimlane diagram**. `actor` supports `user | frontend | backend | db | external | system`; `before` gives pre-change text/actor/function; `fn` shows the linked API or method; `target` links to a page change `id` for jump-to-UI navigation.
- `backend[]`: The Backend & Data view splits entries into **Database Tables & Fields** (`kind: "model"`) and **Backend Services & APIs** (`kind: "service" | "api" | "job" | "config"`) with Before-vs-After diffs; child `items[].kind` supports `api | function | field | index | config`, and `modified` items may include `before`.
- `stage`: `prototype` (default) / `implementing` / `done`; increment `version` after each round of feedback edits.

## 3. Incremental Patch SDK: `window.__smyw`

`serve.mjs` injects `window.__smyw` into the After iframe. **Prefer reusing the project's existing CSS classes and component markup** (e.g., Ant Design `.ant-card` / `.ant-btn` / `.ant-tag`, Tailwind utilities, Element `.el-*`) instead of authoring custom CSS:

| API | Description |
|---|---|
| `__smyw.ready(selector, fn)` | Runs `fn` once the target node mounts (supports async React / Vue / Next.js SPAs) |
| `__smyw.el(html)` | Parses an HTML string into a DOM element |
| `__smyw.mark(el, id, type, title?)` | Applies `added` / `modified` / `removed` highlight box and clickable numbered pin mapped to `plan.json`'s `changes[].id` |
| `__smyw.insert(selector, pos, html, { id, type })` | Combines `ready + insertAdjacentElement + mark` (`pos`: `beforebegin` / `afterbegin` / `beforeend` / `afterend` / `replace`) |
| `__smyw.remove(selector, { id })` | Marks an element as removed (red dashed strike-through when highlights are on; hidden when off) |
| `__smyw.modal({ id?, title, width?, body, footer? })` | Creates a neutral theme-matched modal returning `{ mask, box, open, close }` |
| `__smyw.drawer({ id?, title, width?, body, footer? })` | Creates a neutral theme-matched drawer returning `{ mask, box, open, close }` |
| `__smyw.toast(msg)` | Shows a lightweight toast notification (for simulating submit actions) |

### Patch Best Practices
1. **Never redraw unchanged regions**: Keep sidebars, headers, and existing rows untouched; apply incremental DOM insertions/modifications only.
2. **Replace prose descriptions with real interactions**: Bind real `onclick` handlers for modals, drawers, dropdowns, accordions, and form links so the user can interact with them in the 1:1 preview.
3. **Keep patches idempotent and hot-reload safe**: Never edit project source files; saving `plan.json` or `patches/*.js` triggers flicker-free hot reload in ~140ms.

## 4. Direct Canvas Edit Ops: `smyw-edit@1`

When the user edits copy, adjusts layout, converts overlays, or relinks triggers directly on the canvas, their message includes structured JSON in `editsFile` (`format: "smyw-edit@1"`):

| `op` | Meaning & Application |
|---|---|
| `text` | Change copy on the target element (main page or inside a `panel`) from `from` → `to` |
| `style` | Adjust layout (`row/col/grid2/grid3`), width (`50%/100%`), or button style variant |
| `move` / `dup` / `hide` / `insert` | Reorder, duplicate, hide/remove, or insert a component block |
| `convert` | Convert the `target` block into a `modal` / `drawer`: replace with trigger button + overlay in the patch and register in `plan.json`'s `panels[]` |
| `relink` | Rebind a `panel` trigger to a new `fromSelector` (and optional `parent`): update patch click handlers and `panels[]` `fromSelector` / `afterAction` / `triggerLabel` |
| `planEdits` | Complete `flows` / `backend` arrays edited directly in the Flow Changes or Backend & Data tabs; merge straight into `plan.json` |
