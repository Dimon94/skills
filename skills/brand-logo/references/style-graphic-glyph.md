# Style: Graphic Glyph

Best for Developer / Open-Source tools, CLI products, and high-distinctiveness IP silhouettes that need instant `16×16` favicon, monochrome, and dark/light parity (e.g. a bold two-tone animal silhouette embedding a symbolic negative-space cue like `>-`).

## Visual Rules

1. **Two-Tone Figure–Ground Clarity**: exactly two high-contrast semantic colors (e.g. warm cream `#F7F4EC` + deep charcoal `#2C3038`, or brand primary + neutral). Zero gradients, zero drop shadows, zero fine strokes.
2. **Gestalt / Visual Pun**: combine one unmistakable macro silhouette (`Core Subject`—animal, tool, or cultural symbol) with one bold negative-space cutout carrying the product metaphor (e.g. `>-` terminal prompt as eye, curled horn as loop, cutout arrow as motion).
3. **Extreme Small-Size Resilience**: every negative-space gap must remain open and legible at `16×16` favicon and monochrome terminal/README badge sizes. Avoid literal words and cute baby facial rendering—if an eye exists, turn it into a crisp geometric or domain symbol.

## Exploration Protocol

1. Generate **3 structurally distinct 1:1 square directions (A / B / C)** exploring different figure–ground inversions (dark mark on light vs light mark on dark) and different negative-space visual puns.
2. Inspect all candidates downscaled mentally/programmatically to `16×16` and `32×32` before recommending the strongest silhouette.
3. **No Asset-Type Leak**: describe the visual as a flat two-tone graphic print/emblem—avoid prompting with generic `app icon` templates unless squircle framing is explicitly desired.

## Prompt Skeleton

```text
Create one complete full-bleed 1:1 square minimalist flat two-tone graphic image.
Background: solid flat <background color> filling the entire edge-to-edge canvas with zero gradient, zero texture, and zero border.
Subject: a single bold, high-contrast solid <foreground color> silhouette of <Core Subject>, filling ~70–80% of the canvas with balanced breathing room.
Negative-space cue: carve one razor-clean <background color> negative-space cutout (<symbolic cue or gesture, e.g. terminal prompt / sweeping arc / geometric notch>) directly into the silhouette so the product metaphor reads at a glance.
Style: timeless Swiss/Japanese graphic minimalism, thick confident curves, crisp optical geometry, zero thin lines, zero gradients, zero 3D shading, zero literal text, zero watermarks, unmistakable at 16×16 pixels.
```
