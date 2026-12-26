import { getSessionUser, supabase } from './supabase';
import type { DrinkStrength } from './drinks';

/**
 * The bar is stocked per event. Everything a guest can order is derived from that stock, so the
 * menu can never offer something nobody brought — and the bar team can pull any line off it.
 */
export type BarKind = 'alcohol' | 'mixer' | 'water' | 'cocktail' | 'coffee';

/**
 * Ice is stocked on every event and is the one line the bar runs out of most. It lives on the water
 * shelf so it can be switched off like anything else, but it is never a drink on its own.
 */
export const ICE = 'ice';

export type BarItem = {
  id: string;
  event_id: string;
  kind: BarKind;
  item_key: string;
  name: string;
  detail: string | null;
  available: boolean;
  /** Independent full-menu opt-out. Normal stock state must not empty the unrestricted menu. */
  guest_disabled: boolean;
  custom: boolean;
  position: number;
  /** Bottles left. Null means stocked but uncounted; zero means the item has run out. */
  quantity: number | null;
};

/** What the bar team sees as the count on a line, with uncounted lines reading as a single bottle. */
export function bottlesLeft(item: BarItem) {
  return item.quantity ?? 1;
}

export function inStock(item: BarItem) {
  return item.available && (item.quantity === null || item.quantity > 0);
}

/** Anything a guest can tap and send, whether it came off a recipe or was built on the spot. */
export type MenuDrink = {
  key: string;
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
  detail: string | null;
  /** What it looks like in the glass. */
  tint: string;
  outOfStock?: boolean;
};

/**
 * `tint` is the colour the drink actually goes in the glass, and `fizzy` decides whether it sends
 * bubbles up. Both exist so the builder can pour something recognisable rather than a grey block.
 */
type StockEntry = { key: string; name: string; group: string; tint: string; fizzy?: boolean };

export const ALCOHOL_CATALOG: StockEntry[] = [
  { key: 'vodka', name: 'Vodka', group: 'Spirits', tint: '#E9ECEF' },
  { key: 'gin', name: 'Gin', group: 'Spirits', tint: '#E4EFE8' },
  { key: 'tequila', name: 'Tequila', group: 'Spirits', tint: '#F1E7C4' },
  { key: 'white-rum', name: 'White rum', group: 'Spirits', tint: '#F0EDE3' },
  { key: 'dark-rum', name: 'Dark rum', group: 'Spirits', tint: '#6B3F1D' },
  { key: 'spiced-rum', name: 'Spiced rum', group: 'Spirits', tint: '#8A4B22' },
  { key: 'whiskey', name: 'Whiskey', group: 'Spirits', tint: '#A85F22' },
  { key: 'bourbon', name: 'Bourbon', group: 'Spirits', tint: '#B4661F' },
  { key: 'scotch', name: 'Scotch', group: 'Spirits', tint: '#9C5A1E' },
  { key: 'brandy', name: 'Brandy', group: 'Spirits', tint: '#8E4A20' },
  { key: 'aperol', name: 'Aperol', group: 'Liqueurs & aperitifs', tint: '#F2622B' },
  { key: 'campari', name: 'Campari', group: 'Liqueurs & aperitifs', tint: '#C21B2A' },
  { key: 'sweet-vermouth', name: 'Sweet vermouth', group: 'Liqueurs & aperitifs', tint: '#7A3320' },
  { key: 'dry-vermouth', name: 'Dry vermouth', group: 'Liqueurs & aperitifs', tint: '#E7E3C8' },
  { key: 'triple-sec', name: 'Triple sec', group: 'Liqueurs & aperitifs', tint: '#F0B24A' },
  { key: 'coffee-liqueur', name: 'Coffee liqueur', group: 'Liqueurs & aperitifs', tint: '#3B2216' },
  { key: 'amaretto', name: 'Amaretto', group: 'Liqueurs & aperitifs', tint: '#A85E2C' },
  { key: 'irish-cream', name: 'Irish cream', group: 'Liqueurs & aperitifs', tint: '#D9C3A0' },
  { key: 'peach-schnapps', name: 'Peach schnapps', group: 'Liqueurs & aperitifs', tint: '#F4B183' },
  { key: 'elderflower-liqueur', name: 'Elderflower liqueur', group: 'Liqueurs & aperitifs', tint: '#EDEDD0' },
  { key: 'blue-curacao', name: 'Blue curaçao', group: 'Liqueurs & aperitifs', tint: '#1E7FD0' },
  { key: 'limoncello', name: 'Limoncello', group: 'Liqueurs & aperitifs', tint: '#F2D64B' },
  { key: 'prosecco', name: 'Prosecco', group: 'Wine & beer', tint: '#F5E7B8', fizzy: true },
  { key: 'champagne', name: 'Champagne', group: 'Wine & beer', tint: '#F3E4B0', fizzy: true },
  { key: 'white-wine', name: 'White wine', group: 'Wine & beer', tint: '#EFE3B4' },
  { key: 'red-wine', name: 'Red wine', group: 'Wine & beer', tint: '#6B1B2B' },
  { key: 'rose-wine', name: 'Rosé', group: 'Wine & beer', tint: '#F0B6B0' },
  { key: 'beer', name: 'Beer', group: 'Wine & beer', tint: '#D89A2A', fizzy: true },
  { key: 'cider', name: 'Cider', group: 'Wine & beer', tint: '#E0AE45', fizzy: true },
  { key: 'hard-seltzer', name: 'Hard seltzer', group: 'Wine & beer', tint: '#EDE9E4', fizzy: true },
];

