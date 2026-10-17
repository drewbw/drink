# V can assets

Generated with the built-in image generation tool on 2026-10-17. These are generated product representations, not the manufacturer's original photographs. The PNGs are copied directly from the generated outputs, with their transparency preserved and no scripted drawing or image edits.

- [V Green](v-green.png): 885 × 1777 RGBA PNG. Reference: [official V Original](https://v-energy-drink.com/products/green-original), [product image](https://v-energy-drink.com/cdn/shop/files/VCore250mLOriginalCanANZFrontOnmL.png?v=1721701886&width=480).
- [V Blue](v-blue.png): 885 × 1777 RGBA PNG. Reference: [official V Blue](https://v-energy-drink.com/products/blue), [product image](https://v-energy-drink.com/cdn/shop/files/VCore250mLBlueCanANZFrontOnmL.png?v=1721698321&width=480).

Both are used by `src/components/VEnergyCan.tsx` for menu and stock artwork. Motion pauses in the background and respects reduced motion. Keep the static Metro `require` paths so the assets are bundled for offline use.

## Exact generation prompts

Each call used its corresponding official product image as the sole reference and `transparent_background: true`.

### Green

Use case: product-mockup. Generate one high fidelity raster asset for a mobile drink menu: the real V Original Green 250 mL energy drink can shown in reference image 1. Image 1 is the authoritative product identity reference. Reproduce its packaging extremely closely: real narrow tall can proportions, vivid lime green metallic label, radial field of small yellow V marks, the distinctive large angular black V with thick silver outline in the exact same placement and shape, thin silver top and bottom rims, crisp condensation droplets. Preserve the label text exactly and its reference placement: ORIGINAL in black at top, GUARANA in red, ENERGY DRINK in black, 250 mL in black near base. Front-on upright single can, fully visible, centered and tightly framed with only small even transparent padding. Premium photorealistic studio product render, bright clean lighting with authentic metallic highlights. Genuinely transparent background. No ground plane, no cast shadow, no scenery, no extra objects, no face, no hands, no cartoon outlines, no redesign, no generic V logo or altered lettering. The goal is to look extremely similar to the actual reference can, with polished photographic detail at small UI sizes.

### Blue

Use case: product-mockup. Generate one high fidelity raster asset for a mobile drink menu: the real V Blue 250 mL energy drink can shown in reference image 1. Image 1 is the authoritative product identity reference. Reproduce its packaging extremely closely: real narrow tall can proportions, rich vivid cobalt blue metallic label, radial field of small cyan V marks, the distinctive large angular black V with thick silver outline in the exact same placement and shape, thin silver top and bottom rims, crisp condensation droplets. Preserve the label text exactly and its reference placement: BLUE in white at top, GUARANA in red, ENERGY DRINK in white, 250 mL in white near base. Front-on upright single can, fully visible, centered and tightly framed with only small even transparent padding. Premium photorealistic studio product render, bright clean lighting with authentic metallic highlights. Genuinely transparent background. No ground plane, no cast shadow, no scenery, no extra objects, no face, no hands, no cartoon outlines, no redesign, no generic V logo or altered lettering. The goal is to look extremely similar to the actual reference can, with polished photographic detail at small UI sizes.
