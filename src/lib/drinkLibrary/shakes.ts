import type { Cocktail, Ingredient } from '../cocktails';
import { ice, staple, x, type BarKey } from '../cocktailLibrary/build';
import { BLEND_MILKS, describe, make, milkIngredient, milkVariant, MILKS, slug } from './common';

/** Shakes: classic milkshakes in every milk, thickshakes, loaded shakes, vegan shakes, spiders and protein shakes. */
type Flavour = { name: string; liquid: string; taste: string; add: Ingredient[]; addText: string; drizzle?: string; garnish?: string; note: string };
const FLAVOURS: Flavour[] = [
  { name: 'Chocolate', liquid: '#8A5A3A', taste: 'Chocolatey · Thick', add: [x('chocolate-sauce', '30 ml')], addText: '30 ml chocolate sauce', drizzle: '#4A2A1A', note: 'Rich chocolate sauce' },
  { name: 'Vanilla', liquid: '#F4EAD0', taste: 'Creamy · Sweet', add: [x('vanilla-syrup', '15 ml', 'Vanilla syrup')], addText: '15 ml vanilla syrup', note: 'Pure vanilla' },
  { name: 'Strawberry', liquid: '#F2A0B0', taste: 'Fruity · Creamy', add: [x('strawberries', '6')], addText: '6 hulled strawberries', garnish: 'Strawberry', note: 'Fresh strawberries' },
  { name: 'Banana', liquid: '#F3E2A8', taste: 'Creamy · Sweet', add: [x('banana', '1')], addText: '1 ripe banana', garnish: 'Banana slice', note: 'Ripe banana' },
  { name: 'Caramel', liquid: '#D9A86A', taste: 'Caramel · Creamy', add: [x('caramel-syrup', '30 ml', 'Caramel syrup')], addText: '30 ml caramel syrup', drizzle: '#C8843C', note: 'Buttery caramel' },
  { name: 'Salted Caramel', liquid: '#D9A86A', taste: 'Salty-sweet · Creamy', add: [x('caramel-syrup', '30 ml', 'Caramel syrup'), staple('Sea salt', '1 pinch')], addText: '30 ml caramel syrup and 1 pinch of sea salt', drizzle: '#C8843C', note: 'Caramel and a pinch of salt' },
  { name: 'Cookies & Cream', liquid: '#D9D3CB', taste: 'Crunchy · Creamy', add: [x('cookies', '3')], addText: '3 chocolate cookies', garnish: 'Cocoa dust', note: 'Crushed chocolate cookies' },
  { name: 'Peanut Butter', liquid: '#D9AE78', taste: 'Nutty · Rich', add: [x('peanut-butter', '2 tbsp')], addText: '2 tbsp peanut butter', drizzle: '#8A5A34', note: 'Smooth peanut butter' },
  { name: 'Choc Banana', liquid: '#9A6A4A', taste: 'Chocolatey · Fruity', add: [x('banana', '1'), x('chocolate-sauce', '20 ml')], addText: '1 banana and 20 ml chocolate sauce', drizzle: '#4A2A1A', garnish: 'Banana slice', note: 'Banana and chocolate' },
  { name: 'Coffee', liquid: '#C9A27E', taste: 'Coffee · Creamy', add: [x('espresso', '30 ml', 'Espresso, cooled'), x('vanilla-syrup', '10 ml', 'Vanilla syrup')], addText: '30 ml cooled espresso and 10 ml vanilla syrup', garnish: 'Three coffee beans', note: 'A shot of espresso' },
  { name: 'Mocha', liquid: '#8A5A3A', taste: 'Coffee · Chocolatey', add: [x('espresso', '30 ml', 'Espresso, cooled'), x('chocolate-sauce', '20 ml')], addText: '30 ml cooled espresso and 20 ml chocolate sauce', drizzle: '#4A2A1A', note: 'Espresso and chocolate' },
  { name: 'Hazelnut Chocolate', liquid: '#8A5A3A', taste: 'Nutty · Chocolatey', add: [x('hazelnut-spread', '2 tbsp')], addText: '2 tbsp chocolate hazelnut spread', drizzle: '#4A2A1A', note: 'Chocolate hazelnut spread' },
  { name: 'Malted Chocolate', liquid: '#9A6A4A', taste: 'Malty · Chocolatey', add: [x('malt-powder', '2 tbsp'), x('chocolate-sauce', '20 ml')], addText: '2 tbsp malt powder and 20 ml chocolate sauce', drizzle: '#4A2A1A', note: 'Old-fashioned malt and chocolate' },
  { name: 'Malted Vanilla', liquid: '#EAD9B8', taste: 'Malty · Creamy', add: [x('malt-powder', '2 tbsp'), x('vanilla-syrup', '10 ml', 'Vanilla syrup')], addText: '2 tbsp malt powder and 10 ml vanilla syrup', note: 'Old-fashioned malt and vanilla' },
  { name: 'Blueberry', liquid: '#9A8AC2', taste: 'Fruity · Creamy', add: [x('blueberries', '100 g')], addText: '100 g blueberries', garnish: 'Blueberries', note: 'Sweet blueberries' },
  { name: 'Mango', liquid: '#F4C25A', taste: 'Tropical · Creamy', add: [x('mango', '1')], addText: 'the flesh of 1 mango', note: 'Ripe mango' },
  { name: 'Raspberry', liquid: '#E58AA0', taste: 'Tangy · Creamy', add: [x('raspberries', '100 g')], addText: '100 g raspberries', garnish: 'Raspberries', note: 'Tangy raspberries' },
  { name: 'Mint Chocolate', liquid: '#D8EBD0', taste: 'Minty · Chocolatey', add: [x('mint', '8 leaves', 'Mint leaves'), x('chocolate-sauce', '20 ml')], addText: '8 mint leaves and 20 ml chocolate sauce', drizzle: '#4A2A1A', garnish: 'Mint sprig', note: 'Fresh mint and chocolate' },
];