/** The short first shelf; everything else remains available under More pours. */
export const TOP_POUR_KEYS = ['bourbon', 'scotch', 'whiskey', 'brandy', 'dark-rum', 'gin', 'aperol', 'beer', 'red-wine', 'white-wine'] as const;

export const MIXER_CATALOG: StockEntry[] = [
  { key: 'coke', name: 'Coke', group: 'Soft drinks', tint: '#3A1F14', fizzy: true },
  { key: 'diet-coke', name: 'Diet coke', group: 'Soft drinks', tint: '#3A1F14', fizzy: true },
  { key: 'lemonade', name: 'Lemonade', group: 'Soft drinks', tint: '#F3E6A2', fizzy: true },
  { key: 'lemon-lime-soda', name: 'Lemon-lime soda', group: 'Soft drinks', tint: '#E4F0BC', fizzy: true },
  { key: 'ginger-beer', name: 'Ginger beer', group: 'Soft drinks', tint: '#E3B168', fizzy: true },
  { key: 'ginger-ale', name: 'Ginger ale', group: 'Soft drinks', tint: '#EBCE96', fizzy: true },
  { key: 'grapefruit-soda', name: 'Grapefruit soda', group: 'Soft drinks', tint: '#F2A08C', fizzy: true },
  { key: 'red-bull', name: 'Red Bull', group: 'Soft drinks', tint: '#D6E7F1', fizzy: true },
  { key: 'v-energy', name: 'V Green', group: 'Soft drinks', tint: '#78B82A', fizzy: true },
  { key: 'v-blue', name: 'V Blue', group: 'Soft drinks', tint: '#169DCE', fizzy: true },
  { key: 'iced-tea', name: 'Iced tea', group: 'Soft drinks', tint: '#B5762F' },
  { key: 'orange-juice', name: 'Orange juice', group: 'Juices', tint: '#F09A22' },
  { key: 'pineapple-juice', name: 'Pineapple juice', group: 'Juices', tint: '#F2C64B' },
  { key: 'cranberry-juice', name: 'Cranberry juice', group: 'Juices', tint: '#B21F3A' },
  { key: 'apple-juice', name: 'Apple juice', group: 'Juices', tint: '#E3C25C' },
  { key: 'grapefruit-juice', name: 'Grapefruit juice', group: 'Juices', tint: '#EF8C6E' },
  { key: 'tomato-juice', name: 'Tomato juice', group: 'Juices', tint: '#B32A1D' },
  { key: 'lime-cordial', name: 'Lime cordial', group: 'Behind the bar', tint: '#A8CE4F' },
  { key: 'simple-syrup', name: 'Sugar syrup', group: 'Behind the bar', tint: '#EFE2C4' },
  { key: 'bitters', name: 'Bitters', group: 'Behind the bar', tint: '#7A2018' },
  { key: 'espresso', name: 'Espresso', group: 'Behind the bar', tint: '#4A2A18' },
  { key: 'milk', name: 'Milk', group: 'Behind the bar', tint: '#F6F2E9' },
  { key: 'cream', name: 'Cream', group: 'Behind the bar', tint: '#F5EEDF' },
  { key: 'coconut-cream', name: 'Coconut cream', group: 'Behind the bar', tint: '#F7F3EA' },
];

export const WATER_CATALOG: StockEntry[] = [
  { key: ICE, name: 'Ice', group: 'Water', tint: '#E2F0F7' },
  { key: 'still-water', name: 'Still water', group: 'Water', tint: '#DCE9F0' },
  { key: 'sparkling-water', name: 'Sparkling water', group: 'Water', tint: '#D6EAF4', fizzy: true },
  { key: 'soda-water', name: 'Soda water', group: 'Water', tint: '#D9EDF3', fizzy: true },
  { key: 'tonic-water', name: 'Tonic water', group: 'Water', tint: '#E2EFF2', fizzy: true },
];

