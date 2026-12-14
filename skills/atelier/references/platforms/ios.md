# Platform Slice: iOS (HIG / Native SwiftUI & UIKit / Cross-Platform iOS)

Load when the target app ships on iOS / iPadOS. Ground decisions in Apple Human Interface Guidelines (HIG) and physical touch ergonomics.

## Platform Idioms

- **Navigation hierarchy**: top-level destinations live in a bottom Tab Bar (≤5 items, reachable by thumb); drill-down flows use a Navigation Stack with native interactive edge-swipe back; secondary tasks open in Sheets with explicit detents (`.medium` / `.large`) and drag indicators.
- **Safe Areas & ergonomics**: respect Dynamic Island / status bar top inset and Home Indicator bottom inset; place primary actions in the lower thumb zone; enforce minimum `44×44pt` hit targets even when the visible glyph is smaller.
- **Typography & Dynamic Type**: default to SF Pro / SF Compact / SF Mono (with PingFang SC for CJK) unless brand voice requires a deliberate display face; honor Dynamic Type scaling so text never clips or overlaps at larger accessibility sizes.
- **Materials & Liquid Glass restraint (Ian `2131337752050639230` + Kubai `vibedesign.tips`)**:
  - Translucent / Liquid Glass chrome works only on interactive navigation bars, floating pills, sliders, and controls floating over rich visual content or gradients.
  - Keep primary reading and data surfaces clean, opaque, or softly matte so glass controls create real material contrast rather than foggy noise.
  - Provide crisp specular/luminous hairline separation on light mode so bright controls never melt into a warm-white canvas.
- **Haptics & physics**: pair meaningful state boundaries (toggle commit, detent snap, destructive confirmation, long-press completion) with subtle native haptics; spring transitions feel interruptible and velocity-preserving.

## Density & Anti-Patterns

- **Density**: default `Balanced App`; never port desktop multi-column tables or hover-dependent menus onto phone viewports.
- **Reject**:
  - Android-style floating action buttons (FAB) when a native top-right toolbar action or bottom bar fits better.
  - Custom back arrows that break interactive swipe-from-left-edge navigation.
  - Blocking alert dialogs for low-risk actions where an inline confirmation or Undo banner suffices.
  - Text-only `+`/`-` characters instead of SF Symbols / optically aligned vector icons.
