import type { Cocktail, Ingredient } from '../cocktails';
import { ice, staple, x, type BarKey } from '../cocktailLibrary/build';
import { describe, make, slug } from './common';

/** Juices: fresh single juices and tried-and-true combinations (still or sparkling), plus wellness shots. */
type Part = { key: BarKey; amount: string; words: string; label: string; colour: string; weight?: number; stir?: boolean };
const P: Record<string, Part> = {
  orange: { key: 'orange', amount: '2', words: '2 oranges', label: 'Orange', colour: '#F5A23A' },
  apple: { key: 'apple', amount: '2', words: '2 apples', label: 'Apple', colour: '#E8D27A' },
  pineapple: { key: 'pineapple', amount: '200 g', words: '200 g pineapple', label: 'Pineapple', colour: '#F4D35A' },
  watermelon: { key: 'watermelon', amount: '300 g', words: '300 g watermelon', label: 'Watermelon', colour: '#F06B78' },
  carrot: { key: 'carrot', amount: '3', words: '3 carrots', label: 'Carrot', colour: '#F28A2E' },
  beetroot: { key: 'beetroot', amount: '1', words: '1 beetroot', label: 'Beetroot', colour: '#8E1E3E', weight: 3 },
  celery: { key: 'celery', amount: '3 stalks', words: '3 stalks of celery', label: 'Celery', colour: '#B8D88A' },
  cucumber: { key: 'cucumber', amount: '1/2', words: '1/2 cucumber', label: 'Cucumber', colour: '#CFE6A6' },
  spinach: { key: 'spinach', amount: '30 g', words: '30 g baby spinach', label: 'Spinach', colour: '#5E9A3E', weight: 2 },
  kale: { key: 'kale', amount: '30 g', words: '30 g kale', label: 'Kale', colour: '#4A7A32', weight: 2 },
  ginger: { key: 'ginger', amount: '2 cm', words: '2 cm fresh ginger', label: 'Ginger', colour: '#E8D9A8', weight: .3 },
  lemon: { key: 'lemon', amount: '1/2', words: '1/2 peeled lemon', label: 'Lemon', colour: '#F3E79A', weight: .5 },
  lime: { key: 'lime', amount: '1/2', words: '1/2 peeled lime', label: 'Lime', colour: '#D9E89A', weight: .5 },
  mint: { key: 'mint', amount: '8 leaves', words: '8 mint leaves', label: 'Mint', colour: '#A8D89A', weight: .3 },
  basil: { key: 'basil', amount: '6 leaves', words: '6 basil leaves', label: 'Basil', colour: '#8AC27A', weight: .3 },
  pear: { key: 'pear', amount: '2', words: '2 pears', label: 'Pear', colour: '#E6DE9A' },
  kiwi: { key: 'kiwi', amount: '2', words: '2 peeled kiwi fruit', label: 'Kiwi', colour: '#A8C85A' },
  grapefruit: { key: 'grapefruit', amount: '1', words: '1 peeled grapefruit', label: 'Grapefruit', colour: '#F2A08A' },
  strawberries: { key: 'strawberries', amount: '6', words: '6 strawberries', label: 'Strawberry', colour: '#E5505E' },
  passion: { key: 'passion-fruit', amount: '1', words: 'the pulp of 1 passion fruit', label: 'Passion Fruit', colour: '#F2B33A', stir: true },
  turmeric: { key: 'turmeric', amount: '1/2 tsp', words: '1/2 tsp ground turmeric', label: 'Turmeric', colour: '#E8A21A', weight: .6, stir: true },
};
const NAMES: Record<string, string> = { 'apple,celery,cucumber,lemon,spinach': 'Green Machine Juice', 'apple,beetroot,carrot': 'ABC Juice', 'celery,cucumber,lemon,spinach': 'Green Detox Juice', 'ginger,orange,turmeric': 'Golden Sunrise Juice' };
const COMBOS = [
  'orange,carrot', 'orange,carrot,ginger', 'orange,pineapple', 'orange,passion', 'orange,grapefruit', 'orange,beetroot,ginger', 'orange,lemon,ginger', 'orange,strawberries', 'orange,turmeric,ginger',
  'apple,carrot', 'apple,carrot,ginger', 'apple,celery', 'apple,celery,ginger', 'apple,cucumber,mint', 'apple,spinach,lemon', 'apple,kale,lemon', 'apple,beetroot', 'apple,beetroot,ginger', 'apple,pear',
  'apple,pear,ginger', 'apple,kiwi', 'apple,lime,mint', 'apple,ginger,lemon', 'apple,pineapple', 'apple,strawberries', 'apple,cucumber,celery,spinach,lemon',
  'pineapple,mint', 'pineapple,cucumber,mint', 'pineapple,ginger', 'pineapple,passion', 'pineapple,kale,apple', 'pineapple,watermelon', 'pineapple,orange,carrot',
  'watermelon,mint', 'watermelon,lime', 'watermelon,strawberries', 'watermelon,cucumber', 'watermelon,ginger', 'watermelon,basil',
  'carrot,beetroot,apple', 'carrot,celery,apple', 'carrot,orange,turmeric', 'carrot,ginger,lemon',
  'grapefruit,orange,lime', 'grapefruit,mint', 'grapefruit,pineapple', 'beetroot,orange,carrot', 'beetroot,apple,lemon',
  'cucumber,celery,spinach,lemon', 'cucumber,mint,lime', 'cucumber,apple,ginger', 'kiwi,apple,cucumber', 'kiwi,pineapple', 'kiwi,pear', 'pear,ginger', 'pear,celery', 'pear,spinach,lemon',
].map((combo) => combo.split(','));

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function blend(parts: Part[]) {
  let total = 0; const sum = [0, 0, 0];
  for (const part of parts) { const w = part.weight ?? 1; total += w; channels(part.colour).forEach((c, i) => { sum[i] += c * w; }); }
  return `#${sum.map((c) => Math.round(c / total).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
const list = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

function juice(parts: Part[], sparkling: boolean): Cocktail {
  const set = parts.map((part) => Object.keys(P).find((key) => P[key] === part)!).sort().join(',');
  const plain = NAMES[set] ?? `${parts.length > 2 ? `${parts.slice(0, -1).map((part) => part.label).join(', ')} & ${parts[parts.length - 1].label}` : parts.map((part) => part.label).join(' & ')} Juice`;
  const name = `${sparkling ? 'Sparkling ' : ''}${plain}`;
  const has = (...keys: string[]) => parts.some((part) => keys.includes(Object.keys(P).find((key) => P[key] === part)!));
  const first = has('ginger', 'turmeric') ? 'Spicy' : has('beetroot') ? 'Earthy' : has('spinach', 'kale', 'celery') ? 'Green' : has('lemon', 'lime', 'grapefruit') ? 'Zesty' : 'Sweet';
  const second = sparkling ? 'Sparkling' : has('cucumber', 'mint', 'watermelon', 'basil') ? 'Fresh' : has('lemon', 'lime', 'grapefruit', 'orange') && first !== 'Zesty' ? 'Bright' : 'Juicy';
  const juiced = parts.filter((part) => !part.stir), stirred = parts.filter((part) => part.stir);
  const sour = has('lemon', 'lime', 'grapefruit') ? 3 : has('orange', 'pineapple', 'kiwi') ? 2 : 1;
  const sweet = has('spinach', 'kale', 'celery', 'cucumber') ? 2 : 3;
  return make('juice', {
    name, taste: `${first} · ${second}`, glass: sparkling ? 'highball' : 'highball', liquid: blend(parts), level: [2, 5], flavour: [sweet, sour, has('kale', 'grapefruit') ? 1 : 0, 0, 5],
    ingredients: [...parts.map((part) => x(part.key, part.amount)), ...(sparkling ? [x('soda-water', '100 ml'), ice()] : [])],
    method: [`Juice ${list(juiced.map((part) => part.words))}.`, ...(stirred.length ? [`Stir in ${list(stirred.map((part) => part.words))}.`] : []),
      sparkling ? 'Pour over ice in a tall glass and add 100 ml soda water.' : 'Stir and pour into a glass. Drink it while it’s fresh.'],
    garnish: has('mint') ? 'Mint sprig' : has('orange') ? 'Orange wheel' : has('lime') ? 'Lime wheel' : has('lemon') ? 'Lemon wheel' : has('watermelon') ? 'Watermelon wedge' : has('kiwi') ? 'Kiwi slice' : null,
    look: { foam: sparkling ? undefined : 'froth', opaque: !has('apple', 'pear', 'grapefruit', 'watermelon') || has('carrot', 'beetroot', 'spinach', 'kale', 'orange') },
    description: describe(`${list(parts.map((part) => part.label.toLowerCase()))} juiced fresh${sparkling ? ' and lengthened with soda over ice' : ''}.`.replace(/^./, (c) => c.toUpperCase()),
      has('ginger', 'turmeric') ? 'With a warming kick of spice.' : has('spinach', 'kale', 'celery') ? 'Green, clean and better than it sounds.' : 'Bright, sweet and full of fruit.'),
    variantOf: slug(plain), variant: sparkling ? 'Sparkling' : 'Fresh',
  });
}

const SINGLES: { name: string; part: Part; amount: string; words: string; about: string }[] = [
  { name: 'Fresh Orange Juice', part: P.orange, amount: '4', words: '4 oranges', about: 'Squeezed to order, with all the pulp. Nothing like the carton.' },
  { name: 'Fresh Apple Juice', part: P.apple, amount: '4', words: '4 apples', about: 'Crisp apples juiced fresh: sweet, tart and a little cloudy.' },
  { name: 'Fresh Watermelon Juice', part: P.watermelon, amount: '500 g', words: '500 g watermelon', about: 'Pure watermelon, juiced. The most refreshing drink there is.' },
  { name: 'Fresh Pineapple Juice', part: P.pineapple, amount: '400 g', words: '400 g pineapple', about: 'Ripe pineapple juiced fresh, frothy and tangy-sweet.' },
  { name: 'Fresh Carrot Juice', part: P.carrot, amount: '5', words: '5 carrots', about: 'Sweet, earthy carrot juice, bright orange and full of goodness.' },
  { name: 'Fresh Grapefruit Juice', part: P.grapefruit, amount: '2', words: '2 peeled grapefruit', about: 'Tart, bittersweet grapefruit juice. A proper wake-up.' },
  { name: 'Celery Juice', part: P.celery, amount: '6 stalks', words: '6 stalks of celery', about: 'Straight celery juice: green, salty-fresh and very clean.' },
  { name: 'Fresh Pear Juice', part: P.pear, amount: '3', words: '3 pears', about: 'Ripe pears juiced fresh: soft, floral and naturally sweet.' },
];
const singles = SINGLES.flatMap((single) => [false, true].map((sparkling) => make('juice', {
  name: `${sparkling ? 'Sparkling ' : ''}${single.name}`, taste: `${single.part.label === 'Grapefruit' ? 'Tart' : single.part.label === 'Celery' ? 'Green' : 'Sweet'} · ${sparkling ? 'Sparkling' : 'Fresh'}`,
  glass: 'highball', liquid: single.part.colour, level: [2, 4], flavour: [single.part.label === 'Celery' ? 1 : 3, single.part.label === 'Grapefruit' ? 3 : 1, 0, 0, 5],
  ingredients: [x(single.part.key, single.amount), ...(sparkling ? [x('soda-water', '100 ml'), ice()] : [ice('2 cubes')])],
  method: [`Juice ${single.words}.`, sparkling ? 'Pour over ice in a tall glass and add 100 ml soda water.' : 'Pour over 2 ice cubes in a glass and drink it fresh.'],
  look: { foam: sparkling ? undefined : 'froth', opaque: single.part.label !== 'Apple' && single.part.label !== 'Pear' },
  description: describe(single.about, sparkling ? 'Lengthened with soda over ice.' : undefined), variantOf: slug(single.name), variant: sparkling ? 'Sparkling' : 'Fresh',
})));

const SHOTS: Cocktail[] = [
  make('juice', { name: 'Ginger Shot', taste: 'Fiery · Zesty', glass: 'shot', liquid: '#E8D9A8', level: [2, 4], flavour: [1, 4, 0, 0, 3],
    ingredients: [x('ginger', '4 cm', 'Fresh ginger'), x('lemon', '1/2', 'Lemon'), x('honey', '5 ml')], method: ['Juice 4 cm fresh ginger and 1/2 peeled lemon.', 'Stir in 5 ml honey and pour into a shot glass.'],
    look: { opaque: true }, description: 'Fresh ginger and lemon with a touch of honey. One fiery gulp to wake you up.' }),
  make('juice', { name: 'Turmeric Shot', taste: 'Spicy · Golden', glass: 'shot', liquid: '#E8A21A', level: [2, 4], flavour: [1, 3, 1, 0, 2],
    ingredients: [x('orange', '1'), x('ginger', '2 cm', 'Fresh ginger'), x('turmeric', '1/2 tsp'), staple('Black pepper', '1 pinch')],
    method: ['Juice 1 orange and 2 cm fresh ginger.', 'Stir in 1/2 tsp ground turmeric and 1 pinch of black pepper.', 'Pour into a shot glass.'], look: { opaque: true },
    description: 'Orange, ginger and turmeric with a pinch of pepper. Golden, warming and quick.' }),
  make('juice', { name: 'Beetroot Shot', taste: 'Earthy · Zesty', glass: 'shot', liquid: '#8E1E3E', level: [2, 4], flavour: [1, 3, 1, 0, 2],
    ingredients: [x('beetroot', '1'), x('ginger', '1 cm', 'Fresh ginger'), x('lemon', '1/2', 'Lemon')], method: ['Juice 1 beetroot, 1 cm fresh ginger and 1/2 peeled lemon.', 'Pour into a shot glass.'],
    look: { opaque: true }, description: 'Beetroot, ginger and lemon in one deep-red shot. Earthy, sharp and energising.' }),
  make('juice', { name: 'Green Shot', taste: 'Green · Tart', glass: 'shot', liquid: '#7FAE4A', level: [2, 4], flavour: [1, 3, 1, 0, 4],
    ingredients: [x('spinach', '20 g'), x('apple', '1'), x('lemon', '1/2', 'Lemon')], method: ['Juice 20 g baby spinach, 1 apple and 1/2 peeled lemon.', 'Pour into a shot glass.'],
    look: { opaque: true }, description: 'Spinach, apple and lemon in a quick green hit.' }),
  make('juice', { name: 'Fire Shot', taste: 'Fiery · Sour', glass: 'shot', liquid: '#EAC46A', level: [2, 4], flavour: [1, 4, 0, 0, 2],
    ingredients: [x('ginger', '2 cm', 'Fresh ginger'), x('lemon', '1', 'Lemon'), x('chilli', '1 slice', 'Fresh chilli'), x('honey', '5 ml')],
    method: ['Juice 2 cm fresh ginger and 1 peeled lemon.', 'Muddle 1 slice of chilli in a shot glass with 5 ml honey.', 'Pour the juice over and knock it back.'], look: { opaque: true },
    description: 'Ginger, lemon and a slice of chilli. Not for the faint-hearted, but it clears the head.' }),
];

export const JUICES: Cocktail[] = [...singles, ...COMBOS.flatMap((combo) => [false, true].map((sparkling) => juice(combo.map((key) => P[key]), sparkling))), ...SHOTS];
