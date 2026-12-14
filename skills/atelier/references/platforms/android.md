# Platform Slice: Android (Material 3 / Jetpack Compose & Native / Cross-Platform Android)

Load when the target app ships on Android phones, foldables, or tablets. Ground decisions in Material 3 (M3) ergonomics and Android system navigation contracts.

## Platform Idioms

- **Navigation & Predictive Back**:
  - Use Bottom Navigation Bar (3–5 destinations) on compact phones, Navigation Rail on medium widths / foldables, and Navigation Drawer on expanded tablets (Window Size Classes).
  - Support **Predictive Back** gesture cleanly across every screen, sheet, and nested flow; never hijack system back with unexpected exits.
- **Edge-to-Edge & insets**: render content edge-to-edge behind transparent status and gesture navigation bars, padding interactive content with system window insets (`statusBarsPadding` / `navigationBarsPadding` / `imePadding`).
- **Touch targets & feedback**: enforce minimum `48×48dp` interactive touch targets (8dp+ spacing between adjacent targets); use native Ripple / state-layer overlays for pressed, focused, and dragged states.
- **Color roles & Dynamic Color**: map semantic surfaces through M3 tonal roles (`surface`, `surfaceContainerLow/High`, `primary`, `onPrimary`, `outlineVariant`) rather than raw hex shadows; decide explicitly in `DESIGN.md` whether the app adopts OS Dynamic Color (Material You) or locks a brand palette.
- **Shapes & Elevation**: express elevation through tonal surface shifts first and subtle shadow second; use consistent M3 corner-radius families and respect concentric nesting on cards, chips, sheets, and FABs.
- **Typography**: default to Roboto / system sans (with Noto Sans CJK) or an explicit brand font; honor `sp` font scaling and `fontScale` accessibility settings without clipping buttons or tabs.

## Density & Anti-Patterns

- **Density**: default `Balanced App`, adapting cleanly across Compact (<600dp), Medium (600–840dp), and Expanded (>840dp) window classes.
- **Reject**:
  - iOS-only visual chrome (fake Cupertino segmented controls or iOS action sheets) on Android unless the brand explicitly mandates a custom cross-platform widget.
  - Multiple competing FABs on the same screen (at most one primary FAB per view).
  - Hardcoded status-bar heights or unpadded bottom buttons colliding with the 3-button or gesture nav bar.
