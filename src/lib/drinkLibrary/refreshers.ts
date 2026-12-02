import type { Cocktail, Ingredient } from '../cocktails';
import { ice, staple, x, type BarKey } from '../cocktailLibrary/build';
import { describe, make, slug } from './common';

/** Refreshers: lemonades, Italian sodas, agua frescas, infused waters, coolers, kombucha drinks, mocktails and sodas. */

// ---- Lemonades: fresh lemon, sugar and a flavour; still, sparkling or frozen. ----
const LEMONADES: { label: string; add: Ingredient[]; addStep?: string; liquid: string; garnish: string; taste: string; frozen?: boolean; sour?: Ingredient; sweet?: Ingredient }[] = [
  { label: 'Fresh', add: [], liquid: '#F4EBB0', garnish: 'Lemon wheel and mint sprig', taste: 'Zesty · Sweet', frozen: true },
  { label: 'Pink', add: [x('raspberries', '6')], addStep: 'Muddle 6 raspberries in the glass first.', liquid: '#F2A7B2', garnish: 'Raspberries', taste: 'Berry · Zesty' },
  { label: 'Strawberry', add: [x('strawberries', '5')], addStep: 'Muddle 5 hulled strawberries in the glass first.', liquid: '#F08A8E', garnish: 'Strawberry', taste: 'Fruity · Zesty', frozen: true },
  { label: 'Mint', add: [x('mint', '10 leaves', 'Mint leaves')], addStep: 'Bruise 10 mint leaves in the glass first.', liquid: '#E8EDB0', garnish: 'Mint sprig', taste: 'Minty · Zesty' },
  { label: 'Ginger', add: [x('ginger', '4 slices', 'Fresh ginger')], addStep: 'Muddle 4 slices of fresh ginger in the glass first.', liquid: '#F1E2A6', garnish: 'Lemon wheel', taste: 'Spicy · Zesty' },
  { label: 'Basil', add: [x('basil', '6 leaves', 'Basil leaves')], addStep: 'Bruise 6 basil leaves in the glass first.', liquid: '#E6EBA8', garnish: 'Basil leaf', taste: 'Herbal · Zesty' },
  { label: 'Cucumber', add: [x('cucumber', '4 slices')], addStep: 'Muddle 4 slices of cucumber in the glass first.', liquid: '#E8EFC0', garnish: 'Cucumber slice', taste: 'Fresh · Zesty' },
  { label: 'Watermelon', add: [x('watermelon', '150 g')], addStep: 'Muddle 150 g watermelon in the glass first.', liquid: '#F39A9E', garnish: 'Watermelon wedge', taste: 'Juicy · Zesty', frozen: true },
  { label: 'Passion Fruit', add: [x('passion-fruit', '1')], addStep: 'Scoop the pulp of 1 passion fruit into the glass first.', liquid: '#F2CF6A', garnish: 'Lemon wheel', taste: 'Tropical · Zesty', frozen: true },
  { label: 'Mango', add: [x('mango-juice', '60 ml')], addStep: 'Pour 60 ml mango juice into the glass first.', liquid: '#F4C25A', garnish: 'Lemon wheel', taste: 'Tropical · Sweet', frozen: true },
  { label: 'Peach', add: [x('peach-juice', '60 ml')], addStep: 'Pour 60 ml peach nectar into the glass first.', liquid: '#F5C08A', garnish: 'Mint sprig', taste: 'Peachy · Zesty', frozen: true },
  { label: 'Blueberry', add: [x('blueberries', '60 g')], addStep: 'Muddle 60 g blueberries in the glass first.', liquid: '#B88AB8', garnish: 'Blueberries', taste: 'Berry · Zesty' },
  { label: 'Blackberry', add: [x('blackberries', '6')], addStep: 'Muddle 6 blackberries in the glass first.', liquid: '#A8607A', garnish: 'Blackberries', taste: 'Berry · Tart' },
  { label: 'Rosemary', add: [x('rosemary', '1 sprig')], addStep: 'Bruise 1 sprig of rosemary in the glass first.', liquid: '#EEEDB8', garnish: 'Rosemary sprig', taste: 'Herbal · Zesty' },
  { label: 'Pineapple', add: [x('pineapple-juice', '60 ml')], addStep: 'Pour 60 ml pineapple juice into the glass first.', liquid: '#F4DE7A', garnish: 'Pineapple wedge', taste: 'Tropical · Zesty' },
  { label: 'Kiwi', add: [x('kiwi', '1')], addStep: 'Muddle 1 peeled kiwi fruit in the glass first.', liquid: '#D6E49A', garnish: 'Kiwi slice', taste: 'Tangy · Fresh' },
  { label: 'Honey', add: [], liquid: '#F1E2A0', garnish: 'Lemon wheel', taste: 'Honeyed · Zesty', sweet: x('honey', '30 ml') },
  { label: 'Lime', add: [], liquid: '#E3EEB0', garnish: 'Lime wheel', taste: 'Zesty · Sharp', sour: x('lime', '60 ml') },
];
function lemonades(): Cocktail[] {
  const out: Cocktail[] = [];
  for (const flavour of LEMONADES) {
    const base = flavour.label === 'Lime' ? 'Limeade' : `${flavour.label} Lemonade`;
    const sour = flavour.sour ?? x('lemon', '60 ml');
    const sweet = flavour.sweet ?? x('simple-syrup', '40 ml', 'Sugar syrup');
    const sourText = `${sour.amount} fresh ${flavour.sour ? 'lime' : 'lemon'} juice`, sweetText = `${sweet.amount} ${flavour.sweet ? 'honey' : 'sugar syrup'}`;
    for (const style of ['Still', 'Sparkling', 'Frozen'] as const) {
      if (style === 'Frozen' && !flavour.frozen) continue;
      const name = style === 'Still' ? base : `${style} ${base}`;
      const top: BarKey = style === 'Sparkling' ? 'soda-water' : 'sparkling-water';
      out.push(make('refresher', {
        name, taste: style === 'Frozen' ? `${flavour.taste.split(' · ')[0]} · Frosty` : flavour.taste, glass: 'highball', liquid: flavour.liquid, level: [1, style === 'Frozen' ? 4 : 3],
        flavour: [3, 4, 0, 0, 5],
        ingredients: [sour, sweet, ...flavour.add, ...(style === 'Still' ? [staple('Cold water', '200 ml'), ice()] : style === 'Sparkling' ? [x(top, '200 ml'), ice()] : [staple('Cold water', '100 ml'), ice('Blended')])],
        method: style === 'Frozen'
          ? [`Add ${sourText}, ${sweetText}${flavour.add.length ? ` and ${flavour.add.map((item) => `${item.amount} ${item.name.toLowerCase()}`).join(', ')}` : ''} to a blender.`, 'Add 100 ml cold water and 2 cups of ice.', 'Blend for 30 seconds until slushy and pour into a tall glass.']
          : [...(flavour.addStep ? [flavour.addStep] : []), `Add ${sourText} and ${sweetText} to a tall glass and stir.`, 'Fill the glass with ice.', style === 'Still' ? 'Pour in 200 ml cold water and stir.' : 'Pour in 200 ml soda water and stir gently.'],
        garnish: flavour.garnish, look: style === 'Frozen' ? { opaque: true, straw: '#F2C14E' } : undefined,
        description: describe(`${flavour.label === 'Fresh' ? 'Real' : flavour.label} ${flavour.label === 'Lime' ? 'limeade' : 'lemonade'}${flavour.label === 'Fresh' ? ': fresh lemon, sugar and cold water' : ' made with fresh juice and a little sugar'}.`,
          style === 'Sparkling' ? 'Topped with soda for fizz.' : style === 'Frozen' ? 'Blended with ice into a slushie.' : 'Tart, sweet and properly refreshing.'),
        variantOf: slug(base), variant: style,
      }));
    }
  }
  return out;
}

