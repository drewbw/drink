import type { Cocktail, Ingredient } from '../cocktails';
import { ice, staple, x, type BarKey, type GlassKey } from '../cocktailLibrary/build';
import { describe, make, milkIngredient, milkVariant, MILKS, slug } from './common';

/** Tea: hot teas (plain, with milk, honey-lemon, ginger), chai and matcha lattes, London fog, golden lattes, bubble tea and iced teas. */
type Tea = { key: BarKey; name: string; bag: string; liquid: string; water: string; mins: number; tag: string; taste: string; glass: GlassKey; about: string; milky?: boolean; herbal?: boolean };
const TEAS: Tea[] = [
  { key: 'black-tea', name: 'English Breakfast Tea', bag: 'English breakfast tea bag', liquid: '#A8571F', water: 'just-boiled', mins: 4, tag: '#8A4B22', taste: 'Malty · Brisk', glass: 'cup', milky: true,
    about: 'A strong, malty black tea that stands up to milk. The everyday cuppa.' },
  { key: 'earl-grey', name: 'Earl Grey Tea', bag: 'Earl Grey tea bag', liquid: '#9A5A2A', water: 'just-boiled', mins: 4, tag: '#4A4A7A', taste: 'Floral · Citrusy', glass: 'cup', milky: true,
    about: 'Black tea scented with bergamot orange: floral, citrusy and elegant.' },
  { key: 'rooibos', name: 'Rooibos Tea', bag: 'rooibos tea bag', liquid: '#B8481E', water: 'just-boiled', mins: 5, tag: '#C0552E', taste: 'Earthy · Sweet', glass: 'cup', milky: true, herbal: true,
    about: 'South African red bush tea: naturally sweet, earthy and caffeine-free.' },
  { key: 'green-tea', name: 'Green Tea', bag: 'green tea bag', liquid: '#C9C77A', water: '80°C', mins: 2, tag: '#6E9A3A', taste: 'Grassy · Light', glass: 'glassMug',
    about: 'Delicate green tea brewed below boiling so it stays sweet and grassy, never bitter.' },
  { key: 'jasmine-tea', name: 'Jasmine Tea', bag: 'jasmine tea bag', liquid: '#D9CF8A', water: '80°C', mins: 3, tag: '#C9B9E2', taste: 'Floral · Delicate', glass: 'glassMug',
    about: 'Green tea scented with jasmine blossoms. Fragrant, soft and calming.' },
  { key: 'peppermint-tea', name: 'Peppermint Tea', bag: 'peppermint tea bag', liquid: '#B9B76A', water: 'just-boiled', mins: 5, tag: '#5FA06A', taste: 'Minty · Soothing', glass: 'glassMug', herbal: true,
    about: 'Cooling, caffeine-free peppermint. Lovely after dinner.' },
  { key: 'chamomile-tea', name: 'Chamomile Tea', bag: 'chamomile tea bag', liquid: '#E3C35A', water: 'just-boiled', mins: 5, tag: '#E8C96A', taste: 'Honeyed · Calming', glass: 'glassMug', herbal: true,
    about: 'Gentle, apple-like chamomile flowers. Caffeine-free and made for winding down.' },
  { key: 'hibiscus-tea', name: 'Hibiscus Tea', bag: 'hibiscus tea bag', liquid: '#A51E3E', water: 'just-boiled', mins: 5, tag: '#B3224A', taste: 'Tart · Fruity', glass: 'glassMug', herbal: true,
    about: 'Deep ruby hibiscus: tart, fruity and caffeine-free, a bit like cranberry.' },
];

