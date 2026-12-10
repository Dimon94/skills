# Style: Corner IP

Best for Consumer / IP-Led and Animal-IP brands that win through warmth, character recall, and **STEPPS** social currency.

## Visual Rules

1. **Complexity Budget**: one dominant continuous outer silhouette built from `4–7` large rounded basic shapes; at most one defining species/object feature (e.g. curled horns, pouch beak, visor); at most two broad internal character color regions; tiny simple eyes (and optional tiny mouth) reusing the two IP colors. Readable in solid black at `32×32`.
2. **Shape & Emergence**: thick, rounded, weighty contours with blunt tips (zero sharp spikes or fragile lines). Character stays upright, emerging from the assigned `lower-left` or `lower-right` corner and filling `85–95%` of the square canvas. Preserve both members of paired features (ears, horns, wings).
3. **Three-Color Discipline**: exactly three semantic colors total—two IP base colors + one solid uniform chromatic background (gently muted unless user requests vivid). No scenery, vignette, halo, or external cast shadow.

## Exploration Protocol

1. Propose **3 genuinely distinct IP directions** in one compact line each: `<IP subject> — <product connection> — <defining silhouette>`, and propose generating **6 independent 1:1 full-bleed square candidates** (`A1/A2`, `B1/B2`, `C1/C2`, testing lower-left and lower-right once per direction). Wait for agreement unless already authorized.
2. Generate each candidate as a standalone 1:1 image (never a contact sheet or grid). Treat each batch as a one-pass creative draw: deliver all labeled outputs with corner, palette mapping, and rationale without silently filtering or post-processing.
3. **No Asset-Type Leak**: describe the visual strictly as an image—never use the words `logo`, `brand mark`, `app icon`, or `icon asset` inside the generation prompt.

## Prompt Skeleton

Use natural-language `Constraints:` for modern instruction-following models (or move exclusions to `negative_prompt` for legacy models that expose it):

```text
Create one complete full-bleed 1:1 square image.
Background: fill the entire square with solid <background>. Keep <background> visible in every open area and unoccupied corners while the assigned emergence corner is occupied by the character.
Subject: place one extremely simplified, cute, endearing <subject> character on the background, reduced to one soft rounded continuous silhouette and one defining feature.
Complexity: use only 4–7 large basic shapes and at most two broad internal color regions. Use two simple eyes and add one tiny mouth only when it helps expression. Remove every nonessential line, outline, anatomical detail, texture, and decoration. Keep readable at 32×32.
Color behavior: use exactly three semantic colors—two character base colors plus the solid background color, reusing character colors for facial marks with clear visual separation.
Composition: keep the character upright and emerging from the assigned <lower-left or lower-right> corner, filling 85–95% of the square. Preserve both paired identifying features.
Style: large soft forms, compact proportions, thick rounded contours, ultra-clean graphic finish, with an extremely subtle sense of depth through a barely-there neo-skeuomorphic treatment.
Constraints: no text, watermark, borders, frames, cards, extra subjects, scenery, fragile lines, sharp tips, photorealistic materials, glossy hotspots, or external cast shadows.
```
