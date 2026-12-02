import type { Cocktail, DrinkLook, Ingredient } from '../cocktails';
import { ice, shake, staple, x, type BarKey, type GlassKey } from '../cocktailLibrary/build';
import { describe, make, milkIngredient, milkVariant, MILKS, slug, type Milk } from './common';

/**
 * Coffee: espresso drinks, milk coffees in every milk (and syrup), iced coffees, cold brew, frappés and hot chocolate.
 * Each base is written once, with real amounts, and generated for every milk and syrup it suits.
 */
type Syrup = { label: string; key: BarKey; name: string; ml: string; taste: string; note: string; extra?: Ingredient };
const SYRUPS: Syrup[] = [
  { label: 'Vanilla', key: 'vanilla-syrup', name: 'vanilla syrup', ml: '15 ml', taste: 'Vanilla', note: 'Sweetened with a little vanilla.' },
  { label: 'Caramel', key: 'caramel-syrup', name: 'caramel syrup', ml: '15 ml', taste: 'Caramel', note: 'Sweetened with buttery caramel.' },
  { label: 'Hazelnut', key: 'hazelnut-syrup', name: 'hazelnut syrup', ml: '15 ml', taste: 'Nutty', note: 'With toasty hazelnut syrup.' },
  { label: 'Salted Caramel', key: 'caramel-syrup', name: 'caramel syrup', ml: '15 ml', taste: 'Salty-sweet', note: 'Caramel with a pinch of sea salt.', extra: staple('Sea salt', '1 pinch') },
  { label: 'Maple', key: 'maple-syrup', name: 'maple syrup', ml: '10 ml', taste: 'Maple', note: 'With a drizzle of maple syrup.' },
  { label: 'Honey', key: 'honey', name: 'honey', ml: '10 ml', taste: 'Honeyed', note: 'Sweetened with a spoon of honey.' },
  { label: 'Cinnamon', key: 'simple-syrup', name: 'sugar syrup', ml: '10 ml', taste: 'Spiced', note: 'Warmed with cinnamon and a little sugar.', extra: staple('Ground cinnamon', '1 pinch') },
];
const syrupStep = (syrup: Syrup, into: string) =>
  `Add ${syrup.ml} ${syrup.name}${syrup.extra ? ` and ${syrup.extra.amount} of ${syrup.extra.name.toLowerCase()}` : ''} to ${into}.`;
const syrupIngredients = (syrup?: Syrup) => syrup ? [x(syrup.key, syrup.ml, syrup.name.charAt(0).toUpperCase() + syrup.name.slice(1)), ...(syrup.extra ? [syrup.extra] : [])] : [];

type MilkCoffee = {
  core: string; iced?: boolean; glass: GlassKey; liquid: string; taste: string; about: string; level: [1 | 2 | 3, number];
  flavour: [number, number, number, number, number]; shot: string; milk: string; syrups?: boolean; look?: DrinkLook; garnish?: string | null;
  extras?: Ingredient[];
  steps: (p: { shot: string; milk: string; milkName: string; syrup?: Syrup }) => string[];
};