function shakes(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const flavour of FLAVOURS) {
    const base = slug(`${flavour.name} Milkshake`);
    // Classic, in every milk.
    for (const milk of BLEND_MILKS) {
      out.push(make('shake', {
        name: `${flavour.name} Milkshake${milk.label ? ` with ${milk.label} Milk` : ''}`, taste: flavour.taste, glass: 'tall', liquid: flavour.liquid, level: [1, 3], flavour: [4, 0, 0, 0, 1],
        ingredients: [x('ice-cream', '2 scoops'), milkIngredient(milk, '200 ml'), ...flavour.add],
        method: [`Add 2 scoops of vanilla ice cream and 200 ml cold ${milk.name} to a blender.`, `Add ${flavour.addText}.`, 'Blend for 30 seconds until smooth and frothy.', 'Pour into a tall glass and add a straw.'],
        garnish: flavour.garnish, look: { foam: 'froth', straw: '#E94B5B', opaque: true },
        description: describe(`${flavour.note} blended with ice cream and cold milk until thick and frothy.`, milk.label && `Made with ${milk.note}.`), variantOf: base, variant: milkVariant(milk) }));
    }
    out.push(make('shake', {
      name: `${flavour.name} Thickshake`, taste: `${flavour.taste.split(' · ')[0]} · Extra-thick`, glass: 'tall', liquid: flavour.liquid, level: [1, 3], flavour: [5, 0, 0, 0, 1],
      ingredients: [x('ice-cream', '4 scoops'), x('milk', '120 ml', 'Full-cream milk'), ...flavour.add],
      method: ['Add 4 scoops of vanilla ice cream and 120 ml cold full-cream milk to a blender.', `Add ${flavour.addText}.`, 'Blend for 20 seconds, just until thick.', 'Spoon into a tall glass and add a wide straw.'],
      garnish: flavour.garnish, look: { foam: 'froth', straw: '#E94B5B', opaque: true },
      description: describe(`The Aussie thickshake: ${flavour.note.toLowerCase()} with twice the ice cream, so thick the straw stands up.`), variantOf: base, variant: 'Thickshake' }));
    out.push(make('shake', {
      name: `Loaded ${flavour.name} Shake`, taste: `${flavour.taste.split(' · ')[0]} · Indulgent`, glass: 'tall', liquid: flavour.liquid, level: [2, 6], flavour: [5, 0, 0, 0, 1],
      ingredients: [x('ice-cream', '2 scoops'), x('milk', '200 ml', 'Full-cream milk'), ...flavour.add, x('cream', '50 ml', 'Whipping cream'), x('chocolate-sauce', '15 ml', 'Chocolate or caramel sauce')],
      method: [`Blend 2 scoops of vanilla ice cream, 200 ml cold full-cream milk and ${flavour.addText} for 30 seconds.`, 'Drizzle 15 ml chocolate or caramel sauce inside a tall glass and pour in the shake.',
        'Whip 50 ml cream to soft peaks and pile it high on the shake.', 'Finish with sprinkles, a cherry and a straw.'],
      garnish: 'Whipped cream and cocktail cherry', look: { whip: true, drizzle: flavour.drizzle ?? '#C8843C', sprinkles: true, straw: '#E94B5B', opaque: true },
      description: describe(`Everything on it: ${flavour.note.toLowerCase()} shake under whipped cream, sauce, sprinkles and a cherry.`), variantOf: base, variant: 'Loaded' }));
    out.push(make('shake', {
      name: `Vegan ${flavour.name} Shake`, taste: flavour.taste, glass: 'tall', liquid: flavour.liquid, level: [1, 3], flavour: [4, 0, 0, 0, 1],
      ingredients: [x('ice-cream', '2 scoops', 'Dairy-free vanilla ice cream'), x('oat-milk', '200 ml', 'Oat milk'), ...flavour.add],
      method: ['Add 2 scoops of dairy-free vanilla ice cream and 200 ml cold oat milk to a blender.', `Add ${flavour.addText}.`, 'Blend for 30 seconds until smooth.', 'Pour into a tall glass and add a straw.'],
      garnish: flavour.garnish, look: { foam: 'froth', straw: '#3F8F5A', opaque: true },
      description: describe(`${flavour.note} blended with dairy-free ice cream and oat milk. Every bit as thick and creamy.`), variantOf: base, variant: 'Vegan' }));
  }
  return out;
}