function hotTeas(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const tea of TEAS) {
    const base = slug(tea.name);
    const brew = [`Put 1 ${tea.bag} in a ${tea.glass === 'cup' ? 'cup' : 'glass mug'}.`, `Pour over 250 ml ${tea.water} water.`, `Steep for ${tea.mins} minutes, then lift out the bag.`];
    const water = staple('Hot water', '250 ml');
    out.push(make('tea', { name: tea.name, taste: tea.taste, glass: tea.glass, liquid: tea.liquid, level: [1, tea.mins + 1], flavour: [1, tea.key === 'hibiscus-tea' ? 3 : 0, tea.herbal ? 0 : 2, 0, 2],
      ingredients: [x(tea.key, '1 tea bag'), water], method: brew, description: tea.about, look: { tag: tea.tag }, variantOf: base, variant: 'Classic' }));
    if (tea.milky) for (const milk of MILKS) {
      out.push(make('tea', { name: `${tea.name} with ${milk.label ? `${milk.label} Milk` : 'Milk'}`, taste: `${tea.taste.split(' · ')[0]} · Milky`, glass: tea.glass, liquid: '#C49A6C', level: [1, tea.mins + 1], flavour: [1, 0, 1, 0, 1],
        ingredients: [x(tea.key, '1 tea bag'), water, milkIngredient(milk, '40 ml')], method: [...brew, `Stir in 40 ml ${milk.name}.`],
        description: describe(tea.about, milk.label && `Made with ${milk.note}.`), look: { tag: tea.tag }, variantOf: base, variant: milk.label ? `${milk.label} milk` : 'With milk' }));
    }
    if (tea.key !== 'black-tea' && tea.key !== 'earl-grey') {
      out.push(make('tea', { name: `Honey Lemon ${tea.name}`, taste: 'Honeyed · Zesty', glass: tea.glass, liquid: tea.liquid, level: [1, tea.mins + 2], flavour: [3, 2, 1, 0, 3],
        ingredients: [x(tea.key, '1 tea bag'), water, x('honey', '10 ml'), x('lemon', '15 ml')], method: [...brew, 'Stir in 10 ml honey and 15 ml fresh lemon juice.'],
        garnish: 'Lemon wheel', description: describe(tea.about, 'With honey and lemon, which makes it a soothing cold-weather favourite.'), look: { tag: tea.tag }, variantOf: base, variant: 'Honey & lemon' }));
    }
    if (['green-tea', 'rooibos', 'peppermint-tea', 'chamomile-tea'].includes(tea.key)) {
      out.push(make('tea', { name: `Ginger ${tea.name}`, taste: 'Spicy · Warming', glass: tea.glass, liquid: tea.liquid, level: [1, tea.mins + 2], flavour: [1, 0, 1, 0, 3],
        ingredients: [x(tea.key, '1 tea bag'), x('ginger', '3 slices', 'Fresh ginger'), water], method: [`Put 1 ${tea.bag} and 3 slices of fresh ginger in a ${tea.glass === 'cup' ? 'cup' : 'glass mug'}.`, `Pour over 250 ml ${tea.water} water.`, `Steep for ${tea.mins} minutes, then lift out the bag.`],
        description: describe(tea.about, 'With fresh ginger for a warming kick.'), look: { tag: tea.tag }, variantOf: base, variant: 'Ginger' }));
    }
  }
  return out;
}

type Latte = { core: string; liquid: string; taste: string; about: string; mins: number; flavour: [number, number, number, number, number]; extras: Ingredient[]; milkMl: string;
  steps: (milk: string, milkName: string, sweetener?: { ml: string; name: string }) => string[]; look: Cocktail['look']; garnish?: string; iced?: boolean; sweeteners?: boolean };
