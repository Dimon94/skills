# Style: Liquid Glass

Best for Apple-ecosystem apps, modern Indie Utilities, and SaaS tools where optical craft and 1:1 monochrome symbol parity matter.

## Visual Rules

1. **Dual-Form Parity (Icon ↔ SF Symbol)**: every concept must survive two simultaneous views—an optical Liquid Glass squircle icon on the left and a 1:1 geometrically identical monochrome negative-space SF Symbol on the right. Glass arcs translate directly into crisp negative-space cuts with tapered tips.
2. **Three-Layer Minimal Stack**:
   - **Atmospheric Base**: deep-to-warm two-tone smooth gradient (preferring existing brand colors), free of texture or clutter.
   - **Glowing Core**: one minimal solid warm pearl/cream geometric silhouette carrying the `Core Subject`.
   - **Liquid Glass Layer**: `1–2` sweeping translucent refracting arcs/ribbons carrying the `Glass Gesture` (product motion or abstract initial) with razor-thin specular rim highlights and soft tinted shadow on the core.
3. **Strict Restraint**: zero literal text, zero faces/expressions, zero fine ornament. Must remain unmistakable at `16×16` monochrome.

## Exploration Protocol

1. Generate **3 structurally distinct directions (A / B / C)** in parallel—varying `Core Subject` literalness, glass layer geometry, and brand-palette continuation vs native deep-to-warm atmosphere.
2. Render each direction as a **16:9 pure-black (`#000000`) dual-card comparison** (left: squircle Liquid Glass icon; right: 1:1 light-silver `#C8C8CC` monochrome SF Symbol; zero text/labels).
3. Inspect all 3 images for left-right geometric fidelity before presenting a 1-sentence contrast and clear recommendation.

## Prompt Skeletons

### Exploration Dual-Card (16:9)

```text
Generate a high-craft macOS/iOS app icon design presentation image (16:9 wide aspect ratio).
Style reference: Apple Liquid Glass icon design paired with its matching SF Symbol, presented side-by-side on a pure pitch-black background (#000000) inside two subtle dark-bordered rounded cards, with NO text, NO labels, NO watermarks.
- LEFT SIDE (App Icon): A single Apple-style continuous-curve squircle app icon centered in the left panel.
  - Background fill: smooth atmospheric gradient from <top deep color> melting into <bottom warm/accent color>, with a delicate specular Liquid Glass rim hugging the squircle perimeter.
  - Core subject: a clean, softly glowing warm pearl/cream minimal <Core Subject> silhouette centered on the gradient.
  - Liquid Glass layers: <1–2> graceful, sweeping translucent Liquid Glass arcs crossing the glowing core to evoke <Glass Gesture>, with razor-thin specular rim highlights, frosted optical refraction, and soft tinted shadow on the core beneath.
  - Ultra-minimalist Apple industrial design polish, zero clutter, zero faces, zero literal text.
- RIGHT SIDE (Paired SF Symbol): centered in the right panel on pure black, the exact 1:1 matching monochrome light-silver (#C8C8CC) SF Symbol glyph translating the core and sweeping glass ribbons into a bold flat silhouette carved by crisp negative-space cuts with tapered tips.
```

### Production 1:1 Full-Bleed Master

```text
Generate a standalone 1:1 square high-resolution artwork faithfully matching the LEFT icon of <approved concept image>.
- Full-bleed background filling edge-to-edge (no black border, no outer frame, no rounded-corner cutout—squircle mask applied programmatically).
- Centered focal mark occupying ~65% of canvas width with generous safe margin.
- Preserve exact gradient, glowing core silhouette, sweeping translucent Liquid Glass arcs, specular rim highlights, and optical refraction. Zero text, zero watermarks.
```

### Companion Empty-State Illustrations (Optional)

- Match the locked Liquid Glass palette and arcs as a floating 3D object (no outer squircle frame), with high-contrast outer shell edges so it reads cleanly on dark, light, and cream surfaces.
- Request flat `#FFFFFF` background with zero cast shadow (~55% centered); remove background via **four-corner flood-fill + white-matte decontamination** (never global color-key white, which damages the cream core), and verify against actual UI `.frame`/`.clipped()` bounds.