/** Spiders and floats: a scoop of ice cream fizzing in a soft drink. */
const SPIDERS: { name: string; key: BarKey; label: string; liquid: string; extra?: Ingredient; extraText?: string }[] = [
  { name: 'Lemonade Spider', key: 'lemonade', label: 'lemonade', liquid: '#F1F0E4' },
  { name: 'Coke Float', key: 'coke', label: 'cola', liquid: '#3A2418' },
  { name: 'Lemon-Lime Spider', key: 'lemon-lime-soda', label: 'lemon-lime soda', liquid: '#EEF2DA' },
  { name: 'Ginger Beer Float', key: 'ginger-beer', label: 'ginger beer', liquid: '#E6CC8A' },
  { name: 'Raspberry Spider', key: 'lemonade', label: 'lemonade', liquid: '#E8869A', extra: x('grenadine', '15 ml'), extraText: '15 ml grenadine' },
];
const spiders = SPIDERS.map((spider) => make('shake', {
  name: spider.name, taste: 'Fizzy · Creamy', glass: 'tall', liquid: spider.liquid, level: [1, 2], flavour: [4, 0, 0, 0, 3],
  ingredients: [...(spider.extra ? [spider.extra] : []), x(spider.key, '250 ml'), x('ice-cream', '2 scoops')],
  method: [...(spider.extraText ? [`Pour ${spider.extraText} into a tall glass.`] : []), `Pour 250 ml cold ${spider.label} into a tall glass.`, 'Gently drop in 2 scoops of vanilla ice cream and let it fizz up.', 'Serve with a spoon and a straw.'],
  look: { scoop: '#F5E9C8', straw: '#E94B5B' },
  description: `A scoop of vanilla ice cream fizzing in cold ${spider.label}. The milk-bar classic.` }));

/** Protein shakes: no ice cream, just milk, protein and a flavour, blended cold. */
const PROTEINS: { name: string; liquid: string; add: Ingredient[]; addText: string; taste: string }[] = [
  { name: 'Chocolate', liquid: '#8A5A3A', add: [x('drinking-chocolate', '1 tbsp')], addText: '1 tbsp drinking chocolate', taste: 'Chocolatey · Smooth' },
  { name: 'Vanilla', liquid: '#F1E6CC', add: [x('vanilla-syrup', '10 ml', 'Vanilla syrup')], addText: '10 ml vanilla syrup', taste: 'Vanilla · Smooth' },
  { name: 'Banana', liquid: '#F1E3B0', add: [x('banana', '1')], addText: '1 banana', taste: 'Creamy · Smooth' },
  { name: 'Peanut Butter', liquid: '#D9B98A', add: [x('peanut-butter', '1 tbsp'), x('banana', '1')], addText: '1 tbsp peanut butter and 1 banana', taste: 'Nutty · Smooth' },
  { name: 'Mocha', liquid: '#8A5A3A', add: [x('espresso', '30 ml', 'Espresso, cooled'), x('drinking-chocolate', '1 tbsp')], addText: '30 ml cooled espresso and 1 tbsp drinking chocolate', taste: 'Coffee · Chocolatey' },
  { name: 'Berry', liquid: '#A8385A', add: [x('mixed-berries', '100 g')], addText: '100 g frozen mixed berries', taste: 'Berry · Smooth' },
];
const proteins = PROTEINS.flatMap((protein) => MILKS.map((milk) => make('shake', {
  name: `${protein.name} Protein Shake${milk.label ? ` with ${milk.label} Milk` : ''}`, taste: protein.taste, glass: 'tall', liquid: protein.liquid, level: [1, 2], flavour: [2, 0, 0, 0, 1],
  ingredients: [x('protein-powder', '30 g'), milkIngredient(milk, '300 ml'), ...protein.add, ice('Blended')],
  method: [`Add 30 g protein powder and 300 ml cold ${milk.name} to a blender.`, `Add ${protein.addText} and 4 ice cubes.`, 'Blend for 30 seconds until smooth.', 'Pour into a tall glass.'],
  look: { foam: 'froth', opaque: true }, description: describe(`A post-workout ${protein.name.toLowerCase()} shake: protein, milk and ice blended smooth.`, milk.label && `Made with ${milk.note}.`),
  variantOf: slug(`${protein.name} Protein Shake`), variant: milkVariant(milk) })));

export const SHAKES: Cocktail[] = [...shakes(), ...spiders, ...proteins];
