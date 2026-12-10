---
name: brand-logo
description: Design and ship product logos, app icons, paired monochrome symbols, and matching UI illustrations from a Brand Brief or repository context. Composes a Primary Form (Corner IP, Graphic Glyph, or Minimal Object) with an optional Surface Overlay (Flat, Liquid Glass, or Tactile Craft), then runs multi-size export and visual QA.
---

# Brand Logo

Turn a **Brand Brief** (from `$new-project-from-idea` or repo context) into a distinctive, small-size-readable product mark and production icon set.

## 1. Read Brand Context

Start read-only without a questionnaire when context exists:
- Consume the upstream **Brand Brief** (`Identity`, `Recommended Style`, `Visual Anchor`, `Palette & Small-Size Check`) when supplied.
- Otherwise scan `README.md`, `GLOSSARY.md`, design tokens/palettes, existing icons, and icon rendering code.
- Ask one consolidated round of at most three questions (what it does, who it serves, desired mood/palette) only when context is genuinely missing.

## 2. Compose Primary Form × Surface Overlay

Styles have primary/secondary hierarchy and compose along two orthogonal axes (maximum **1 Primary Form + 1 Surface Overlay** to preserve small-size legibility):

- **Primary Form** (owns silhouette, framing, and IP recognition):
  - **Graphic Glyph** ([references/style-graphic-glyph.md](references/style-graphic-glyph.md)): bold silhouette + negative-space symbolic pun (`16×16` mastery).
  - **Corner IP** ([references/style-corner-ip.md](references/style-corner-ip.md)): rounded cute character emerging from lower-left/right (`85–95%`, `32×32` mastery).
  - **Minimal Object**: single concrete geometric or tool subject centered with safe margin (paired with Liquid Glass or Tactile Craft).
- **Surface Overlay** (owns material, optical depth, and monochrome translation):
  - **Flat**: pure two- or three-color graphic finish (default for pure Graphic Glyph or Corner IP).
  - **Liquid Glass** ([references/style-liquid-glass.md](references/style-liquid-glass.md)): atmospheric gradient + `1–2` translucent refracting arcs + 1:1 monochrome negative-space SF Symbol check. Composes cleanly over **Graphic Glyph** (e.g. crisp IP silhouette + sweeping glass ring) or **Minimal Object**.
  - **Tactile Craft** ([references/style-tactile-craft.md](references/style-tactile-craft.md)): disciplined studio lighting and physical hardware materials.

**Default routing by brand positioning** (load only the referenced files used in the batch):

| Brand Positioning | Primary Composition | Contrast Composition |
| --- | --- | --- |
| Consumer / IP-Led (incl. Animal-IP) | `Corner IP` + `Flat` | `Graphic Glyph` + `Liquid Glass` |
| Indie Utility / Apple-Ecosystem SaaS | `Minimal Object` + `Liquid Glass` | `Graphic Glyph` + `Liquid Glass` or `Tactile Craft` |
| Developer / Open-Source / CLI | `Graphic Glyph` + `Flat` | `Graphic Glyph` + `Liquid Glass` |
| B2B / Domain-Trust / Hardware-Feel | `Minimal Object` + `Liquid Glass` | `Minimal Object` + `Tactile Craft` |

**Composition precedence** (when Form and Overlay rules intersect):
1. Silhouette simplicity, framing, and facial/symbolic eye rules follow **Primary Form**.
2. Lighting, refraction, specular rims, and material finish follow **Surface Overlay**.
3. Whenever **Liquid Glass** is present as the overlay, use its `16:9` dual-card exploration format (left icon, right 1:1 monochrome SF Symbol) to verify negative-space parity.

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