const SWEETENERS: { label: string; key: BarKey; ml: string; name: string }[] = [{ label: 'Vanilla', key: 'vanilla-syrup', ml: '15 ml', name: 'vanilla syrup' }, { label: 'Honey', key: 'honey', ml: '10 ml', name: 'honey' }];
const LATTES: Latte[] = [
  { core: 'Chai Latte', liquid: '#C9A07A', taste: 'Spiced · Creamy', about: 'Black tea spiced with cinnamon, cardamom and ginger, under steamed milk.', mins: 6, flavour: [3, 0, 1, 0, 1],
    extras: [x('chai', '2 tsp'), staple('Hot water', '60 ml')], milkMl: '200 ml', sweeteners: true, look: { foam: 'milk' }, garnish: 'Grated cinnamon',
    steps: (milk, name, sweet) => ['Steep 2 tsp chai in 60 ml just-boiled water for 4 minutes.', `Strain it into a glass mug${sweet ? ` and stir in ${sweet.ml} ${sweet.name}` : ''}.`, `Steam ${milk} ${name} and pour it over the chai.`, 'Dust with a little cinnamon.'] },
  { core: 'Dirty Chai', liquid: '#A87A55', taste: 'Spiced · Bold', about: 'A chai latte with a shot of espresso: spice and caffeine in one mug.', mins: 6, flavour: [3, 0, 2, 0, 1],
    extras: [x('chai', '2 tsp'), staple('Hot water', '60 ml'), x('espresso', '30 ml', 'Espresso')], milkMl: '180 ml', look: { foam: 'milk', art: 'heart' },
    steps: (milk, name) => ['Steep 2 tsp chai in 60 ml just-boiled water for 4 minutes, then strain into a glass mug.', 'Pull 30 ml espresso into the chai.', `Steam ${milk} ${name} and pour it in, finishing with a heart.`] },
  { core: 'Chai Latte', iced: true, liquid: '#D9B998', taste: 'Spiced · Cool', about: 'Spiced chai and cold milk poured over ice. Like a chai latte for summer.', mins: 6, flavour: [3, 0, 1, 0, 3],
    extras: [x('chai', '2 tsp'), staple('Hot water', '60 ml'), x('honey', '10 ml'), ice()], milkMl: '180 ml', look: { float: '#9C6A3E' },
    steps: (milk, name) => ['Steep 2 tsp chai in 60 ml just-boiled water for 4 minutes, strain and stir in 10 ml honey.', 'Let it cool for a few minutes.', `Fill a tall glass with ice and ${milk} cold ${name}, then pour the chai over.`] },
  { core: 'Matcha Latte', liquid: '#B5CF8A', taste: 'Grassy · Creamy', about: 'Bright green matcha whisked smooth and topped up with steamed milk. Calm, steady energy.', mins: 4, flavour: [2, 0, 2, 0, 2],
    extras: [x('matcha', '1 tsp'), staple('Hot water', '30 ml')], milkMl: '220 ml', sweeteners: true, look: { foam: 'milk', art: 'heart' },
    steps: (milk, name, sweet) => ['Whisk 1 tsp matcha with 30 ml water at 80°C until smooth and frothy.', `Pour it into a glass mug${sweet ? ` with ${sweet.ml} ${sweet.name}` : ''}.`, `Steam ${milk} ${name} and pour it in, finishing with a heart.`] },
  { core: 'Matcha Latte', iced: true, liquid: '#F1EEE3', taste: 'Grassy · Cool', about: 'Cold milk over ice with whisked matcha poured over the top in a bright green layer.', mins: 3, flavour: [2, 0, 2, 0, 4],
    extras: [x('matcha', '1 tsp'), staple('Water', '40 ml'), ice()], milkMl: '200 ml', sweeteners: true, look: { float: '#7FA84A' },
    steps: (milk, name, sweet) => ['Whisk 1 tsp matcha with 40 ml water until smooth.', `Fill a tall glass with ice and pour in ${milk} cold ${name}${sweet ? ` with ${sweet.ml} ${sweet.name}` : ''}.`, 'Pour the matcha slowly over the milk.'] },
  { core: 'London Fog', liquid: '#C8AE90', taste: 'Floral · Velvety', about: 'Earl Grey with vanilla and a deep cap of steamed milk. Soft, floral and cosy.', mins: 6, flavour: [3, 0, 1, 0, 1],
    extras: [x('earl-grey', '1 tea bag'), staple('Hot water', '120 ml'), x('vanilla-syrup', '15 ml', 'Vanilla syrup')], milkMl: '120 ml', look: { foam: 'thick' },
    steps: (milk, name) => ['Steep 1 Earl Grey tea bag in 120 ml just-boiled water for 4 minutes, then lift it out.', 'Stir in 15 ml vanilla syrup.', `Steam ${milk} ${name} until foamy and pour it over the tea.`] },
  { core: 'Turmeric Latte', liquid: '#E8B64A', taste: 'Golden · Warming', about: 'Golden milk: turmeric, ginger, cinnamon and honey warmed into milk. Caffeine-free comfort.', mins: 5, flavour: [3, 0, 1, 0, 1],
    extras: [x('turmeric', '1 tsp'), x('ginger', '2 slices', 'Fresh ginger'), x('honey', '10 ml'), staple('Ground cinnamon', '1 pinch'), staple('Black pepper', '1 pinch')], milkMl: '250 ml', look: { foam: 'milk' }, garnish: 'Grated cinnamon',
    steps: (milk, name) => [`Warm ${milk} ${name} with 1 tsp turmeric, 2 slices of ginger, 1 pinch of cinnamon and 1 pinch of black pepper for 4 minutes.`, 'Whisk in 10 ml honey until frothy.', 'Strain into a glass mug.'] },
  { core: 'Masala Chai', liquid: '#C49A6C', taste: 'Spiced · Sweet', about: 'Stovetop chai the Indian way: black tea simmered with milk, ginger and spices.', mins: 8, flavour: [3, 0, 2, 0, 1],
    extras: [x('black-tea', '2 tea bags'), staple('Water', '150 ml'), x('ginger', '3 slices', 'Fresh ginger'), staple('Cardamom pods, cracked', '3'), staple('Sugar', '2 tsp')], milkMl: '150 ml', look: { foam: 'froth' },
    steps: (milk, name) => ['Simmer 150 ml water with 3 slices of ginger and 3 cracked cardamom pods for 2 minutes.', 'Add 2 tea bags and 2 tsp sugar and simmer for 2 minutes.', `Add ${milk} ${name}, bring back to a gentle boil, then strain into a glass mug.`] },
];

