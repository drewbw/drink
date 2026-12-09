import type { GlassShape } from '../../components/DrinkArtwork';
import type { Cocktail, DrinkCategory, DrinkLook, Ingredient } from '../cocktails';
import { MY_BAR_ITEMS } from '../myBar';

/** Every ingredient key a recipe can use: exactly the items on the My bar shelves. */
export const BAR_KEYS = ['vodka', 'gin', 'tequila', 'mezcal', 'white-rum', 'dark-rum', 'spiced-rum', 'coconut-rum', 'bourbon', 'rye', 'whiskey', 'scotch', 'brandy', 'apple-brandy', 'pisco', 'cachaca', 'sloe-gin', 'absinthe', 'triple-sec', 'aperol', 'campari', 'sweet-vermouth', 'dry-vermouth', 'coffee-liqueur', 'amaretto', 'irish-cream', 'peach-schnapps', 'elderflower-liqueur', 'blue-curacao', 'limoncello', 'lillet-blanc', 'maraschino', 'green-chartreuse', 'yellow-chartreuse', 'benedictine', 'drambuie', 'galliano', 'amaro', 'fernet', 'jagermeister', 'creme-de-cacao', 'creme-de-menthe', 'creme-de-cassis', 'creme-de-violette', 'raspberry-liqueur', 'cherry-liqueur', 'apricot-liqueur', 'banana-liqueur', 'melon-liqueur', 'apple-schnapps', 'pimms', 'falernum', 'prosecco', 'champagne', 'white-wine', 'red-wine', 'rose-wine', 'port', 'sherry', 'beer', 'cider', 'soda-water', 'sparkling-water', 'tonic-water', 'ginger-beer', 'ginger-ale', 'coke', 'diet-coke', 'lemonade', 'lemon-lime-soda', 'grapefruit-soda', 'iced-tea', 'red-bull', 'kombucha', 'coconut-water', 'orange-juice', 'pineapple-juice', 'cranberry-juice', 'grapefruit-juice', 'apple-juice', 'tomato-juice', 'peach-juice', 'mango-juice', 'espresso', 'cold-brew', 'instant-coffee', 'drinking-chocolate', 'chocolate-sauce', 'vanilla-syrup', 'caramel-syrup', 'hazelnut-syrup', 'black-tea', 'earl-grey', 'green-tea', 'jasmine-tea', 'peppermint-tea', 'chamomile-tea', 'rooibos', 'hibiscus-tea', 'chai', 'matcha', 'turmeric', 'tapioca-pearls', 'malt-powder', 'marshmallows', 'milk', 'skim-milk', 'oat-milk', 'almond-milk', 'soy-milk', 'macadamia-milk', 'lactose-free-milk', 'coconut-milk', 'condensed-milk', 'cream', 'coconut-cream', 'yoghurt', 'ice-cream', 'eggs', 'lime', 'lemon', 'orange', 'grapefruit', 'banana', 'strawberries', 'raspberries', 'blueberries', 'blackberries', 'mixed-berries', 'mango', 'pineapple', 'watermelon', 'passion-fruit', 'peach', 'kiwi', 'apple', 'pear', 'avocado', 'dates', 'cucumber', 'celery', 'carrot', 'beetroot', 'spinach', 'kale', 'ginger', 'chilli', 'mint', 'basil', 'rosemary', 'simple-syrup', 'honey', 'agave-syrup', 'maple-syrup', 'orgeat', 'grenadine', 'bitters', 'lime-cordial', 'oats', 'chia-seeds', 'peanut-butter', 'hazelnut-spread', 'protein-powder', 'cookies'] as const;
export type BarKey = typeof BAR_KEYS[number];