/** The coffee station. Its own shelf, so none of it ever shows up as a spirit, mixer or water. */
export const COFFEE_CATALOG: StockEntry[] = [
  { key: 'espresso-beans', name: 'Espresso beans', group: 'Coffee', tint: '#5A3A22' },
  { key: 'decaf-beans', name: 'Decaf beans', group: 'Coffee', tint: '#7A5236' },
  { key: 'full-cream-milk', name: 'Full cream milk', group: 'Milk', tint: '#F7F3EA' },
  { key: 'trim-milk', name: 'Trim milk', group: 'Milk', tint: '#EEF2F5' },
  { key: 'oat-milk', name: 'Oat milk', group: 'Milk', tint: '#EADFC8' },
  { key: 'almond-milk', name: 'Almond milk', group: 'Milk', tint: '#E9DCCB' },
  { key: 'soy-milk', name: 'Soy milk', group: 'Milk', tint: '#EFE7D2' },
  { key: 'lactose-free-milk', name: 'Lactose free milk', group: 'Milk', tint: '#F1EEE6' },
  { key: 'chocolate', name: 'Drinking chocolate', group: 'Café', tint: '#7B4B32' },
  { key: 'chai', name: 'Chai', group: 'Café', tint: '#C99D6C' },
  { key: 'matcha', name: 'Matcha', group: 'Café', tint: '#9DB46B' },
  { key: 'sugar', name: 'Sugar', group: 'Café', tint: '#F4F1EA' },
  { key: 'vanilla-syrup', name: 'Vanilla syrup', group: 'Syrups', tint: '#E8D3A6' },
  { key: 'caramel-syrup', name: 'Caramel syrup', group: 'Syrups', tint: '#C98A3E' },
  { key: 'hazelnut-syrup', name: 'Hazelnut syrup', group: 'Syrups', tint: '#A9733F' },
];

/** Coffee lines that are on and not run out. Null means the full menu is open, so anything goes. */
export function coffeeStock(items: BarItem[], fullMenu: boolean): Set<string> | null {
  if (fullMenu) {
    // Full menu: everything is on unless the bar switched a line off or it has run out.
    const off = new Set(items.filter((item) => item.kind === 'coffee' && (item.guest_disabled || item.quantity === 0)).map((item) => item.item_key));
    return new Set(COFFEE_CATALOG.map((entry) => entry.key).filter((key) => !off.has(key)));
  }
  return new Set(items.filter((item) => item.kind === 'coffee' && item.available && inStock(item)).map((item) => item.item_key));
}

/** Anything the bar team typed in themselves. A warm amber reads as "spirit" without claiming one. */
export const DEFAULT_TINT = '#C08A3E';

const STOCK_BY_KEY = new Map<string, StockEntry>(
  [...ALCOHOL_CATALOG, ...MIXER_CATALOG, ...WATER_CATALOG, ...COFFEE_CATALOG].map((entry) => [entry.key, entry]),
);

export function tintFor(itemKey: string) {
  return STOCK_BY_KEY.get(itemKey)?.tint ?? DEFAULT_TINT;
}

export function isFizzy(itemKey: string | null) {
  return Boolean(itemKey && STOCK_BY_KEY.get(itemKey)?.fizzy);
}

type Recipe = {
  key: string;
  name: string;
  /** The pour that goes on the ticket. Null makes it a zero-proof drink. */
  spirit: string | null;
  mix: string;
  /** Stock slugs that must all be on site before this can appear. */
  needs: string[];
  strength: DrinkStrength;
};

/**
 * Recipes are never shown as a wishlist. Each one only reaches the menu once every ingredient it
 * needs is actually stocked, which is why a fresh event starts with a short zero-proof list and
 * grows the moment a bottle is added.
 */
