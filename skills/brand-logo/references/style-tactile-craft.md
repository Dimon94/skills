# Style: Tactile Craft

Best for desktop utilities, creative/audio/media tools, and B2B products where physical craft, tool affordance, and tactile trust outperform cute mascots or abstract glyphs (e.g. sculpted calendar, lens, turntable, controller, precision hardware).

## Visual Rules

1. **Single Iconic Tool Object**: depict one centered, immediately recognizable physical artifact representing the core job (calendar, camera lens, dial, folder, deck). Keep secondary details subordinate so the macro silhouette reads cleanly at `32×32`.
2. **Disciplined Material & Lighting**: consistent overhead soft studio light, authentic tactile materials (anodized aluminum, matte polycarbonate, knurled metal, subtle glass lens reflection), clean full-bleed base with zero busy scenery.
3. **Restraint on Micro-Text**: avoid body text or cluttered labels; allow at most one oversized iconic numeral or single-character hardware glyph when integral to the object (e.g. `24` on a calendar page, `+`/`-` on calculator keys).

## Exploration Protocol

1. Generate **3 distinct 1:1 full-bleed square directions (A / B / C)** varying the physical artifact metaphor, material finish (dark anodized vs light ceramic/matte), and accent color.
2. Inspect candidates for clean edge padding (`~64–70%` focal subject or cohesive full-bleed hardware faceplate) so programmatic squircle masking never clips key controls.

## Prompt Skeleton

```text
Create one complete full-bleed 1:1 square high-craft product object image in modern macOS tactile industrial design style.
Subject: a single precision-crafted <Core Object> viewed straight-on, cleanly centered with generous edge margin for square framing.
Materials & lighting: authentic <material palette, e.g. matte anodized aluminum, warm tactile keycaps, subtle optical glass> lit by soft consistent top-down studio lighting with crisp specular rim highlights and grounded micro-shadows.
Color discipline: restrained <base tone> body paired with one intentional <accent brand color> focal control or indicator.
Constraints: ultra-clean studio craft, zero background clutter, zero watermarks, zero outer borders or rounded-corner cutouts, zero small unreadable text, strong silhouette legible at 32×32.
```