// ---- Italian sodas: syrup or fruit, soda water, and (cremosa) cream with whipped cream. ----
const SODAS: { label: string; add: Ingredient[]; text: string; sink: string }[] = [
  { label: 'Vanilla', add: [x('vanilla-syrup', '30 ml', 'Vanilla syrup')], text: '30 ml vanilla syrup', sink: '#E8D3A6' },
  { label: 'Caramel', add: [x('caramel-syrup', '30 ml', 'Caramel syrup')], text: '30 ml caramel syrup', sink: '#C8843C' },
  { label: 'Hazelnut', add: [x('hazelnut-syrup', '30 ml', 'Hazelnut syrup')], text: '30 ml hazelnut syrup', sink: '#B98A55' },
  { label: 'Strawberry', add: [x('strawberries', '5'), x('simple-syrup', '20 ml', 'Sugar syrup')], text: '5 muddled strawberries and 20 ml sugar syrup', sink: '#D9404E' },
  { label: 'Raspberry', add: [x('raspberries', '8'), x('simple-syrup', '20 ml', 'Sugar syrup')], text: '8 muddled raspberries and 20 ml sugar syrup', sink: '#C42D52' },
  { label: 'Blueberry', add: [x('blueberries', '60 g'), x('simple-syrup', '20 ml', 'Sugar syrup')], text: '60 g muddled blueberries and 20 ml sugar syrup', sink: '#5A4A9A' },
  { label: 'Passion Fruit', add: [x('passion-fruit', '1'), x('simple-syrup', '20 ml', 'Sugar syrup')], text: 'the pulp of 1 passion fruit and 20 ml sugar syrup', sink: '#E8A21A' },
  { label: 'Mango', add: [x('mango-juice', '60 ml'), x('simple-syrup', '10 ml', 'Sugar syrup')], text: '60 ml mango juice and 10 ml sugar syrup', sink: '#F4B23A' },
  { label: 'Peach', add: [x('peach-juice', '60 ml')], text: '60 ml peach nectar', sink: '#F5A77A' },
  { label: 'Lime', add: [x('lime-cordial', '30 ml')], text: '30 ml lime cordial', sink: '#B5D457' },
  { label: 'Orange', add: [x('orange-juice', '60 ml'), x('simple-syrup', '10 ml', 'Sugar syrup')], text: '60 ml orange juice and 10 ml sugar syrup', sink: '#F2A03A' },
  { label: 'Watermelon', add: [x('watermelon', '100 g'), x('simple-syrup', '15 ml', 'Sugar syrup')], text: '100 g muddled watermelon and 15 ml sugar syrup', sink: '#EF5566' },
  { label: 'Pomegranate', add: [x('grenadine', '30 ml')], text: '30 ml grenadine', sink: '#B81D34' },
];
const italianSodas = SODAS.flatMap((soda) => [false, true].map((cream) => make('refresher', {
  name: `${soda.label} Italian ${cream ? 'Cream ' : ''}Soda`, taste: cream ? 'Creamy · Fizzy' : 'Sweet · Fizzy', glass: 'highball', liquid: '#F3F1E6', level: [1, 3], flavour: [4, 1, 0, 0, 4],
  ingredients: [...soda.add, x('soda-water', '200 ml'), ...(cream ? [x('cream', '30 ml', 'Cream')] : []), ice()],
  method: [`Add ${soda.text} to a tall glass.`, 'Fill the glass with ice.', 'Pour in 200 ml soda water.', ...(cream ? ['Float 30 ml cream on the drink and let it swirl down.'] : [])],
  look: cream ? { sink: soda.sink, float: '#FBF6EA' } : { sink: soda.sink },
  description: describe(`${soda.label} and soda water over ice, the colour settled at the bottom.`, cream ? 'Finished with a swirl of cream, Italian cremosa style.' : 'Light, fizzy and fun.'),
  variantOf: slug(`${soda.label} Italian Soda`), variant: cream ? 'Cremosa' : 'Classic',
})));