export const COCKTAIL_CATALOG: Recipe[] = [
  { key: 'gin-tonic', name: 'Gin & tonic', spirit: 'Gin', mix: 'Tonic water, lime', needs: ['gin', 'tonic-water'], strength: 'standard' },
  { key: 'gin-lemonade', name: 'Gin & lemonade', spirit: 'Gin', mix: 'Lemonade', needs: ['gin', 'lemonade'], strength: 'standard' },
  { key: 'gin-fizz', name: 'Gin fizz', spirit: 'Gin', mix: 'Sugar syrup, soda water', needs: ['gin', 'soda-water', 'simple-syrup'], strength: 'standard' },
  { key: 'tom-collins', name: 'Tom Collins', spirit: 'Gin', mix: 'Lemonade, soda water', needs: ['gin', 'lemonade', 'soda-water'], strength: 'light' },
  { key: 'dry-martini', name: 'Dry martini', spirit: 'Gin', mix: 'Dry vermouth', needs: ['gin', 'dry-vermouth'], strength: 'strong' },
  { key: 'negroni', name: 'Negroni', spirit: 'Gin', mix: 'Campari, sweet vermouth', needs: ['gin', 'campari', 'sweet-vermouth'], strength: 'strong' },
  { key: 'french-75', name: 'French 75', spirit: 'Gin', mix: 'Prosecco', needs: ['gin', 'prosecco'], strength: 'strong' },
  { key: 'vodka-soda', name: 'Vodka soda', spirit: 'Vodka', mix: 'Soda water, lime', needs: ['vodka', 'soda-water'], strength: 'standard' },
  { key: 'vodka-lemonade', name: 'Vodka lemonade', spirit: 'Vodka', mix: 'Lemonade', needs: ['vodka', 'lemonade'], strength: 'standard' },
  { key: 'vodka-cranberry', name: 'Vodka cranberry', spirit: 'Vodka', mix: 'Cranberry juice', needs: ['vodka', 'cranberry-juice'], strength: 'standard' },
  { key: 'screwdriver', name: 'Screwdriver', spirit: 'Vodka', mix: 'Orange juice', needs: ['vodka', 'orange-juice'], strength: 'standard' },
  { key: 'sea-breeze', name: 'Sea breeze', spirit: 'Vodka', mix: 'Cranberry, grapefruit', needs: ['vodka', 'cranberry-juice', 'grapefruit-juice'], strength: 'standard' },
  { key: 'moscow-mule', name: 'Moscow mule', spirit: 'Vodka', mix: 'Ginger beer, lime', needs: ['vodka', 'ginger-beer'], strength: 'standard' },
  { key: 'vodka-red-bull', name: 'Vodka Red Bull', spirit: 'Vodka', mix: 'Red Bull', needs: ['vodka', 'red-bull'], strength: 'strong' },
  { key: 'vodka-v', name: 'Vodka V', spirit: 'Vodka', mix: 'V', needs: ['vodka', 'v-energy'], strength: 'strong' },
  { key: 'vodka-martini', name: 'Vodka martini', spirit: 'Vodka', mix: 'Dry vermouth', needs: ['vodka', 'dry-vermouth'], strength: 'strong' },
  { key: 'espresso-martini', name: 'Espresso martini', spirit: 'Vodka', mix: 'Coffee liqueur, espresso', needs: ['vodka', 'coffee-liqueur', 'espresso'], strength: 'strong' },
  { key: 'white-russian', name: 'White Russian', spirit: 'Vodka', mix: 'Coffee liqueur, cream', needs: ['vodka', 'coffee-liqueur', 'cream'], strength: 'strong' },
  { key: 'bloody-mary', name: 'Bloody Mary', spirit: 'Vodka', mix: 'Tomato juice', needs: ['vodka', 'tomato-juice'], strength: 'standard' },
  { key: 'cosmopolitan', name: 'Cosmopolitan', spirit: 'Vodka', mix: 'Triple sec, cranberry', needs: ['vodka', 'triple-sec', 'cranberry-juice'], strength: 'strong' },
  { key: 'blue-lagoon', name: 'Blue lagoon', spirit: 'Vodka', mix: 'Blue curaçao, lemonade', needs: ['vodka', 'blue-curacao', 'lemonade'], strength: 'standard' },
  { key: 'long-island', name: 'Long Island', spirit: 'Everything', mix: 'Triple sec, coke', needs: ['vodka', 'gin', 'white-rum', 'tequila', 'triple-sec', 'coke'], strength: 'strong' },
  { key: 'margarita', name: 'Margarita', spirit: 'Tequila', mix: 'Triple sec, lime', needs: ['tequila', 'triple-sec'], strength: 'strong' },
  { key: 'paloma', name: 'Paloma', spirit: 'Tequila', mix: 'Grapefruit soda', needs: ['tequila', 'grapefruit-soda'], strength: 'standard' },
  { key: 'tequila-sunrise', name: 'Tequila sunrise', spirit: 'Tequila', mix: 'Orange juice', needs: ['tequila', 'orange-juice'], strength: 'standard' },
  { key: 'ranch-water', name: 'Ranch water', spirit: 'Tequila', mix: 'Sparkling water, lime', needs: ['tequila', 'sparkling-water'], strength: 'light' },
  { key: 'tequila-soda', name: 'Tequila soda', spirit: 'Tequila', mix: 'Soda water, lime', needs: ['tequila', 'soda-water'], strength: 'standard' },
  { key: 'rum-coke', name: 'Rum & coke', spirit: 'White rum', mix: 'Coke, lime', needs: ['white-rum', 'coke'], strength: 'standard' },
  { key: 'mojito', name: 'Mojito', spirit: 'White rum', mix: 'Lime, mint, soda water', needs: ['white-rum', 'soda-water', 'lime-cordial'], strength: 'standard' },
  { key: 'daiquiri', name: 'Daiquiri', spirit: 'White rum', mix: 'Sugar syrup, lime', needs: ['white-rum', 'simple-syrup'], strength: 'strong' },
  { key: 'pina-colada', name: 'Piña colada', spirit: 'White rum', mix: 'Pineapple, coconut cream', needs: ['white-rum', 'pineapple-juice', 'coconut-cream'], strength: 'standard' },
  { key: 'dark-stormy', name: 'Dark & stormy', spirit: 'Dark rum', mix: 'Ginger beer, lime', needs: ['dark-rum', 'ginger-beer'], strength: 'standard' },
  { key: 'spiced-dry', name: 'Spiced rum & dry', spirit: 'Spiced rum', mix: 'Ginger ale', needs: ['spiced-rum', 'ginger-ale'], strength: 'standard' },
  { key: 'whiskey-coke', name: 'Whiskey & coke', spirit: 'Whiskey', mix: 'Coke', needs: ['whiskey', 'coke'], strength: 'standard' },
  { key: 'whiskey-sour', name: 'Whiskey sour', spirit: 'Whiskey', mix: 'Sugar syrup, lemon', needs: ['whiskey', 'simple-syrup'], strength: 'strong' },
  { key: 'manhattan', name: 'Manhattan', spirit: 'Whiskey', mix: 'Sweet vermouth, bitters', needs: ['whiskey', 'sweet-vermouth', 'bitters'], strength: 'strong' },
  { key: 'old-fashioned', name: 'Old fashioned', spirit: 'Bourbon', mix: 'Bitters, sugar', needs: ['bourbon', 'bitters'], strength: 'strong' },
  { key: 'bourbon-ginger', name: 'Bourbon & ginger', spirit: 'Bourbon', mix: 'Ginger ale', needs: ['bourbon', 'ginger-ale'], strength: 'standard' },
  { key: 'scotch-soda', name: 'Scotch & soda', spirit: 'Scotch', mix: 'Soda water', needs: ['scotch', 'soda-water'], strength: 'standard' },
  { key: 'brandy-dry', name: 'Brandy & dry', spirit: 'Brandy', mix: 'Ginger ale', needs: ['brandy', 'ginger-ale'], strength: 'standard' },
  { key: 'aperol-spritz', name: 'Aperol spritz', spirit: 'Aperol', mix: 'Prosecco, soda water', needs: ['aperol', 'prosecco', 'soda-water'], strength: 'light' },
  { key: 'hugo-spritz', name: 'Hugo spritz', spirit: 'Elderflower liqueur', mix: 'Prosecco, soda water', needs: ['elderflower-liqueur', 'prosecco', 'soda-water'], strength: 'light' },
  { key: 'limoncello-spritz', name: 'Limoncello spritz', spirit: 'Limoncello', mix: 'Prosecco, soda water', needs: ['limoncello', 'prosecco', 'soda-water'], strength: 'light' },
  { key: 'americano', name: 'Americano', spirit: 'Campari', mix: 'Sweet vermouth, soda', needs: ['campari', 'sweet-vermouth', 'soda-water'], strength: 'light' },
  { key: 'amaretto-sour', name: 'Amaretto sour', spirit: 'Amaretto', mix: 'Lemonade', needs: ['amaretto', 'lemonade'], strength: 'standard' },
  { key: 'irish-cream-ice', name: 'Irish cream on ice', spirit: 'Irish cream', mix: 'Over ice', needs: ['irish-cream'], strength: 'standard' },
  { key: 'mimosa', name: 'Mimosa', spirit: 'Prosecco', mix: 'Orange juice', needs: ['prosecco', 'orange-juice'], strength: 'light' },
  { key: 'bellini', name: 'Bellini', spirit: 'Prosecco', mix: 'Peach schnapps', needs: ['prosecco', 'peach-schnapps'], strength: 'light' },
  { key: 'wine-spritzer', name: 'Wine spritzer', spirit: 'White wine', mix: 'Soda water', needs: ['white-wine', 'soda-water'], strength: 'light' },
  { key: 'shandy', name: 'Shandy', spirit: 'Beer', mix: 'Lemonade', needs: ['beer', 'lemonade'], strength: 'light' },
  { key: 'lemon-lime-bitters', name: 'Lemon, lime & bitters', spirit: null, mix: 'Lemonade, lime, bitters', needs: ['lemonade', 'lime-cordial', 'bitters'], strength: 'none' },
  { key: 'virgin-mojito', name: 'Virgin mojito', spirit: null, mix: 'Lime, mint, soda water', needs: ['soda-water', 'lime-cordial'], strength: 'none' },
  { key: 'shirley-temple', name: 'Shirley Temple', spirit: null, mix: 'Lemon-lime soda, cranberry', needs: ['lemon-lime-soda', 'cranberry-juice'], strength: 'none' },
  { key: 'espresso-tonic', name: 'Espresso tonic', spirit: null, mix: 'Espresso, tonic water', needs: ['espresso', 'tonic-water'], strength: 'none' },
  { key: 'ginger-lime', name: 'Ginger & lime', spirit: null, mix: 'Ginger beer, lime', needs: ['ginger-beer', 'lime-cordial'], strength: 'none' },
  { key: 'arnold-palmer', name: 'Arnold Palmer', spirit: null, mix: 'Iced tea, lemonade', needs: ['iced-tea', 'lemonade'], strength: 'none' },
  { key: 'virgin-colada', name: 'Virgin colada', spirit: null, mix: 'Pineapple, coconut cream', needs: ['pineapple-juice', 'coconut-cream'], strength: 'none' },
  { key: 'cranberry-fizz', name: 'Cranberry fizz', spirit: null, mix: 'Cranberry, soda water', needs: ['cranberry-juice', 'soda-water'], strength: 'none' },
];

