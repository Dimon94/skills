---
name: brand-logo
description: Design and ship product logos, app icons, paired monochrome symbols, and matching UI illustrations from a Brand Brief or repository context. Routes brand positioning into four visual systems—Corner IP, Liquid Glass, Graphic Glyph, and Tactile Craft—then runs multi-size export and visual QA.
---

# Brand Logo

Turn a **Brand Brief** (from `$new-project-from-idea` or repo context) into a distinctive, small-size-readable product mark and production icon set.

## 1. Read Brand Context

Start read-only without a questionnaire when context exists:
- Consume the upstream **Brand Brief** (`Identity`, `Core Subject`, `Glass Gesture` / metaphor, `Palette`, preset) when supplied.
- Otherwise scan `README.md`, `GLOSSARY.md`, design tokens/palettes, existing icons, and icon rendering code.
- Ask one consolidated round of at most three questions (what it does, who it serves, desired mood/palette) only when context is genuinely missing.

## 2. Route Visual Style

Select one **primary style** and one **contrast style** aligned with the brand positioning, then load **only** the matching style reference(s):

| Brand Positioning | Primary Style | Contrast Style | Reference |
| --- | --- | --- | --- |
| Consumer / IP-Led (incl. Animal-IP) | **Corner IP** | **Graphic Glyph** | [references/style-corner-ip.md](references/style-corner-ip.md) |
| Indie Utility / Apple-Ecosystem SaaS | **Liquid Glass** | **Tactile Craft** | [references/style-liquid-glass.md](references/style-liquid-glass.md) |
| Developer / Open-Source / CLI | **Graphic Glyph** | **Liquid Glass** | [references/style-graphic-glyph.md](references/style-graphic-glyph.md) |
| B2B / Domain-Trust / Hardware-Feel | **Liquid Glass** or **Graphic Glyph** | **Tactile Craft** | [references/style-tactile-craft.md](references/style-tactile-craft.md) |

Require a top-tier image generation model (e.g. GPT Image 2, Nano Banana Pro/2, Seedance 5.0 Pro) for raster exploration; if none is available, ask the user to enable one or supply credentials rather than silently degrading to crude SVG.

## 3. Explore Before Touching Repository Assets

- Follow the selected style reference's exploration format, silhouette rules, and prompt skeleton.
- Save all candidate images into the conversation scratch/artifact directory; leave repository assets untouched during exploration.
- Parallelize independent candidate generations when subagents (such as `image-generator`) are available.
- Iterate by directed reference-image edits until silhouette, tension, and palette are locked.

## 4. Production Master and Engineering Handoff

Once the user locks one direction, generate standalone production assets (never crop low-res thumbnails from preview cards):

1. **1:1 Full-Bleed Master**: generate an edge-to-edge 1:1 square high-resolution master artwork with generous safe margin (`~64–68%` focal width for centered marks, or style-specified corner emergence for Corner IP).
2. **Programmatic Masking & Export**:
   - Apply programmatic continuous-corner (squircle) alpha masking only where the target platform requires it; never synthesize artificial outer white highlight borders (`MinFilter`/`GaussianBlur`).
   - Save master artwork (e.g. `design/logo/<slug>-logo.png`, `1024×1024` RGBA) and downsample via `LANCZOS` to target platform sets (`AppIcon.appiconset` `16×16`–`512×512@2x`, web favicons, or `@1x`/`@2x` `.imageset`).
3. **Dual-Surface Visual QA**: composite the final icon (and any companion illustrations) onto dark and light/brand surfaces and inspect the image directly to verify zero white matte fringe, zero blur, zero clipping, and `16×16`/`32×32` readability.
4. **Docs & Build Verification**:
   - Update stale visual descriptions in `README.md` / `GLOSSARY.md`.
   - For Apple targets, compile `Assets.xcassets` with `xcrun actool` and require 0 warnings and 0 errors (use `arch -arm64` on Apple Silicon if shell runs under Rosetta).

## Completion Criterion

Style selection matches the Brand Brief, exploration stays outside repo assets until approved, production masters pass dual-surface visual QA and platform asset compilation, and repo visual docs reflect the shipped mark.
