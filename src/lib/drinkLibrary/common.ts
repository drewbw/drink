import type { Cocktail, DrinkCategory, DrinkLook, Ingredient } from '../cocktails';
import { drink, x, type BarKey, type GlassKey, type Score } from '../cocktailLibrary/build';

/** Shared pieces for the generated drink families: milks, syrups, keys and safe descriptions. */
export const score = (n: number) => Math.max(0, Math.min(5, Math.round(n))) as Score;
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A key that's stable, readable and short enough for ratings (max 40 characters). */
export function slug(name: string) {
  const base = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (base.length <= 40) return base;
  let hash = 0;
  for (const ch of base) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `${base.slice(0, 34).replace(/-$/, '')}-${(hash % 46656).toString(36)}`;
}

/** Keeps a description within 40-170 characters by dropping optional sentences from the end. */
export function describe(...sentences: (string | false | undefined)[]) {
  const parts = sentences.filter((part): part is string => Boolean(part));
  while (parts.length > 1 && parts.join(' ').length > 170) parts.pop();
  return parts.join(' ');
}

export type Milk = { key: BarKey; label: string; name: string; note: string };
export const MILKS: Milk[] = [
  { key: 'milk', label: '', name: 'full-cream milk', note: 'full-cream milk' },
  { key: 'oat-milk', label: 'Oat', name: 'oat milk', note: 'oat milk for a naturally sweet, creamy finish' },
  { key: 'almond-milk', label: 'Almond', name: 'almond milk', note: 'almond milk, light with a gentle nuttiness' },
  { key: 'soy-milk', label: 'Soy', name: 'soy milk', note: 'soy milk, smooth and full-bodied' },
  { key: 'macadamia-milk', label: 'Macadamia', name: 'macadamia milk', note: 'macadamia milk, buttery and rich' },
  { key: 'skim-milk', label: 'Skim', name: 'skim milk', note: 'skim milk, lighter but still silky' },
  { key: 'lactose-free-milk', label: 'Lactose-free', name: 'lactose-free milk', note: 'lactose-free milk, just as creamy' },
];
export const BLEND_MILKS: Milk[] = [...MILKS, { key: 'coconut-milk', label: 'Coconut', name: 'coconut milk', note: 'coconut milk for a tropical edge' }];
export const milkIngredient = (milk: Milk, amount: string) => x(milk.key, amount, cap(milk.name));
export const milkVariant = (milk: Milk) => milk.label ? `${milk.label} milk` : 'Full-cream milk';

export type Spec = {
  name: string; taste: string; glass: GlassKey; liquid: string; level: [1 | 2 | 3, number];
  flavour: [number, number, number, number, number]; ingredients: Ingredient[]; method: string[]; garnish?: string | null;
  description: string; look?: DrinkLook; variantOf?: string; variant?: string;
};
/** Turns a spec into a drink (always alcohol-free and light), in the given category. */
export function make(category: DrinkCategory, spec: Spec): Cocktail {
  const [sweet, sour, bitter, , fresh] = spec.flavour;
  return drink(slug(spec.name), spec.name, spec.taste, spec.glass, spec.liquid, [spec.level[0], spec.level[1], 'Light'],
    [score(sweet), score(sour), score(bitter), 0, score(fresh)], spec.ingredients, spec.method, spec.garnish ?? null, spec.description,
    { category, ...(spec.look ? { look: spec.look } : {}), ...(spec.variantOf && spec.variantOf !== slug(spec.name) ? { variantOf: spec.variantOf, variant: spec.variant } : spec.variant ? { variant: spec.variant } : {}) });
}