export const CATALOGS: Record<Exclude<BarKind, 'cocktail'>, StockEntry[]> = {
  alcohol: ALCOHOL_CATALOG,
  mixer: MIXER_CATALOG,
  water: WATER_CATALOG,
  coffee: COFFEE_CATALOG,
};

export const STRENGTH_LABELS: Record<DrinkStrength, string> = {
  none: 'Zero proof',
  light: 'Light',
  standard: 'Standard',
  strong: 'Strong',
};

export function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const BAR_COLUMNS = 'id,event_id,kind,item_key,name,detail,available,guest_disabled,custom,position';
/**
 * Bottle counts arrived in a later migration than the bar itself. A project that has not run it yet
 * must still be able to pour drinks, so the first 42703 downgrades every later read instead of
 * emptying the whole menu.
 */
let counting = true;
const barCache = new Map<string, BarItem[]>();

/** Lets the order screens paint the menu from the event dashboard immediately, then refresh quietly. */
export function getCachedEventBar(eventId: string) {
  const rows = barCache.get(eventId);
  return rows ? rows.map((row) => ({ ...row })) : undefined;
}

function rememberBar(eventId: string, rows: BarItem[]) {
  barCache.set(eventId, rows.map((row) => ({ ...row })));
  return rows;
}

export function bottleCountsReady() {
  return counting;
}