// ---- Agua frescas, infused waters, coolers, kombucha and the rest. ----
const fresca = (label: string, fruit: Ingredient, fruitText: string, liquid: string, garnish: string): Cocktail => make('refresher', {
  name: `${label} Agua Fresca`, taste: 'Juicy · Light', glass: 'highball', liquid, level: [1, 5], flavour: [3, 2, 0, 0, 5],
  ingredients: [fruit, x('lime', '15 ml'), x('simple-syrup', '15 ml', 'Sugar syrup'), staple('Cold water', '150 ml'), ice()],
  method: [`Blend ${fruitText} with 150 ml cold water until smooth.`, 'Strain into a jug and stir in 15 ml fresh lime juice and 15 ml sugar syrup.', 'Pour over ice in a tall glass.'],
  garnish, look: { opaque: true }, description: `${label} blended with water, lime and a little sugar. Mexico’s light, fruity cooler.`,
});
const FRESCAS = [
  fresca('Watermelon', x('watermelon', '300 g'), '300 g watermelon', '#F27A86', 'Mint sprig'),
  fresca('Strawberry', x('strawberries', '8'), '8 hulled strawberries', '#F08A8E', 'Strawberry'),
  fresca('Mango', x('mango', '1'), 'the flesh of 1 mango', '#F4C25A', 'Lime wheel'),
  fresca('Pineapple', x('pineapple', '200 g'), '200 g pineapple', '#F4DE7A', 'Pineapple wedge'),
  fresca('Kiwi', x('kiwi', '3'), '3 peeled kiwi fruit', '#C2D87A', 'Kiwi slice'),
  fresca('Cucumber Lime', x('cucumber', '1/2'), '1/2 cucumber', '#DCEBB8', 'Cucumber slice'),
  make('refresher', { name: 'Agua de Jamaica', taste: 'Tart · Floral', glass: 'highball', liquid: '#A51E3E', level: [1, 15], flavour: [3, 3, 0, 0, 5],
    ingredients: [x('hibiscus-tea', '3 tea bags'), staple('Hot water', '400 ml'), x('simple-syrup', '40 ml', 'Sugar syrup'), x('lime', '15 ml'), ice()],
    method: ['Steep 3 hibiscus tea bags in 400 ml just-boiled water for 10 minutes.', 'Stir in 40 ml sugar syrup and 15 ml fresh lime juice, then let it cool.', 'Pour over ice in tall glasses.'], garnish: 'Lime wheel',
    description: 'Hibiscus brewed strong, sweetened and chilled. Ruby red, tart and floral, the Mexican way.' }),
  make('refresher', { name: 'Horchata', taste: 'Creamy · Spiced', glass: 'highball', liquid: '#F1E6D2', level: [2, 15], flavour: [4, 0, 0, 0, 3],
    ingredients: [staple('White rice, soaked overnight', '100 g'), x('milk', '200 ml', 'Full-cream milk'), staple('Cold water', '400 ml'), x('simple-syrup', '40 ml', 'Sugar syrup'), staple('Ground cinnamon', '1 tsp'), ice()],
    method: ['Blend the soaked rice with 400 ml cold water and 1 tsp cinnamon for 1 minute.', 'Strain through a fine sieve into a jug.', 'Stir in 200 ml full-cream milk and 40 ml sugar syrup.', 'Pour over ice.'], garnish: 'Grated cinnamon',
    look: { opaque: true }, description: 'Rice, cinnamon and milk blended into a sweet, creamy cooler. Mexico’s favourite.' }),
];