function lattes(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const latte of LATTES) {
    const baseName = `${latte.iced ? 'Iced ' : ''}${latte.core}`;
    for (const milk of MILKS) for (const sweet of [undefined, ...(latte.sweeteners ? SWEETENERS : [])]) {
      const name = `${latte.iced ? 'Iced ' : ''}${milk.label ? `${milk.label} ` : ''}${sweet ? `${sweet.label} ` : ''}${latte.core}`;
      const [s, so, b, bo, f] = latte.flavour;
      out.push(make('tea', { name, taste: latte.taste, glass: latte.iced ? 'highball' : 'glassMug', liquid: latte.liquid, level: [1, latte.mins], flavour: [s + (sweet ? 1 : 0), so, b, bo, f],
        ingredients: [...latte.extras, milkIngredient(milk, latte.milkMl), ...(sweet ? [x(sweet.key, sweet.ml, sweet.label === 'Vanilla' ? 'Vanilla syrup' : 'Honey')] : [])],
        method: latte.steps(latte.milkMl, milk.name, sweet), garnish: latte.garnish, look: latte.look,
        description: describe(latte.about, milk.label && `Made with ${milk.note}.`), variantOf: slug(baseName), variant: [milkVariant(milk), sweet?.label].filter(Boolean).join(' · ') }));
    }
  }
  return out;
}

/** Bubble tea: cooked tapioca pearls in the bottom, a wide straw, and milk tea over ice. */
function boba(): Cocktail[] {
  const out: Cocktail[] = [];
  const kinds = [
    { core: 'Classic Milk Tea Boba', liquid: '#D8B48C', taste: 'Sweet · Chewy', about: 'Strong black tea, milk and a little sugar over ice, with chewy tapioca pearls.',
      extras: [x('black-tea', '2 tea bags'), staple('Hot water', '150 ml'), x('simple-syrup', '20 ml', 'Sugar syrup')], first: 'Steep 2 tea bags in 150 ml just-boiled water for 5 minutes, stir in 20 ml sugar syrup, then let it cool.', look: { pearls: true, straw: '#E94B5B' } },
    { core: 'Brown Sugar Boba', liquid: '#EFE6D6', taste: 'Caramelly · Chewy', about: 'Pearls simmered in brown sugar syrup that streaks down the glass, with cold milk over ice.',
      extras: [staple('Brown sugar', '2 tbsp')], first: 'Simmer the cooked pearls with 2 tbsp brown sugar and a splash of water for 3 minutes until syrupy.', look: { pearls: true, sink: '#6E3B1E', straw: '#E94B5B' } },
    { core: 'Matcha Boba', liquid: '#C9DBA0', taste: 'Grassy · Chewy', about: 'Whisked matcha and cold milk over ice with chewy tapioca pearls.',
      extras: [x('matcha', '1 tsp'), staple('Water', '40 ml'), x('simple-syrup', '15 ml', 'Sugar syrup')], first: 'Whisk 1 tsp matcha with 40 ml water and 15 ml sugar syrup until smooth.', look: { pearls: true, straw: '#3F8F5A' } },
  ];
  for (const kind of kinds) for (const milk of MILKS) {
    out.push(make('tea', { name: `${milk.label ? `${milk.label} ` : ''}${kind.core}`, taste: kind.taste, glass: 'tall', liquid: kind.liquid, level: [2, 30], flavour: [4, 0, 1, 0, 3],
      ingredients: [x('tapioca-pearls', '60 g'), ...kind.extras, milkIngredient(milk, '150 ml'), ice()],
      method: ['Boil 60 g tapioca pearls for 15 minutes, then let them rest for 10 minutes and drain.', kind.first, 'Spoon the pearls into a tall glass and fill it with ice.',
        `Pour in 150 ml cold ${milk.name}${kind.core === 'Brown Sugar Boba' ? '' : ' and the tea'}, then add a wide straw.`],
      look: kind.look, description: describe(kind.about, milk.label && `Made with ${milk.note}.`), variantOf: slug(kind.core), variant: milkVariant(milk) }));
  }
  return out;
}