function missingColumn(error: { code?: string; message?: string }) {
  return error.code === '42703' || Boolean(error.message?.includes('quantity'));
}

function barColumns() {
  return counting ? `${BAR_COLUMNS},quantity` : BAR_COLUMNS;
}

export async function getEventBar(eventId: string, prepareStock = false) {
  const client = requireClient();
  if (prepareStock) {
    const { error } = await client.rpc('prepare_event_stock', { target_event_id: eventId });
    if (error) throw error;
  }
  const read = (columns: string) => client
    .from('event_bar_items')
    .select(columns)
    .eq('event_id', eventId)
    .order('kind')
    .order('position')
    .order('name');

  if (counting) {
    const { data, error } = await read(`${BAR_COLUMNS},quantity`);
    if (!error) return rememberBar(eventId, (data ?? []) as unknown as BarItem[]);
    if (!missingColumn(error)) throw error;
    counting = false;
  }
  const { data, error } = await read(BAR_COLUMNS);
  if (error) throw error;
  return rememberBar(eventId, ((data ?? []) as unknown as Array<Omit<BarItem, 'quantity'>>).map((row) => ({ ...row, quantity: null })));
}

export type BarItemInput = {
  kind: BarKind;
  itemKey: string;
  name: string;
  detail?: string | null;
  available: boolean;
  guestDisabled?: boolean;
  custom?: boolean;
  position?: number;
};

/** One switch per line. Flipping it on puts the line on the guest menu; off pulls it straight back. */
export async function setBarItem(eventId: string, input: BarItemInput) {
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  const { data, error } = await client
    .from('event_bar_items')
    .upsert({
      event_id: eventId,
      kind: input.kind,
      item_key: input.itemKey,
      name: input.name.trim(),
      detail: input.detail?.trim() || null,
      available: input.available,
      ...(input.guestDisabled === undefined ? {} : { guest_disabled: input.guestDisabled }),
      custom: input.custom ?? false,
      position: input.position ?? 0,
      created_by: userData.user?.id ?? null,
    }, { onConflict: 'event_id,kind,item_key' })
    .select(barColumns())
    .single();
  if (error) throw error;
  const saved = data as unknown as Omit<BarItem, 'quantity'> & { quantity?: number | null };
  return { ...saved, quantity: saved.quantity ?? null };
}

/** The same switch, thrown across a whole shelf at once. */
export async function setBarItems(eventId: string, inputs: BarItemInput[]) {
  if (!inputs.length) return;
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  const { error } = await client
    .from('event_bar_items')
    .upsert(inputs.map((input) => ({
      event_id: eventId,
      kind: input.kind,
      item_key: input.itemKey,
      name: input.name.trim(),
      detail: input.detail?.trim() || null,
      available: input.available,
      ...(input.guestDisabled === undefined ? {} : { guest_disabled: input.guestDisabled }),
      custom: input.custom ?? false,
      position: input.position ?? 0,
      created_by: userData.user?.id ?? null,
    })), { onConflict: 'event_id,kind,item_key' });
  if (error) throw error;
}

/** Counting bottles. Zero keeps the line on the shelf but takes it off what guests can order. */
export async function setBarQuantity(itemId: string, quantity: number) {
  const { error } = await requireClient()
    .from('event_bar_items')
    .update({ quantity: Math.max(0, Math.min(999, quantity)) })
    .eq('id', itemId)
    .select('id')
    .single();
  if (!error) return;
  if (missingColumn(error)) {
    counting = false;
    throw new Error('Bottle counts need the latest database migration.');
  }
  throw error;
}

export async function removeBarItem(itemId: string) {
  const { error } = await requireClient().from('event_bar_items').delete().eq('id', itemId);
  if (error) throw error;
}