const water = (name: string, a: Ingredient, aText: string, b: Ingredient, bText: string, garnish: string, about: string, extra?: Ingredient): Cocktail => make('refresher', {
  name, taste: 'Light · Fresh', glass: 'jar', liquid: '#EEF3F2', level: [1, 3], flavour: [1, 1, 0, 0, 5],
  ingredients: [a, b, ...(extra ? [extra] : []), staple('Cold water', '500 ml'), ice()],
  method: [`Put ${aText} and ${bText} in a jug or jar.`, 'Add ice and 500 ml cold water.', 'Leave for 10 minutes for the flavour to come through, then pour.'], garnish, description: about,
});
const WATERS = [
  water('Cucumber Mint Water', x('cucumber', '5 slices'), '5 slices of cucumber', x('mint', '6 leaves', 'Mint leaves'), '6 mint leaves', 'Cucumber slice', 'Water with cucumber and mint. Spa-day fresh and barely there.'),
  water('Lemon Ginger Water', x('lemon', '3 slices', 'Lemon slices'), '3 lemon slices', x('ginger', '3 slices', 'Fresh ginger'), '3 slices of ginger', 'Lemon wheel', 'Water with lemon and fresh ginger. Zingy and clean.'),
  water('Strawberry Basil Water', x('strawberries', '4'), '4 sliced strawberries', x('basil', '4 leaves', 'Basil leaves'), '4 basil leaves', 'Strawberry', 'Water with strawberries and basil. Sweet, green and pretty.'),
  water('Orange Rosemary Water', x('orange', '3 slices', 'Orange slices'), '3 orange slices', x('rosemary', '1 sprig'), '1 sprig of rosemary', 'Orange wheel', 'Water with orange and rosemary. Bright and a little woody.'),
  water('Watermelon Mint Water', x('watermelon', '100 g'), '100 g watermelon chunks', x('mint', '6 leaves', 'Mint leaves'), '6 mint leaves', 'Watermelon wedge', 'Water with watermelon and mint. Summer, very lightly.'),
  water('Pineapple Mint Water', x('pineapple', '80 g'), '80 g pineapple chunks', x('mint', '6 leaves', 'Mint leaves'), '6 mint leaves', 'Pineapple wedge', 'Water with pineapple and mint. Tropical and light.'),
  water('Lime Cucumber Water', x('lime', '3 slices', 'Lime slices'), '3 lime slices', x('cucumber', '4 slices'), '4 slices of cucumber', 'Lime wheel', 'Water with lime and cucumber. Crisp and cooling.'),
  water('Berry Lemon Water', x('mixed-berries', '60 g'), '60 g frozen mixed berries', x('lemon', '3 slices', 'Lemon slices'), '3 lemon slices', 'Blueberries', 'Water with berries and lemon. A hint of colour and sweetness.'),
  water('Apple Cinnamon Water', x('apple', '6 slices', 'Apple slices'), '6 apple slices', x('honey', '5 ml'), '5 ml honey', 'Cinnamon stick', 'Water with apple, a cinnamon stick and a touch of honey. Cosy, but cold.', staple('Cinnamon stick', '1')),
  water('Grapefruit Rosemary Water', x('grapefruit', '3 slices', 'Grapefruit slices'), '3 grapefruit slices', x('rosemary', '1 sprig'), '1 sprig of rosemary', 'Grapefruit wedge', 'Water with grapefruit and rosemary. Sharp, herbal and refreshing.'),
];