const MILK_COFFEES: MilkCoffee[] = [
  { core: 'Latte', glass: 'glassMug', liquid: '#C9A47E', taste: 'Smooth · Milky', about: 'A double shot under silky steamed milk with a thin layer of foam. Mellow, creamy and easy to love.',
    level: [2, 4], flavour: [1, 0, 2, 0, 0], shot: '60 ml', milk: '220 ml', syrups: true, look: { foam: 'milk', art: 'heart' },
    steps: ({ shot, milk, milkName, syrup }) => [...(syrup ? [syrupStep(syrup, 'a glass mug')] : []), `Pull ${shot} espresso (a double shot) into the mug.`,
      `Steam ${milk} ${milkName} to about 60°C, until glossy with a thin layer of foam.`, 'Pour the milk into the espresso in one steady stream, finishing with a heart of foam.'] },
  { core: 'Cappuccino', glass: 'cup', liquid: '#C9A47E', taste: 'Frothy · Rich', about: 'Espresso under a deep cap of airy milk foam, dusted with cocoa. The café classic.',
    level: [2, 4], flavour: [1, 0, 2, 0, 0], shot: '30 ml', milk: '150 ml', syrups: true, look: { foam: 'thick' }, garnish: 'Cocoa dust',
    steps: ({ shot, milk, milkName, syrup }) => [...(syrup ? [syrupStep(syrup, 'a cup')] : []), `Pull ${shot} espresso (a single shot) into the cup.`,
      `Steam ${milk} ${milkName} with plenty of air, until it's thick and foamy.`, 'Pour in the milk, holding the foam back, then spoon a thick cap of foam over it.', 'Dust with a little cocoa.'] },
  { core: 'Flat White', glass: 'cup', liquid: '#B98552', taste: 'Velvety · Strong', about: 'A double shot with a little velvety milk and barely any foam, so the coffee leads.',
    level: [2, 4], flavour: [0, 0, 3, 0, 0], shot: '60 ml', milk: '120 ml', look: { art: 'rosetta' },
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} espresso (a double shot) into a cup.`, `Steam ${milk} ${milkName} to a glossy, velvety texture with very little foam.`,
      'Pour it into the espresso low and steady, finishing with a rosetta.'] },
  { core: 'Magic', glass: 'cup', liquid: '#A8743F', taste: 'Intense · Silky', about: 'Melbourne’s secret: a double ristretto with silky milk, three-quarters full. Stronger than a flat white.',
    level: [2, 4], flavour: [0, 0, 4, 0, 0], shot: '40 ml', milk: '100 ml', look: { art: 'heart' },
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} ristretto (a short double shot) into a small cup.`, `Steam ${milk} ${milkName} until silky.`, 'Pour it in until the cup is three-quarters full, finishing with a small heart.'] },
  { core: 'Cortado', glass: 'rocks', liquid: '#A8743F', taste: 'Balanced · Bold', about: 'Equal parts espresso and warm milk in a little glass. Strong, smooth and gone in four sips.',
    level: [2, 3], flavour: [0, 0, 3, 0, 0], shot: '60 ml', milk: '60 ml', look: { foam: 'milk' },
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} espresso into a small glass.`, `Warm ${milk} ${milkName} with just a little foam.`, 'Pour the milk into the espresso.'] },
  { core: 'Piccolo', glass: 'rocks', liquid: '#B07B48', taste: 'Short · Silky', about: 'A ristretto topped up with a splash of silky milk in a tiny glass. All flavour, no fuss.',
    level: [2, 3], flavour: [0, 0, 3, 0, 0], shot: '20 ml', milk: '60 ml', look: { foam: 'milk', art: 'heart' },
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} ristretto into a small glass.`, `Steam ${milk} ${milkName} until silky.`, 'Pour it in, finishing with a little heart.'] },
  { core: 'Macchiato', glass: 'espressoCup', liquid: '#B98552', taste: 'Bold · Short', about: 'An espresso “stained” with a dollop of milk foam. Strong and simple.',
    level: [2, 2], flavour: [0, 0, 4, 0, 0], shot: '30 ml', milk: '20 ml', look: { art: 'dot' },
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} espresso into an espresso cup.`, `Steam ${milk} ${milkName} until foamy.`, 'Spoon a dollop of the foam into the middle of the crema.'] },
  { core: 'Mocha', glass: 'glassMug', liquid: '#7A4A32', taste: 'Chocolatey · Rich', about: 'Espresso, chocolate and steamed milk: a latte and a hot chocolate in one cup.',
    level: [2, 4], flavour: [3, 0, 2, 0, 0], shot: '60 ml', milk: '200 ml', look: { foam: 'milk' }, garnish: 'Cocoa dust',
    extras: [x('drinking-chocolate', '2 tsp')],
    steps: ({ shot, milk, milkName }) => ['Stir 2 tsp drinking chocolate into a glass mug with a splash of hot water to make a paste.', `Pull ${shot} espresso over it and stir.`,
      `Steam ${milk} ${milkName} and pour it in, finishing with foam.`, 'Dust with a little cocoa.'] },
  { core: 'Gingerbread Latte', glass: 'glassMug', liquid: '#B98A62', taste: 'Spiced · Cosy', about: 'A latte warmed with ginger, cinnamon and a little sugar. Christmas in a mug.',
    level: [2, 5], flavour: [3, 0, 2, 0, 0], shot: '60 ml', milk: '220 ml', look: { foam: 'milk' }, garnish: 'Grated cinnamon',
    extras: [x('simple-syrup', '15 ml', 'Sugar syrup'), x('ginger', '2 slices', 'Fresh ginger'), staple('Ground cinnamon', '1 pinch')],
    steps: ({ shot, milk, milkName }) => [`Warm ${milk} ${milkName} with 2 slices of fresh ginger, 15 ml sugar syrup and 1 pinch of cinnamon for 3 minutes, then lift out the ginger.`,
      `Pull ${shot} espresso into a glass mug.`, 'Froth the spiced milk and pour it over the espresso.', 'Finish with a little grated cinnamon.'] },
  { core: 'Instant Coffee', glass: 'glassMug', liquid: '#9A7050', taste: 'Easy · Comforting', about: 'The office classic done properly: good instant coffee, just-boiled water and a splash of milk.',
    level: [1, 2], flavour: [1, 0, 2, 0, 0], shot: '', milk: '40 ml', extras: [x('instant-coffee', '2 tsp'), staple('Hot water', '200 ml')],
    steps: ({ milk, milkName }) => ['Spoon 2 tsp instant coffee into a mug.', 'Pour in 200 ml water just off the boil and stir well.', `Add ${milk} ${milkName} and stir.`] },
  // Iced
  { core: 'Latte', iced: true, glass: 'highball', liquid: '#EDE3D3', taste: 'Cool · Creamy', about: 'Cold milk over ice with a double shot poured over the top so it cascades down. Pure summer.',
    level: [1, 3], flavour: [1, 0, 2, 0, 3], shot: '60 ml', milk: '180 ml', syrups: true, look: { float: '#5A3826' },
    steps: ({ shot, milk, milkName, syrup }) => [...(syrup ? [syrupStep(syrup, 'a tall glass')] : []), 'Fill a tall glass with ice.', `Pour in ${milk} cold ${milkName}.`,
      `Pull ${shot} espresso and pour it slowly over the milk so it cascades down.`] },
  { core: 'Mocha', iced: true, glass: 'highball', liquid: '#B48A6A', taste: 'Chocolatey · Cold', about: 'Espresso, chocolate sauce and cold milk over ice, finished with whipped cream.',
    level: [1, 4], flavour: [4, 0, 2, 0, 2], shot: '60 ml', milk: '180 ml', look: { float: '#4A2A1A', whip: true, drizzle: '#4A2A1A' },
    extras: [x('chocolate-sauce', '20 ml'), x('cream', '40 ml', 'Whipping cream')],
    steps: ({ shot, milk, milkName }) => ['Swirl 20 ml chocolate sauce around the inside of a tall glass.', 'Fill the glass with ice and pour in ' + milk + ' cold ' + milkName + '.',
      `Pour ${shot} espresso over the milk.`, 'Whip 40 ml cream until soft peaks and spoon it over the drink.'] },
  { core: 'Spanish Latte', iced: true, glass: 'highball', liquid: '#D8C2A8', taste: 'Sweet · Creamy', about: 'Sweetened condensed milk, cold milk and espresso over ice, in three pretty layers.',
    level: [1, 3], flavour: [4, 0, 2, 0, 2], shot: '60 ml', milk: '160 ml', look: { sink: '#F1E4C2', float: '#5A3826' }, extras: [x('condensed-milk', '25 ml')],
    steps: ({ shot, milk, milkName }) => ['Pour 25 ml condensed milk into a tall glass.', `Fill with ice and add ${milk} cold ${milkName}.`, `Pour ${shot} espresso slowly over the milk.`, 'Stir before you drink.'] },
  { core: 'Dalgona Coffee', glass: 'highball', liquid: '#F1EADC', taste: 'Fluffy · Sweet', about: 'Instant coffee whipped with sugar into a fluffy cloud and spooned over cold milk.',
    level: [2, 6], flavour: [3, 0, 2, 0, 2], shot: '', milk: '200 ml', look: { foam: 'whipped-coffee' },
    extras: [x('instant-coffee', '2 tbsp'), staple('Sugar', '2 tbsp'), staple('Hot water', '2 tbsp'), ice()],
    steps: ({ milk, milkName }) => ['Whisk 2 tbsp instant coffee, 2 tbsp sugar and 2 tbsp hot water for 3 minutes, until thick and pale.', 'Fill a tall glass with ice.',
      `Pour in ${milk} cold ${milkName}.`, 'Spoon the whipped coffee over the milk and stir it in as you drink.'] },
  { core: 'Aussie Iced Coffee', glass: 'tall', liquid: '#C79E74', taste: 'Creamy · Indulgent', about: 'The Australian way: espresso, cold milk and ice cream, piled with whipped cream.',
    level: [1, 4], flavour: [4, 0, 2, 0, 2], shot: '60 ml', milk: '200 ml', look: { whip: true, straw: '#E94B5B', opaque: true },
    extras: [x('ice-cream', '1 scoop'), x('cream', '40 ml', 'Whipping cream')],
    steps: ({ shot, milk, milkName }) => [`Pull ${shot} espresso and let it cool for a minute.`, `Pour ${milk} cold ${milkName} into a tall glass with a few ice cubes and add the espresso.`,
      'Add 1 scoop of vanilla ice cream.', 'Whip 40 ml cream to soft peaks, spoon it over the drink and add a straw.'] },
  { core: 'Cappuccino', iced: true, glass: 'highball', liquid: '#8A6040', taste: 'Frothy · Cold', about: 'Espresso over ice under a thick cap of cold, whipped milk foam. Light and refreshing.',
    level: [2, 4], flavour: [1, 0, 3, 0, 3], shot: '60 ml', milk: '80 ml', look: { foam: 'thick' },
    steps: ({ shot, milk, milkName }) => ['Fill a tall glass with ice.', `Pull ${shot} espresso over the ice.`, `Froth ${milk} cold ${milkName} until thick, then spoon it over the drink.`] },
];

/** Every milk coffee, in every milk (and the syrups it suits). Names read like a café board: "Iced Oat Caramel Latte". */
function milkCoffees(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const base of MILK_COFFEES) {
    const baseName = `${base.iced ? 'Iced ' : ''}${base.core}`;
    const variantOf = slug(baseName);
    for (const milk of MILKS) {
      for (const syrup of [undefined, ...(base.syrups ? SYRUPS : [])]) {
        const name = `${base.iced ? 'Iced ' : ''}${milk.label ? `${milk.label} ` : ''}${syrup ? `${syrup.label} ` : ''}${base.core}`;
        const [sweet, sour, bitter, boozy, fresh] = base.flavour;
        out.push(make('coffee', {
          name, glass: base.glass, liquid: base.liquid, level: base.level,
          taste: syrup ? `${syrup.taste} · ${base.taste.split(' · ')[1]}` : base.taste,
          flavour: [sweet + (syrup ? 2 : 0), sour, bitter, boozy, fresh],
          ingredients: [...(base.shot ? [x('espresso', base.shot, 'Espresso')] : []), milkIngredient(milk, base.milk), ...syrupIngredients(syrup), ...(base.extras ?? []), ...(base.iced || base.core === 'Aussie Iced Coffee' ? [ice()] : [])],
          method: base.steps({ shot: base.shot, milk: base.milk, milkName: milk.name, syrup }),
          garnish: base.garnish, look: base.look,
          description: describe(base.about, milk.label && `Made with ${milk.note}.`, syrup?.note),
          variantOf, variant: [milkVariant(milk), syrup?.label].filter(Boolean).join(' · '),
        }));
      }
    }
  }
  return out;
}

/** Hot chocolate, in every milk and a few favourite flavours. */
const CHOCOLATES: { label: string; extra: Ingredient[]; step?: string; note: string; taste: string; look?: DrinkLook; garnish?: string }[] = [
  { label: '', extra: [], note: '', taste: 'Rich · Velvety', garnish: 'Cocoa dust' },
  { label: 'Marshmallow', extra: [x('marshmallows', '6')], step: 'Float 6 marshmallows on the chocolate.', note: 'Finished with a raft of marshmallows.', taste: 'Sweet · Fluffy', look: { marshmallows: true } },
  { label: 'Salted Caramel', extra: [x('caramel-syrup', '15 ml', 'Caramel syrup'), staple('Sea salt', '1 pinch')], step: 'Stir in 15 ml caramel syrup and 1 pinch of sea salt.', note: 'With caramel and a pinch of salt.', taste: 'Salty-sweet · Rich' },
  { label: 'Hazelnut', extra: [x('hazelnut-syrup', '15 ml', 'Hazelnut syrup')], step: 'Stir in 15 ml hazelnut syrup.', note: 'With toasty hazelnut.', taste: 'Nutty · Rich' },
  { label: 'Mint', extra: [x('mint', '6 leaves', 'Mint leaves')], step: 'Steep 6 mint leaves in the milk for 3 minutes, then lift them out.', note: 'Infused with fresh mint.', taste: 'Minty · Rich', garnish: 'Mint sprig' },
  { label: 'Orange', extra: [x('orange', '1 strip', 'Orange peel')], step: 'Warm 1 strip of orange peel in the milk, then lift it out.', note: 'With a twist of orange.', taste: 'Zesty · Rich', garnish: 'Orange twist' },
  { label: 'Chilli', extra: [x('chilli', '1 slice', 'Fresh chilli'), staple('Ground cinnamon', '1 pinch')], step: 'Warm 1 slice of chilli and 1 pinch of cinnamon in the milk, then lift out the chilli.', note: 'Mexican style, with chilli and cinnamon.', taste: 'Spicy · Rich' },
  { label: 'Loaded', extra: [x('cream', '40 ml', 'Whipping cream'), x('chocolate-sauce', '10 ml')], step: 'Whip 40 ml cream, spoon it over and drizzle with 10 ml chocolate sauce.', note: 'Piled with whipped cream and chocolate sauce.', taste: 'Indulgent · Rich', look: { whip: true, drizzle: '#4A2A1A' } },
];
function hotChocolates(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const flavour of CHOCOLATES) {
    const variantOf = slug(`${flavour.label ? `${flavour.label} ` : ''}Hot Chocolate`);
    for (const milk of MILKS) {
      const name = `${flavour.label ? `${flavour.label} ` : ''}${milk.label ? `${milk.label} ` : ''}Hot Chocolate`;
      out.push(make('coffee', {
        name, glass: 'glassMug', liquid: '#6B3F2A', taste: flavour.taste, level: [1, 5], flavour: [4, 0, 1, 0, 0],
        ingredients: [x('drinking-chocolate', '3 tsp'), milkIngredient(milk, '250 ml'), ...flavour.extra],
        method: [`Warm 250 ml ${milk.name} in a small pan until steaming, without boiling.`, ...(flavour.step && flavour.label !== 'Loaded' && flavour.label !== 'Marshmallow' ? [flavour.step] : []),
          'Whisk in 3 tsp drinking chocolate until smooth and frothy.', 'Pour into a glass mug.', ...(flavour.step && (flavour.label === 'Loaded' || flavour.label === 'Marshmallow') ? [flavour.step] : [])],
        garnish: flavour.garnish, look: { foam: 'froth', ...flavour.look },
        description: describe('Real drinking chocolate whisked into hot milk until thick and frothy.', flavour.note || undefined, milk.label && `Made with ${milk.note}.`),
        variantOf, variant: milkVariant(milk),
      }));
    }
  }
  return out;
}

/** Iced coffee in every syrup: frappés and cold brew, with and without milk. */
function blendsAndColdBrew(): Cocktail[] {
  const out: Cocktail[] = [];
  const frappeFlavours = [{ label: '', extra: [] as Ingredient[], drizzle: undefined as string | undefined, taste: 'Frosty · Creamy' },
    { label: 'Caramel', extra: [x('caramel-syrup', '20 ml', 'Caramel syrup')], drizzle: '#C8843C', taste: 'Caramel · Frosty' },
    { label: 'Mocha', extra: [x('chocolate-sauce', '20 ml')], drizzle: '#4A2A1A', taste: 'Chocolatey · Frosty' },
    { label: 'Vanilla', extra: [x('vanilla-syrup', '20 ml', 'Vanilla syrup')], drizzle: undefined, taste: 'Vanilla · Frosty' },
    { label: 'Hazelnut', extra: [x('hazelnut-syrup', '20 ml', 'Hazelnut syrup')], drizzle: '#8A5A34', taste: 'Nutty · Frosty' }];
  for (const flavour of frappeFlavours) {
    const variantOf = slug(`${flavour.label ? `${flavour.label} ` : ''}Frappé`);
    for (const milk of MILKS) {
      const extra = flavour.extra[0];
      out.push(make('coffee', {
        name: `${milk.label ? `${milk.label} ` : ''}${flavour.label ? `${flavour.label} ` : ''}Frappé`, glass: 'tall', liquid: '#C9A27E', taste: flavour.taste, level: [1, 4], flavour: [4, 0, 2, 0, 3],
        ingredients: [x('espresso', '60 ml', 'Espresso'), milkIngredient(milk, '150 ml'), ...flavour.extra, x('simple-syrup', '10 ml', 'Sugar syrup'), x('cream', '40 ml', 'Whipping cream'), ice('Blended')],
        method: [`Pull 60 ml espresso and let it cool for a minute.`, `Blend it with 150 ml ${milk.name}${extra ? `, ${extra.amount} ${extra.name.toLowerCase()}` : ''}, 10 ml sugar syrup and 1 cup of ice for 30 seconds.`,
          'Pour into a tall glass.', `Whip 40 ml cream, spoon it over and add a straw.`],
        look: { whip: true, drizzle: flavour.drizzle, straw: '#3F8F5A', opaque: true },
        description: describe('Espresso blended with milk and ice until thick and frosty, under whipped cream.', milk.label && `Made with ${milk.note}.`), variantOf, variant: milkVariant(milk),
      }));
    }
  }
  out.push(make('coffee', { name: 'Cold Brew', glass: 'highball', liquid: '#3B2416', taste: 'Smooth · Chocolatey', level: [1, 2], flavour: [1, 0, 3, 0, 3],
    ingredients: [x('cold-brew', '120 ml'), staple('Cold water', '80 ml'), ice()], method: ['Fill a tall glass with ice.', 'Pour in 120 ml cold brew concentrate and 80 ml cold water.', 'Stir for 5 seconds.'],
    description: 'Coffee steeped cold overnight: smooth, low in acidity and naturally a little chocolatey.' }));
  for (const milk of MILKS) for (const syrup of [undefined, ...SYRUPS]) {
    out.push(make('coffee', {
      name: `${milk.label ? `${milk.label} ` : ''}${syrup ? `${syrup.label} ` : ''}Cold Brew with Milk`, glass: 'highball', liquid: '#9C7656', taste: syrup ? `${syrup.taste} · Smooth` : 'Smooth · Creamy',
      level: [1, 2], flavour: [syrup ? 3 : 1, 0, 2, 0, 3],
      ingredients: [x('cold-brew', '100 ml'), milkIngredient(milk, '80 ml'), ...syrupIngredients(syrup), ice()],
      method: [...(syrup ? [syrupStep(syrup, 'a tall glass')] : []), 'Fill a tall glass with ice.', 'Pour in 100 ml cold brew concentrate.', `Add 80 ml cold ${milk.name} and stir for 5 seconds.`],
      description: describe('Smooth cold brew softened with cold milk over ice.', milk.label && `Made with ${milk.note}.`, syrup?.note),
      variantOf: 'cold-brew-with-milk', variant: [milkVariant(milk), syrup?.label].filter(Boolean).join(' · '),
    }));
  }
  return out;
}

/** The black coffees and the one-offs. */
const SINGLES: Cocktail[] = [
  make('coffee', { name: 'Espresso', glass: 'espressoCup', liquid: '#B98552', taste: 'Intense · Bittersweet', level: [2, 2], flavour: [0, 1, 4, 0, 0],
    ingredients: [x('espresso', '30 ml', 'Espresso'), staple('Hot water', 'To warm the cup')], method: ['Warm an espresso cup with hot water and tip it out.', 'Pull 30 ml espresso (a single shot) in about 25 seconds.', 'Drink it while the crema is still golden.'],
    description: 'A single shot of espresso with a thick golden crema. Short, strong and the start of everything.' }),
  make('coffee', { name: 'Doppio', glass: 'espressoCup', liquid: '#B07B48', taste: 'Intense · Bold', level: [2, 2], flavour: [0, 1, 5, 0, 0],
    ingredients: [x('espresso', '60 ml', 'Espresso'), staple('Hot water', 'To warm the cup')], method: ['Warm a cup with hot water and tip it out.', 'Pull 60 ml espresso (a double shot) in about 28 seconds.'],
    description: 'A double espresso: twice the coffee, the same short, syrupy pull.' }),
  make('coffee', { name: 'Ristretto', glass: 'espressoCup', liquid: '#A8743F', taste: 'Sweet · Concentrated', level: [2, 2], flavour: [1, 1, 4, 0, 0],
    ingredients: [x('espresso', '20 ml', 'Ristretto'), staple('Hot water', 'To warm the cup')], method: ['Warm an espresso cup with hot water and tip it out.', 'Pull a short 20 ml shot, stopping it at about 15 seconds.'],
    description: 'A shortened espresso: less water, so it’s sweeter, thicker and more intense.' }),
  make('coffee', { name: 'Lungo', glass: 'espressoCup', liquid: '#8A5A34', taste: 'Long · Mellow', level: [2, 2], flavour: [0, 1, 3, 0, 0],
    ingredients: [x('espresso', '60 ml', 'Espresso, pulled long'), staple('Hot water', 'To warm the cup')], method: ['Warm a cup with hot water and tip it out.', 'Pull a single dose long, to 60 ml, in about 35 seconds.'],
    description: 'An espresso pulled long for a bigger, gentler cup with a lighter body.' }),
  make('coffee', { name: 'Long Black', glass: 'cup', liquid: '#5A3826', taste: 'Bold · Clean', level: [2, 3], flavour: [0, 1, 4, 0, 0],
    ingredients: [staple('Hot water', '100 ml'), x('espresso', '60 ml', 'Espresso')], method: ['Pour 100 ml hot water into a cup.', 'Pull 60 ml espresso straight over the water so the crema stays.'],
    description: 'Espresso pulled over hot water so the crema survives. Australia’s black coffee.' }),
  make('coffee', { name: 'Caffè Americano', glass: 'glassMug', liquid: '#4A2C1C', taste: 'Smooth · Bold', level: [2, 3], flavour: [0, 1, 3, 0, 0],
    ingredients: [x('espresso', '60 ml', 'Espresso'), staple('Hot water', '180 ml')], method: ['Pull 60 ml espresso into a mug.', 'Add 180 ml hot water and stir.'],
    description: 'A double shot lengthened with hot water into a big, easy-drinking black coffee.' }),
  make('coffee', { name: 'Iced Long Black', glass: 'highball', liquid: '#3A2418', taste: 'Crisp · Bold', level: [1, 2], flavour: [0, 1, 4, 0, 4],
    ingredients: [staple('Cold water', '120 ml'), x('espresso', '60 ml', 'Espresso'), ice()], method: ['Fill a tall glass with ice and 120 ml cold water.', 'Pull 60 ml espresso over the water.'],
    description: 'Espresso over iced water: clean, bold and very refreshing on a hot day.' }),
  make('coffee', { name: 'Iced Americano', glass: 'highball', liquid: '#3A2418', taste: 'Cool · Bold', level: [1, 2], flavour: [0, 1, 3, 0, 4],
    ingredients: [x('espresso', '60 ml', 'Espresso'), staple('Cold water', '180 ml'), ice()], method: ['Pull 60 ml espresso.', 'Pour it over a tall glass of ice and add 180 ml cold water.', 'Stir for 5 seconds.'],
    description: 'A double shot stretched with cold water over ice. Simple and refreshing.' }),
  make('coffee', { name: 'Affogato', glass: 'rocks', liquid: '#4A2C1C', taste: 'Hot · Cold', level: [1, 2], flavour: [3, 0, 3, 0, 1],
    ingredients: [x('ice-cream', '1 scoop'), x('espresso', '30 ml', 'Espresso')], method: ['Put 1 scoop of vanilla ice cream in a small glass.', 'Pour 30 ml hot espresso over it and eat it straight away.'],
    look: { scoop: '#F5E9C8' }, description: 'A scoop of vanilla ice cream “drowned” in a hot shot of espresso. Dessert and coffee at once.' }),
  make('coffee', { name: 'Vienna Coffee', glass: 'cup', liquid: '#5A3826', taste: 'Creamy · Bold', level: [2, 4], flavour: [2, 0, 3, 0, 0],
    ingredients: [x('espresso', '60 ml', 'Espresso'), staple('Hot water', '80 ml'), x('cream', '50 ml', 'Whipping cream')],
    method: ['Pull 60 ml espresso into a cup with 80 ml hot water.', 'Whip 50 ml cream to soft peaks and spoon it over the coffee.'], look: { whip: true }, garnish: 'Cocoa dust',
    description: 'Strong black coffee under a pillow of whipped cream, the way Vienna’s cafés serve it.' }),
  make('coffee', { name: 'Shakerato', glass: 'coupe', liquid: '#6A4028', taste: 'Frothy · Bittersweet', level: [2, 2], flavour: [2, 0, 3, 0, 3],
    ingredients: [x('espresso', '60 ml', 'Espresso'), x('simple-syrup', '10 ml', 'Sugar syrup'), shake()],
    method: ['Add 60 ml espresso and 10 ml sugar syrup to a shaker.', 'Fill with ice and shake hard for 15 seconds.', 'Strain into a chilled coupe.'], look: { foam: 'froth' },
    description: 'Espresso shaken hard with ice and a little sugar until it’s cold and frothy. Italy’s summer coffee.' }),
  make('coffee', { name: 'Freddo Espresso', glass: 'rocks', liquid: '#5A3826', taste: 'Frothy · Cold', level: [2, 2], flavour: [1, 0, 4, 0, 3],
    ingredients: [x('espresso', '60 ml', 'Espresso'), x('simple-syrup', '5 ml', 'Sugar syrup'), ice()],
    method: ['Blend or shake 60 ml espresso and 5 ml sugar syrup with 2 ice cubes for 10 seconds until frothy.', 'Pour over fresh ice in a small glass.'], look: { foam: 'froth' },
    description: 'The Greek way: a double espresso whipped with ice until frothy, then poured over more ice.' }),
  make('coffee', { name: 'Vietnamese Iced Coffee', glass: 'rocks', liquid: '#3B2416', taste: 'Sweet · Strong', level: [1, 3], flavour: [4, 0, 4, 0, 2],
    ingredients: [x('condensed-milk', '30 ml'), x('espresso', '60 ml', 'Strong coffee'), ice()],
    method: ['Pour 30 ml condensed milk into a glass.', 'Pour 60 ml strong coffee over it and stir until combined.', 'Add ice and stir again.'], look: { sink: '#F1E4C2' },
    description: 'Strong coffee stirred into sweet condensed milk and poured over ice. Bold and sweet.' }),
  make('coffee', { name: 'Mazagran', glass: 'highball', liquid: '#4A2C1C', taste: 'Zesty · Bold', level: [1, 2], flavour: [2, 2, 3, 0, 4],
    ingredients: [x('espresso', '60 ml', 'Espresso'), x('lemon', '15 ml'), x('simple-syrup', '10 ml', 'Sugar syrup'), ice()],
    method: ['Fill a glass with ice.', 'Add 15 ml fresh lemon juice and 10 ml sugar syrup.', 'Pour 60 ml espresso over and stir for 5 seconds.'], garnish: 'Lemon wheel',
    description: 'Iced coffee with lemon and a little sugar, from Portugal. Surprisingly bright and refreshing.' }),
];

export const COFFEE: Cocktail[] = [...SINGLES, ...milkCoffees(), ...hotChocolates(), ...blendsAndColdBrew()];
export const COFFEE_MILKS: Milk[] = MILKS;