/** Clears a whole shelf in one go, so a bar team can start from nothing rather than untick a wall. */
export async function clearBarKind(eventId: string, kind: BarKind) {
  const { error } = await requireClient()
    .from('event_bar_items')
    .update({ available: false })
    .eq('event_id', eventId)
    .eq('kind', kind)
    // Ice is permanent. Clearing the water shelf must never take it off the bar.
    .neq('item_key', ICE);
  if (error) throw error;
}

export type BarMenu = {
  pours: BarItem[];
  mixers: BarItem[];
  waters: BarItem[];
  cocktails: MenuDrink[];
  /** Every stock slug on site, which is what decides whether a recipe can be poured. */
  stocked: Set<string>;
};

/** A cocktail wears its spirit's colour, or its lead mixer's when there is no spirit in it. */
function recipeTint(recipe: Recipe) {
  const spirit = recipe.needs.find((need) => ALCOHOL_CATALOG.some((entry) => entry.key === need));
  return tintFor(spirit ?? recipe.needs[0] ?? '');
}

function recipeToDrink(recipe: Recipe): MenuDrink {
  return { key: recipe.key, name: recipe.name, alcohol: recipe.spirit, mixer: recipe.mix, strength: recipe.strength, detail: recipe.mix, tint: recipeTint(recipe) };
}

/**
 * A cocktail reaches the menu when the bar holds every ingredient AND the bar team has not taken it
 * off. Absence of a row means "yes, if we can make it" — so stocking gin and tonic is enough, and
 * pulling the gin & tonic line is a single deliberate switch.
 */
export function buildBarMenu(items: BarItem[], fullMenu = false, showDepleted = false): BarMenu {
  const visible = (item: BarItem) => item.available && (showDepleted || inStock(item));
  const stockedKeys = (ingredients: BarItem[]) => new Set(ingredients.filter(inStock).map((item) => item.item_key));
  if (fullMenu) {
    const eventId = items[0]?.event_id ?? '';
    const byKey = new Map(items.map((item) => [`${item.kind}:${item.item_key}`, item]));
    const disabled = new Set(items.filter((item) => item.guest_disabled).map((item) => `${item.kind}:${item.item_key}`));
    const catalogItems = (kind: Exclude<BarKind, 'cocktail'>, entries: StockEntry[]) => entries
      .filter((entry) => !disabled.has(`${kind}:${entry.key}`))
      .map<BarItem>((entry, position) => ({
      id: `catalog-${kind}-${entry.key}`,
      event_id: eventId,
      kind,
      item_key: entry.key,
      name: entry.name,
      detail: null,
      available: true,
      guest_disabled: false,
      custom: false,
      position,
      quantity: byKey.get(`${kind}:${entry.key}`)?.quantity ?? null,
      }))
      .filter(visible);
    const catalogKeys = new Set([...ALCOHOL_CATALOG, ...MIXER_CATALOG, ...WATER_CATALOG].map((entry) => entry.key));
    const custom = items.filter((item) => item.custom && !item.guest_disabled && visible(item) && (item.kind === 'cocktail' || !catalogKeys.has(item.item_key)));
    const pours = [...catalogItems('alcohol', ALCOHOL_CATALOG), ...custom.filter((item) => item.kind === 'alcohol')];
    const mixers = [...catalogItems('mixer', MIXER_CATALOG), ...custom.filter((item) => item.kind === 'mixer')];
    const waters = [...catalogItems('water', WATER_CATALOG), ...custom.filter((item) => item.kind === 'water')];
    const stocked = stockedKeys([...pours, ...mixers, ...waters]);
    const houseCocktails = custom
      .filter((item) => item.kind === 'cocktail')
      .map<MenuDrink>((item) => ({ key: item.item_key, name: item.name, alcohol: null, mixer: item.detail, strength: 'standard', detail: item.detail, tint: DEFAULT_TINT }));
    const depleted = new Set(items.filter((item) => item.kind !== 'cocktail' && item.quantity === 0).map((item) => item.item_key));
    const cocktails = COCKTAIL_CATALOG
      .filter((recipe) => !disabled.has(`cocktail:${recipe.key}`))
      .map((recipe) => ({ ...recipeToDrink(recipe), outOfStock: recipe.needs.some((key) => depleted.has(key)) }))
      .filter((recipe) => showDepleted || !recipe.outOfStock);
    return { pours, mixers, waters, cocktails: [...houseCocktails, ...cocktails], stocked };
  }

  const live = items.filter((item) => item.kind === 'cocktail' ? item.available : visible(item));
  const pours = live.filter((item) => item.kind === 'alcohol');
  const mixers = live.filter((item) => item.kind === 'mixer');
  const waters = live.filter((item) => item.kind === 'water');
  const stocked = stockedKeys([...pours, ...mixers, ...waters]);
  const pulled = new Set(items.filter((item) => item.kind === 'cocktail' && !item.available).map((item) => item.item_key));

  // Only the bar's own inventions are listed straight from the table. Catalog rows exist purely to
  // record an on/off decision, so listing them here as well would double them up on the menu.
  const houseCocktails = live
    .filter((item) => item.kind === 'cocktail' && item.custom)
    .map<MenuDrink>((item) => ({ key: item.item_key, name: item.name, alcohol: null, mixer: item.detail, strength: 'standard', detail: item.detail, tint: DEFAULT_TINT }));
  const listed = new Set([...pours, ...mixers, ...waters].map((item) => item.item_key));
  const poured = COCKTAIL_CATALOG
    .filter((recipe) => !pulled.has(recipe.key) && recipe.needs.every((need) => listed.has(need)))
    .map((recipe) => ({ ...recipeToDrink(recipe), outOfStock: !recipe.needs.every((need) => stocked.has(need)) }));

  return { pours, mixers, waters, cocktails: [...houseCocktails, ...poured], stocked };
}