/** Iced teas: brewed strong, cooled, and poured over ice with fruit or herbs. */
function icedTeas(): Cocktail[] {
  const brew = (bags: string, key: BarKey, name: string, time: number) => `Steep ${bags} ${name} in 200 ml just-boiled water for ${time} minutes, then let it cool.`;
  const list: { name: string; key: BarKey; teaName: string; liquid: string; taste: string; add: Ingredient[]; addStep: string; garnish?: string; about: string; sweet: number; sour: number }[] = [
    { name: 'Lemon Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#C77A2E', taste: 'Brisk · Lemony', add: [x('lemon', '20 ml'), x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Stir in 20 ml fresh lemon juice and 15 ml sugar syrup.', garnish: 'Lemon wheel', about: 'Classic black iced tea with fresh lemon and a little sugar.', sweet: 2, sour: 2 },
    { name: 'Peach Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#D98A3E', taste: 'Peachy · Brisk', add: [x('peach-juice', '60 ml')], addStep: 'Stir in 60 ml peach nectar.', garnish: 'Mint sprig', about: 'Black tea with sweet peach nectar over ice. A summer staple.', sweet: 3, sour: 1 },
    { name: 'Raspberry Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#B8443E', taste: 'Berry · Brisk', add: [x('raspberries', '8'), x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Muddle 8 raspberries with 15 ml sugar syrup in the glass.', garnish: 'Raspberries', about: 'Black tea poured over crushed fresh raspberries.', sweet: 3, sour: 2 },
    { name: 'Mint Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#B87430', taste: 'Minty · Brisk', add: [x('mint', '8 leaves', 'Mint leaves'), x('simple-syrup', '10 ml', 'Sugar syrup')], addStep: 'Bruise 8 mint leaves with 10 ml sugar syrup in the glass.', garnish: 'Mint sprig', about: 'Black iced tea with fresh mint. Cool and clean.', sweet: 2, sour: 0 },
    { name: 'Passion Fruit Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#D6893A', taste: 'Tropical · Tangy', add: [x('passion-fruit', '1'), x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Scoop the pulp of 1 passion fruit into the glass with 15 ml sugar syrup.', garnish: 'Lemon wheel', about: 'Black tea with tangy passion fruit pulp.', sweet: 3, sour: 2 },
    { name: 'Mango Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#E39A3A', taste: 'Tropical · Smooth', add: [x('mango-juice', '60 ml')], addStep: 'Stir in 60 ml mango juice.', garnish: 'Mint sprig', about: 'Black iced tea sweetened with ripe mango juice. Smooth, tropical and easy.', sweet: 3, sour: 0 },
    { name: 'Strawberry Iced Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#C55A48', taste: 'Fruity · Brisk', add: [x('strawberries', '4'), x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Muddle 4 strawberries with 15 ml sugar syrup in the glass.', garnish: 'Strawberry', about: 'Black tea poured over crushed fresh strawberries. Fruity, bright and summery.', sweet: 3, sour: 1 },
    { name: 'Honey Lemon Iced Green Tea', key: 'green-tea', teaName: 'green tea bags', liquid: '#D6D99A', taste: 'Light · Zesty', add: [x('honey', '15 ml'), x('lemon', '20 ml')], addStep: 'Stir in 15 ml honey while warm, then 20 ml fresh lemon juice.', garnish: 'Lemon wheel', about: 'Green tea with honey and lemon over ice.', sweet: 2, sour: 2 },
    { name: 'Mint Iced Green Tea', key: 'green-tea', teaName: 'green tea bags', liquid: '#D2D594', taste: 'Minty · Light', add: [x('mint', '8 leaves', 'Mint leaves'), x('honey', '10 ml')], addStep: 'Bruise 8 mint leaves with 10 ml honey in the glass.', garnish: 'Mint sprig', about: 'Cool green tea with fresh mint and a little honey. Clean and refreshing.', sweet: 2, sour: 0 },
    { name: 'Cucumber Iced Green Tea', key: 'green-tea', teaName: 'green tea bags', liquid: '#DCDFA8', taste: 'Fresh · Light', add: [x('cucumber', '4 slices'), x('lime', '10 ml')], addStep: 'Add 4 slices of cucumber and 10 ml fresh lime juice to the glass.', garnish: 'Cucumber slice', about: 'Green tea with cucumber and lime. Spa-water fresh.', sweet: 1, sour: 1 },
    { name: 'Peach Iced Green Tea', key: 'green-tea', teaName: 'green tea bags', liquid: '#E0C27A', taste: 'Peachy · Light', add: [x('peach-juice', '60 ml')], addStep: 'Stir in 60 ml peach nectar.', garnish: 'Mint sprig', about: 'Light green tea and sweet peach nectar poured over ice.', sweet: 3, sour: 0 },
    { name: 'Passion Fruit Iced Green Tea', key: 'green-tea', teaName: 'green tea bags', liquid: '#E1C46A', taste: 'Tropical · Light', add: [x('passion-fruit', '1'), x('honey', '10 ml')], addStep: 'Scoop the pulp of 1 passion fruit into the glass with 10 ml honey.', garnish: 'Lime wheel', about: 'Light green tea with tangy passion fruit pulp and a touch of honey.', sweet: 2, sour: 2 },
    { name: 'Iced Hibiscus Tea', key: 'hibiscus-tea', teaName: 'hibiscus tea bags', liquid: '#A51E3E', taste: 'Tart · Fruity', add: [x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Stir in 15 ml sugar syrup.', garnish: 'Lime wheel', about: 'Ruby-red hibiscus over ice. Tart, fruity and caffeine-free.', sweet: 2, sour: 3 },
    { name: 'Hibiscus Lime Cooler', key: 'hibiscus-tea', teaName: 'hibiscus tea bags', liquid: '#B02A4A', taste: 'Tart · Fresh', add: [x('lime', '20 ml'), x('mint', '6 leaves', 'Mint leaves'), x('simple-syrup', '15 ml', 'Sugar syrup')], addStep: 'Bruise 6 mint leaves in the glass with 20 ml fresh lime juice and 15 ml sugar syrup.', garnish: 'Mint sprig', about: 'Iced hibiscus with fresh lime and mint. Tart, ruby red and caffeine-free.', sweet: 2, sour: 4 },
    { name: 'Ginger Hibiscus Iced Tea', key: 'hibiscus-tea', teaName: 'hibiscus tea bags', liquid: '#9E2440', taste: 'Tart · Spicy', add: [x('ginger', '3 slices', 'Fresh ginger'), x('honey', '15 ml')], addStep: 'Brew the tea with 3 slices of ginger and stir in 15 ml honey.', garnish: 'Lime wheel', about: 'Hibiscus brewed with fresh ginger and honey, then poured over ice.', sweet: 2, sour: 3 },
    { name: 'Iced Rooibos with Orange', key: 'rooibos', teaName: 'rooibos tea bags', liquid: '#C0552E', taste: 'Earthy · Citrusy', add: [x('orange-juice', '50 ml'), x('honey', '10 ml')], addStep: 'Stir in 50 ml orange juice and 10 ml honey.', garnish: 'Orange slice', about: 'Naturally sweet rooibos with orange over ice. Caffeine-free.', sweet: 3, sour: 1 },
    { name: 'Vanilla Iced Rooibos', key: 'rooibos', teaName: 'rooibos tea bags', liquid: '#C0552E', taste: 'Earthy · Sweet', add: [x('vanilla-syrup', '15 ml', 'Vanilla syrup')], addStep: 'Stir in 15 ml vanilla syrup.', garnish: null as unknown as string, about: 'Rooibos and vanilla over ice. Like dessert, without the caffeine.', sweet: 3, sour: 0 },
    { name: 'Southern Sweet Tea', key: 'black-tea', teaName: 'black tea bags', liquid: '#B5651F', taste: 'Sweet · Brisk', add: [x('simple-syrup', '40 ml', 'Sugar syrup')], addStep: 'Stir in 40 ml sugar syrup while the tea is warm.', garnish: 'Lemon wheel', about: 'Strong, very sweet black tea over ice, the way the American South drinks it.', sweet: 5, sour: 0 },
  ];
  return list.map((tea) => make('tea', { name: tea.name, taste: tea.taste, glass: 'highball', liquid: tea.liquid, level: [1, 10], flavour: [tea.sweet, tea.sour, 1, 0, 4],
    ingredients: [x(tea.key, '2 tea bags'), staple('Hot water', '200 ml'), ...tea.add, ice()],
    method: [brew('2', tea.key, tea.teaName, tea.key === 'green-tea' ? 3 : 5), tea.addStep, 'Fill a tall glass with ice and pour the cooled tea over.'],
    garnish: tea.garnish || null, description: tea.about }));
}

const EXTRAS: Cocktail[] = [
  make('tea', { name: 'Traditional Matcha', taste: 'Grassy · Umami', glass: 'cup', liquid: '#7FA84A', level: [2, 3], flavour: [0, 0, 3, 0, 2],
    ingredients: [x('matcha', '1 tsp'), staple('Hot water', '70 ml')], method: ['Sift 1 tsp matcha into a bowl or cup.', 'Add 70 ml water at 80°C.', 'Whisk briskly in a zigzag for 20 seconds until frothy.'],
    look: { foam: 'froth' }, description: 'Matcha whisked with hot water until frothy, the traditional Japanese way. Grassy and calm.' }),
  make('tea', { name: 'Moroccan Mint Tea', taste: 'Minty · Sweet', glass: 'glassMug', liquid: '#C7C98A', level: [1, 6], flavour: [3, 0, 1, 0, 4],
    ingredients: [x('green-tea', '1 tea bag'), x('mint', '10 leaves', 'Mint leaves'), staple('Sugar', '2 tsp'), staple('Hot water', '250 ml')],
    method: ['Put 1 green tea bag, 10 mint leaves and 2 tsp sugar in a glass.', 'Pour over 250 ml water at 80°C.', 'Steep for 3 minutes, then lift out the tea bag.'], garnish: 'Big mint sprig',
    description: 'Green tea poured over a fistful of fresh mint and sugar. Sweet, fresh and very soothing.' }),
  make('tea', { name: 'Lemon, Ginger & Honey', taste: 'Soothing · Zesty', glass: 'glassMug', liquid: '#E6C86A', level: [1, 5], flavour: [3, 3, 0, 0, 3],
    ingredients: [x('lemon', '20 ml'), x('ginger', '3 slices', 'Fresh ginger'), x('honey', '15 ml'), staple('Hot water', '250 ml')],
    method: ['Put 3 slices of fresh ginger in a mug and pour over 250 ml just-boiled water.', 'Steep for 4 minutes.', 'Stir in 15 ml honey and 20 ml fresh lemon juice.'], garnish: 'Lemon wheel',
    description: 'Hot water with fresh ginger, lemon and honey. The thing you want when you have a cold.' }),
  make('tea', { name: 'Hong Kong Milk Tea', taste: 'Strong · Silky', glass: 'cup', liquid: '#B88A5E', level: [2, 8], flavour: [3, 0, 3, 0, 0],
    ingredients: [x('black-tea', '2 tea bags'), staple('Water', '200 ml'), x('condensed-milk', '30 ml')],
    method: ['Simmer 2 tea bags in 200 ml water for 5 minutes until very strong.', 'Stir 30 ml condensed milk into a cup.', 'Pour the tea through a strainer into the cup and stir.'],
    description: 'Very strong black tea silky with condensed milk, Hong Kong cha chaan teng style.' }),
  make('tea', { name: 'Thai Iced Tea', taste: 'Sweet · Creamy', glass: 'highball', liquid: '#E8954A', level: [1, 10], flavour: [4, 0, 2, 0, 3],
    ingredients: [x('black-tea', '2 tea bags'), staple('Hot water', '200 ml'), x('condensed-milk', '30 ml'), x('milk', '40 ml', 'Full-cream milk'), ice()],
    method: ['Steep 2 tea bags in 200 ml just-boiled water for 5 minutes.', 'Stir in 30 ml condensed milk and let it cool.', 'Pour over a tall glass of ice and float 40 ml full-cream milk over the tea.'],
    look: { float: '#F2E6D2' }, description: 'Strong, sweet tea with condensed milk over ice, finished with a creamy float of milk.' }),
];

export const TEA: Cocktail[] = [...hotTeas(), ...lattes(), ...boba(), ...icedTeas(), ...EXTRAS];