/** Glassware. Each maps onto one of the shapes the drink artwork can draw. */
export const GLASSES = {
  coupe: { shape: 'coupe', glass: 'Coupe' },
  martini: { shape: 'coupe', glass: 'Martini glass' },
  nick: { shape: 'coupe', glass: 'Nick & Nora' },
  rocks: { shape: 'rocks', glass: 'Rocks' },
  julep: { shape: 'rocks', glass: 'Julep cup' },
  shot: { shape: 'rocks', glass: 'Shot glass' },
  highball: { shape: 'highball', glass: 'Highball' },
  collins: { shape: 'highball', glass: 'Collins' },
  hurricane: { shape: 'highball', glass: 'Hurricane' },
  tiki: { shape: 'highball', glass: 'Tiki mug' },
  pint: { shape: 'beer', glass: 'Pint glass' },
  wine: { shape: 'wine', glass: 'Wine glass' },
  flute: { shape: 'wine', glass: 'Flute' },
  copper: { shape: 'mug', glass: 'Copper mug' },
  mug: { shape: 'mug', glass: 'Heatproof mug' },
  glassMug: { shape: 'mug', glass: 'Glass mug' },
  cup: { shape: 'cup', glass: 'Cup and saucer' },
  espressoCup: { shape: 'cup', glass: 'Espresso cup' },
  tall: { shape: 'highball', glass: 'Tall glass' },
  jar: { shape: 'highball', glass: 'Jar or tall glass' },
} as const satisfies Record<string, { shape: GlassShape; glass: string }>;
export type GlassKey = keyof typeof GLASSES;

const NAMES: Partial<Record<BarKey, string>> = {
  lime: 'Fresh lime juice', lemon: 'Fresh lemon juice', grapefruit: 'Fresh grapefruit juice', orange: 'Orange',
  'simple-syrup': 'Sugar syrup', bitters: 'Angostura bitters', mint: 'Mint leaves', eggs: 'Egg white', espresso: 'Fresh espresso',
  honey: 'Honey syrup', basil: 'Basil leaves', 'passion-fruit': 'Passion fruit pulp', ginger: 'Fresh ginger', chilli: 'Fresh chilli',
};

/** An ingredient from the bar. The name defaults to how a recipe would say it ("Fresh lime juice"); pass one to override. */
export function x(key: BarKey, amount: string, name?: string, alt?: BarKey[]): Ingredient {
  return { key, name: name ?? NAMES[key] ?? MY_BAR_ITEMS.get(key)?.name ?? key, amount, ...(alt?.length ? { alt } : {}) };
}
/** The same, but the drink still works without it. */
export const opt = (key: BarKey, amount: string, name?: string): Ingredient => ({ ...x(key, amount, name), optional: true });
/** Ice that ends up in the glass ("Plenty", "Crushed", "1 large cube"). */
export const ice = (amount = 'Plenty'): Ingredient => ({ key: null, name: 'Ice', amount });
/** Ice only used to shake or stir; the drink is served without it. */
export const shake = (): Ingredient => ({ key: null, name: 'Ice', amount: 'For shaking' });
export const stir = (): Ingredient => ({ key: null, name: 'Ice', amount: 'For stirring' });
/** Something everyone has in the kitchen (salt, sugar, nutmeg, hot water, Worcestershire sauce). Never counted as missing. */
export const staple = (name: string, amount: string, optional = false): Ingredient => ({ key: null, name, amount, ...(optional ? { optional: true } : {}) });

type Strength = Cocktail['strength'];
export type Score = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * One recipe.
 * level: [difficulty 1 easy / 2 medium / 3 advanced, minutes, strength]
 * taste: [sweet, sour, bitter, boozy, fresh], each 0 to 5
 */
export function drink(
  key: string, name: string, taste: string, glass: GlassKey, liquid: string,
  level: [1 | 2 | 3, number, Strength], flavour: [Score, Score, Score, Score, Score],
  ingredients: Ingredient[], method: string[], garnish: string | null, description: string,
  extra?: Pick<Cocktail, 'category' | 'look' | 'variantOf' | 'variant' | 'story' | 'tips' | 'pairing' | 'twists' | 'prep' | 'batch'>,
): Cocktail {
  const [difficulty, minutes, strength] = level;
  const [sweet, sour, bitter, boozy, fresh] = flavour;
  return {
    key, name, taste, description, shape: GLASSES[glass].shape, glass: GLASSES[glass].glass, liquid, difficulty, minutes, strength,
    flavour: { sweet, sour, bitter, boozy, fresh }, ingredients, method, ...(garnish ? { garnish } : {}), ...(extra ?? {}),
  };
}