/** Every recipe the current stock can reach, with the bar team's on/off decision resolved. */
export function makeableCocktails(items: BarItem[], fullMenu = false) {
  const { stocked } = buildBarMenu(items);
  const pulled = new Set(items
    .filter((item) => item.kind === 'cocktail' && (fullMenu ? item.guest_disabled : !item.available))
    .map((item) => item.item_key));
  return COCKTAIL_CATALOG
    .filter((recipe) => fullMenu || recipe.needs.every((need) => stocked.has(need)))
    .map((recipe) => ({ ...recipeToDrink(recipe), on: !pulled.has(recipe.key) }));
}

/**
 * Spirits that are commonly served with two mixers ("Vodka, soda & lime", "Tequila, orange & grenadine").
 * Every other base takes one mixer; alcohol free takes up to two.
 */
export const TWO_MIXER_POUR_KEYS = ['vodka', 'gin', 'tequila', 'white-rum', 'dark-rum', 'spiced-rum', 'peach-schnapps'] as const;
/** How many mixers a base takes. Accepts a pour's key or its name; null is alcohol free. */
export function mixerLimitFor(base: string | null | undefined) {
  if (!base) return 2;
  return (TWO_MIXER_POUR_KEYS as readonly string[]).includes(base.trim().toLowerCase().replace(/\s+/g, '-')) ? 2 : 1;
}

/** Names a built drink the way a bartender would call it out: "Vodka & coke", "Vodka, coke & lemonade". */
export function nameBuiltDrink(pour: string | null, mixer: string | null, mixerKey?: string, mixer2?: string | null) {
  if (pour && mixerKey === ICE) return `${pour}, on the rocks`;
  if (mixer && mixer2) {
    const named = pour ? `${pour}, ${mixer.toLowerCase()} & ${mixer2.toLowerCase()}` : `${mixer} & ${mixer2.toLowerCase()}`;
    // Tickets hold 60 characters; the ingredients still list both mixers in full.
    return named.length <= 60 ? named : `${(pour ?? mixer).slice(0, 44)} with 2 mixers`;
  }
  if (pour && mixer) return `${pour} & ${mixer.toLowerCase()}`;
  if (pour) return `${pour}, neat`;
  if (mixer) return mixer;
  return 'Bar choice';
}

/** True when the bar still holds everything a past order needed, so it can be sent again as-is. */
export function isReorderable(drink: { drink_name: string; alcohol: string | null; mixer: string | null; mixer_2?: string | null }, menu: BarMenu) {
  const held = (value: string | null, pool: BarItem[]) =>
    !value || pool.some((item) => inStock(item) && item.name.toLowerCase() === value.toLowerCase());
  const same = (left: string | null, right: string | null) => (left?.trim().toLowerCase() ?? '') === (right?.trim().toLowerCase() ?? '');
  const matches = (cocktail: MenuDrink) => same(cocktail.name, drink.drink_name) && same(cocktail.alcohol, drink.alcohol) && same(cocktail.mixer, drink.mixer);
  const recipe = drink.mixer_2 ? undefined : menu.cocktails.find(matches);
  if (recipe) return !recipe.outOfStock;
  if (!drink.mixer_2 && COCKTAIL_CATALOG.some((cocktail) => same(cocktail.name, drink.drink_name) && same(cocktail.spirit, drink.alcohol) && same(cocktail.mix, drink.mixer))) return false;
  return held(drink.alcohol, menu.pours) && held(drink.mixer, [...menu.mixers, ...menu.waters]) && held(drink.mixer_2 ?? null, [...menu.mixers, ...menu.waters]);
}

/** Every mixer in a drink, in order: the first and the optional second. */
export function drinkMixers(drink: { mixer: string | null; mixer_2?: string | null }) {
  return [drink.mixer, drink.mixer_2].filter((value): value is string => Boolean(value?.trim()));
}

/** The ingredient line under a drink: "Vodka · Coke · Lemonade". */
export function drinkSpec(drink: { alcohol: string | null; mixer: string | null; mixer_2?: string | null }, separator = ' · ') {
  return [drink.alcohol, ...drinkMixers(drink)].filter(Boolean).join(separator);
}