type Long = { name: string; parts: Ingredient[]; steps: string[]; liquid: string; taste: string; garnish?: string; about: string; flavour: [number, number, number, number, number]; glass?: 'highball' | 'wine' | 'rocks' | 'coupe'; look?: Cocktail['look'] };
const LONGS: Long[] = [
  { name: 'Cucumber Mint Spritzer', parts: [x('cucumber', '4 slices'), x('mint', '8 leaves', 'Mint leaves'), x('lime', '15 ml'), x('simple-syrup', '15 ml', 'Sugar syrup'), x('soda-water', '150 ml'), ice()],
    steps: ['Muddle 4 slices of cucumber and 8 mint leaves with 15 ml fresh lime juice and 15 ml sugar syrup.', 'Fill the glass with ice.', 'Pour in 150 ml soda water and stir.'], liquid: '#E6EFD0', taste: 'Fresh · Minty', garnish: 'Cucumber slice and mint sprig', about: 'Cucumber, mint and lime lengthened with soda. Clean, green and very cooling.', flavour: [2, 2, 0, 0, 5] },
  { name: 'Apple Ginger Fizz', parts: [x('apple-juice', '100 ml'), x('ginger-ale', '100 ml'), x('lemon', '10 ml'), ice()], steps: ['Fill a tall glass with ice.', 'Pour in 100 ml apple juice and 10 ml fresh lemon juice.', 'Add 100 ml ginger ale and stir gently.'],
    liquid: '#EAD58A', taste: 'Crisp · Spicy', garnish: 'Lemon wheel', about: 'Apple juice and ginger ale with a squeeze of lemon. Crisp and gently spicy.', flavour: [3, 1, 0, 0, 4] },
  { name: 'Orange Soda Spritz', parts: [x('orange-juice', '80 ml'), x('soda-water', '120 ml'), x('bitters', '2 dashes'), ice()], steps: ['Fill a wine glass with ice.', 'Add 80 ml orange juice and 2 dashes of bitters.', 'Pour in 120 ml soda water.'],
    liquid: '#F4B25A', taste: 'Bittersweet · Bubbly', garnish: 'Orange slice', about: 'Orange juice, soda and a couple of dashes of bitters. The spritz, without the Aperol.', flavour: [3, 2, 1, 0, 4], glass: 'wine' },
  { name: 'Cranberry Lime Fizz', parts: [x('cranberry-juice', '100 ml'), x('lime', '15 ml'), x('soda-water', '100 ml'), ice()], steps: ['Fill a tall glass with ice.', 'Add 100 ml cranberry juice and 15 ml fresh lime juice.', 'Pour in 100 ml soda water.'],
    liquid: '#C8475E', taste: 'Tart · Fizzy', garnish: 'Lime wheel', about: 'Cranberry, lime and soda. Tart, ruby red and endlessly refreshing.', flavour: [2, 3, 0, 0, 4] },
  { name: 'Pomegranate Fizz', parts: [x('grenadine', '20 ml'), x('lime', '15 ml'), x('soda-water', '200 ml'), ice()], steps: ['Add 20 ml grenadine and 15 ml fresh lime juice to a tall glass.', 'Fill with ice.', 'Pour in 200 ml soda water.'],
    liquid: '#E8869A', taste: 'Sweet · Fizzy', garnish: 'Lime wheel', about: 'Grenadine and lime with soda: pink, fizzy and simple.', flavour: [4, 2, 0, 0, 4], look: { sink: '#B81D34' } },
  { name: 'Passion Fruit Fizz', parts: [x('passion-fruit', '1'), x('lime', '10 ml'), x('simple-syrup', '15 ml', 'Sugar syrup'), x('soda-water', '200 ml'), ice()],
    steps: ['Scoop the pulp of 1 passion fruit into a tall glass with 10 ml fresh lime juice and 15 ml sugar syrup.', 'Fill with ice.', 'Pour in 200 ml soda water and stir.'], liquid: '#F2CF6A', taste: 'Tropical · Fizzy', garnish: 'Lime wheel', about: 'Passion fruit, lime and soda. Tangy, tropical and sparkling.', flavour: [3, 3, 0, 0, 4] },
  { name: 'Mango Ginger Fizz', parts: [x('mango-juice', '100 ml'), x('ginger-beer', '120 ml'), x('lime', '10 ml'), ice()], steps: ['Fill a tall glass with ice.', 'Add 100 ml mango juice and 10 ml fresh lime juice.', 'Pour in 120 ml ginger beer.'],
    liquid: '#F2B84A', taste: 'Tropical · Spicy', garnish: 'Lime wheel', about: 'Mango and ginger beer with lime. Sweet heat in a tall glass.', flavour: [4, 1, 0, 0, 4] },
  { name: 'Lime & Soda', parts: [x('lime-cordial', '30 ml'), x('soda-water', '250 ml'), ice()], steps: ['Add 30 ml lime cordial to a tall glass.', 'Fill with ice.', 'Pour in 250 ml soda water.'],
    liquid: '#E3EEB0', taste: 'Zesty · Fizzy', garnish: 'Lime wedge', about: 'Lime cordial and soda: the Aussie pub classic for whoever’s driving.', flavour: [3, 2, 0, 0, 5] },
  { name: 'Lemon Squash', parts: [x('lemon', '40 ml'), x('simple-syrup', '30 ml', 'Sugar syrup'), x('soda-water', '200 ml'), ice()], steps: ['Add 40 ml fresh lemon juice and 30 ml sugar syrup to a tall glass.', 'Fill with ice.', 'Pour in 200 ml soda water.'],
    liquid: '#F1EBB8', taste: 'Zesty · Fizzy', garnish: 'Lemon wheel', about: 'Fresh lemon, sugar and soda. Sharp, sweet and sparkling.', flavour: [3, 4, 0, 0, 5] },
  { name: 'Pineapple Ginger Cooler', parts: [x('pineapple-juice', '100 ml'), x('ginger-ale', '120 ml'), x('mint', '6 leaves', 'Mint leaves'), ice()], steps: ['Bruise 6 mint leaves in a tall glass.', 'Fill with ice and add 100 ml pineapple juice.', 'Pour in 120 ml ginger ale.'],
    liquid: '#F2D97A', taste: 'Tropical · Spicy', garnish: 'Pineapple wedge', about: 'Pineapple juice and ginger ale with mint. Bright and breezy.', flavour: [3, 1, 0, 0, 4] },
  { name: 'Grapefruit Tonic', parts: [x('grapefruit-juice', '80 ml'), x('tonic-water', '150 ml'), x('rosemary', '1 sprig'), ice()], steps: ['Fill a wine glass with ice and tuck in 1 sprig of rosemary.', 'Add 80 ml grapefruit juice.', 'Pour in 150 ml tonic water.'],
    liquid: '#F4C4B0', taste: 'Bitter · Fresh', garnish: 'Grapefruit slice and rosemary sprig', about: 'Grapefruit and tonic with rosemary. Grown-up, bittersweet and alcohol-free.', flavour: [2, 2, 3, 0, 4], glass: 'wine' },
  { name: 'Ginger Lime Kombucha', parts: [x('kombucha', '200 ml'), x('ginger', '2 slices', 'Fresh ginger'), x('lime', '15 ml'), ice()], steps: ['Muddle 2 slices of ginger in a glass with 15 ml fresh lime juice.', 'Fill with ice.', 'Pour in 200 ml kombucha.'],
    liquid: '#E6C27A', taste: 'Tangy · Spicy', garnish: 'Lime wheel', about: 'Kombucha with fresh ginger and lime. Tangy, fizzy and lightly spiced.', flavour: [2, 3, 1, 0, 4] },
  { name: 'Berry Kombucha Spritz', parts: [x('kombucha', '150 ml'), x('mixed-berries', '50 g'), x('soda-water', '50 ml'), ice()], steps: ['Muddle 50 g frozen mixed berries in a wine glass.', 'Fill with ice and pour in 150 ml kombucha.', 'Add 50 ml soda water.'],
    liquid: '#C2607A', taste: 'Berry · Tangy', garnish: 'Raspberries', about: 'Kombucha over crushed berries, lengthened with soda. Fruity and tangy.', flavour: [3, 3, 0, 0, 4], glass: 'wine' },
  { name: 'Kombucha Mule', parts: [x('kombucha', '120 ml'), x('ginger-beer', '80 ml'), x('lime', '15 ml'), ice()], steps: ['Fill a copper mug or glass with ice.', 'Add 15 ml fresh lime juice and 120 ml kombucha.', 'Pour in 80 ml ginger beer.'],
    liquid: '#DDB66A', taste: 'Spicy · Tangy', garnish: 'Lime wedge and mint sprig', about: 'The mule, alcohol-free: kombucha, ginger beer and lime.', flavour: [3, 3, 0, 0, 4] },
  { name: 'Citrus Kombucha', parts: [x('kombucha', '150 ml'), x('orange-juice', '60 ml'), ice()], steps: ['Fill a glass with ice.', 'Pour in 60 ml orange juice.', 'Add 150 ml kombucha.'],
    liquid: '#EDB35A', taste: 'Citrusy · Tangy', garnish: 'Orange slice', about: 'Kombucha and orange juice. Bright, tangy and a little fizzy.', flavour: [3, 3, 0, 0, 4] },
  { name: 'Apple Kombucha Cooler', parts: [x('kombucha', '150 ml'), x('apple-juice', '60 ml'), x('mint', '6 leaves', 'Mint leaves'), ice()], steps: ['Bruise 6 mint leaves in a glass.', 'Fill with ice and add 60 ml apple juice.', 'Pour in 150 ml kombucha.'],
    liquid: '#E6CC7A', taste: 'Crisp · Tangy', garnish: 'Mint sprig', about: 'Kombucha with apple juice and mint. Crisp and refreshing.', flavour: [3, 2, 0, 0, 4] },
  // Mocktails
  { name: 'Virgin Margarita', parts: [x('lime', '30 ml'), x('orange-juice', '30 ml'), x('agave-syrup', '15 ml'), x('soda-water', '30 ml'), staple('Salt', 'For the rim'), shakeIce()],
    steps: ['Salt half the rim of a chilled coupe.', 'Shake 30 ml fresh lime juice, 30 ml orange juice and 15 ml agave syrup with ice for 12 seconds.', 'Strain into the coupe and add 30 ml soda water.'],
    liquid: '#E6E3A8', taste: 'Zesty · Salty', garnish: 'Lime wheel', about: 'Lime, orange and agave with a salted rim. All the margarita, none of the tequila.', flavour: [2, 4, 0, 0, 4], glass: 'coupe' },
  { name: 'Virgin Moscow Mule', parts: [x('ginger-beer', '150 ml'), x('lime', '20 ml'), x('mint', '6 leaves', 'Mint leaves'), ice()], steps: ['Bruise 6 mint leaves in a copper mug.', 'Fill with ice and add 20 ml fresh lime juice.', 'Pour in 150 ml ginger beer.'],
    liquid: '#E6CC8A', taste: 'Spicy · Zesty', garnish: 'Lime wedge and mint sprig', about: 'Ginger beer, lime and mint over ice. Spicy, sharp and alcohol-free.', flavour: [3, 3, 0, 0, 5] },
  { name: 'Virgin Cosmopolitan', parts: [x('cranberry-juice', '60 ml'), x('orange-juice', '20 ml'), x('lime', '15 ml'), x('soda-water', '30 ml'), shakeIce()],
    steps: ['Shake 60 ml cranberry juice, 20 ml orange juice and 15 ml fresh lime juice with ice for 12 seconds.', 'Strain into a chilled coupe.', 'Add 30 ml soda water.'], liquid: '#D7818D', taste: 'Tart · Fruity', garnish: 'Orange twist',
    about: 'Cranberry, orange and lime, shaken and served in a coupe. Pink, tart and alcohol-free.', flavour: [3, 3, 0, 0, 3], glass: 'coupe' },
  { name: 'Sunrise Mocktail', parts: [x('orange-juice', '150 ml'), x('grenadine', '15 ml'), ice()], steps: ['Fill a tall glass with ice and pour in 150 ml orange juice.', 'Slowly pour 15 ml grenadine down the side so it sinks.'],
    liquid: '#EF9639', taste: 'Fruity · Sunny', garnish: 'Orange slice and cocktail cherry', about: 'Orange juice with grenadine sinking through it like a sunrise. Alcohol-free.', flavour: [4, 2, 0, 0, 4] },
  { name: 'Passion Star Mocktail', parts: [x('passion-fruit', '1'), x('vanilla-syrup', '15 ml', 'Vanilla syrup'), x('lime', '15 ml'), x('pineapple-juice', '60 ml'), x('soda-water', '60 ml'), shakeIce()],
    steps: ['Shake the pulp of 1 passion fruit with 15 ml vanilla syrup, 15 ml fresh lime juice and 60 ml pineapple juice with ice for 12 seconds.', 'Strain into a chilled coupe.', 'Serve 60 ml soda water on the side.'],
    liquid: '#F2C04E', taste: 'Tropical · Lush', about: 'The pornstar martini, alcohol-free: passion fruit, vanilla and pineapple.', flavour: [4, 3, 0, 0, 3], glass: 'coupe' },
  { name: 'Virgin Strawberry Daiquiri', parts: [x('strawberries', '8'), x('lime', '20 ml'), x('simple-syrup', '20 ml', 'Sugar syrup'), ice('Blended')],
    steps: ['Blend 8 hulled strawberries, 20 ml fresh lime juice and 20 ml sugar syrup with 1 cup of ice for 20 seconds.', 'Pour into a glass.'], liquid: '#E2575F', taste: 'Fruity · Frosty', garnish: 'Strawberry',
    about: 'Strawberries, lime and sugar blended with ice. Frosty and alcohol-free.', flavour: [4, 3, 0, 0, 4], look: { opaque: true } },
  { name: 'Virgin Sea Breeze', parts: [x('cranberry-juice', '100 ml'), x('grapefruit-juice', '60 ml'), ice()], steps: ['Fill a tall glass with ice.', 'Pour in 100 ml cranberry juice and 60 ml grapefruit juice and stir.'],
    liquid: '#DC8F98', taste: 'Tart · Fresh', garnish: 'Lime wedge', about: 'Cranberry and grapefruit over ice. Tart, pink and refreshing.', flavour: [2, 3, 1, 0, 4] },
  { name: 'Virgin Bellini', parts: [x('peach-juice', '60 ml'), x('sparkling-water', '100 ml')], steps: ['Pour 60 ml peach nectar into a flute.', 'Slowly add 100 ml chilled sparkling water.'],
    liquid: '#F5C08A', taste: 'Peachy · Bubbly', about: 'Peach nectar and sparkling water in a flute. Brunch, without the bubbles going to your head.', flavour: [4, 1, 0, 0, 3], glass: 'wine' },
  { name: 'Spritz Mocktail', parts: [x('orange-juice', '60 ml'), x('grapefruit-soda', '60 ml'), x('bitters', '3 dashes'), x('soda-water', '60 ml'), ice()], steps: ['Fill a wine glass with ice.', 'Add 60 ml orange juice, 3 dashes of bitters and 60 ml grapefruit soda.', 'Finish with 60 ml soda water.'],
    liquid: '#F0A050', taste: 'Bittersweet · Bubbly', garnish: 'Orange slice', about: 'Orange, grapefruit soda and bitters. All the spritz feeling, almost none of the alcohol.', flavour: [3, 2, 2, 0, 4], glass: 'wine' },
  { name: 'Virgin Mai Tai', parts: [x('orange-juice', '60 ml'), x('pineapple-juice', '60 ml'), x('orgeat', '15 ml'), x('lime', '20 ml'), x('grenadine', '10 ml'), ice('Crushed')],
    steps: ['Shake 60 ml orange juice, 60 ml pineapple juice, 15 ml orgeat and 20 ml fresh lime juice with ice for 10 seconds.', 'Pour into a glass of crushed ice.', 'Drizzle 10 ml grenadine over the drink.'],
    liquid: '#F2A84A', taste: 'Nutty · Tropical', garnish: 'Pineapple wedge and mint sprig', about: 'Orange, pineapple, orgeat and lime over crushed ice. Tiki, alcohol-free.', flavour: [4, 2, 0, 0, 4], glass: 'rocks' },
  // Sodas
  { name: 'Egg Cream', parts: [x('chocolate-sauce', '20 ml'), x('milk', '60 ml', 'Full-cream milk'), x('soda-water', '120 ml')], steps: ['Pour 20 ml chocolate sauce and 60 ml cold full-cream milk into a tall glass.', 'Add 120 ml soda water quickly and stir hard for 5 seconds until frothy.'],
    liquid: '#C9A88A', taste: 'Chocolatey · Fizzy', about: 'New York’s soda-fountain classic: chocolate, milk and soda. No egg, no cream, all froth.', flavour: [4, 0, 0, 0, 3], look: { foam: 'froth', opaque: true } },
  { name: 'Cherry Cola', parts: [x('coke', '250 ml'), x('grenadine', '15 ml'), ice()], steps: ['Fill a tall glass with ice.', 'Add 15 ml grenadine.', 'Pour in 250 ml cola.'],
    liquid: '#4A2418', taste: 'Sweet · Fizzy', garnish: 'Cocktail cherry', about: 'Cola with a splash of grenadine for that cherry-cola flavour.', flavour: [5, 0, 0, 0, 3] },
  { name: 'Vanilla Cola', parts: [x('coke', '250 ml'), x('vanilla-syrup', '15 ml', 'Vanilla syrup'), ice()], steps: ['Fill a tall glass with ice.', 'Add 15 ml vanilla syrup.', 'Pour in 250 ml cola.'],
    liquid: '#3A2418', taste: 'Sweet · Fizzy', garnish: 'Lemon wedge', about: 'Cola with a dash of vanilla. Creamy, nostalgic and very easy to drink.', flavour: [5, 0, 0, 0, 3] },
];
function shakeIce(): Ingredient { return { key: null, name: 'Ice', amount: 'For shaking' }; }
const longs = LONGS.map((long) => make('refresher', { name: long.name, taste: long.taste, glass: long.glass ?? 'highball', liquid: long.liquid, level: [1, 3], flavour: long.flavour,
  ingredients: long.parts, method: long.steps, garnish: long.garnish, look: long.look, description: long.about }));

export const REFRESHERS: Cocktail[] = [...lemonades(), ...italianSodas, ...FRESCAS, ...WATERS, ...longs];
