# Platform Slice: Desktop (macOS / Windows / Electron · Tauri)

Load when the target app is a desktop client (native macOS/Windows or Electron/Tauri). Desktop users expect speed, precision pointer ergonomics, keyboard mastery, and high signal density.

## Platform Idioms

- **Window chrome & layout skeleton**:
  - Respect OS window controls (macOS traffic lights top-left vs. Windows caption buttons top-right) and native titlebar drag regions; never place clickable controls inside drag handles without `no-drag`.
  - Favor multi-pane workspace layouts (collapsible sidebar + main canvas + optional inspector/detail pane) with user-resizable splitters that persist across sessions.
- **Keyboard-first & Command Palette**:
  - Every frequent action has a deterministic shortcut (`⌘` on macOS, `Ctrl` on Windows/Linux) and is discoverable via a `⌘K` / `Ctrl+K` command palette or native menu bar.
  - Support full list/table keyboard navigation (`↑`/`↓`, `Enter`, `Esc`, `⌘A`, multi-select) with clear focus vs. selection states.
- **Pointer precision & hover intent**:
  - Support right-click context menus, hover tooltips with intent delay, safe-triangle submenus, and drag-and-drop with explicit drop indicators (Kubai `vibedesign.tips`).
  - Keep action toolbars and status bars spatially fixed—streaming output, progress bars, or background sync indicators never push buttons out from under the cursor (Kubai `2131985783229939940`).
- **Information Density**:
  - Default to `Compact Tool` (tighter padding, 13–14px UI chrome, tabular numerals, crisp 1px hairline dividers) rather than bloated mobile/marketing padding.
  - Surface live state (active branch, sync status, connection health) quietly in a status bar or header badge without modal interruptions.

## Anti-Patterns

- **Reject**:
  - Wrapping a mobile web layout in an Electron window (giant padding, bottom tab bars, missing keyboard shortcuts, no context menus).
  - Custom scrollbars or heavy drop-shadows that fight OS window compositing and dark/light appearance switching.
  - Modal confirmation popups for routine workspace actions where Undo (`⌘Z`) or non-blocking banners work better.
  - Blocking the main UI thread or shifting layout coordinates when background tasks update status.
