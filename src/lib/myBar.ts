import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ALCOHOL_CATALOG, MIXER_CATALOG, WATER_CATALOG } from './bar';
import { getSessionUser } from './supabase';

/**
 * Your own bar at home: what you have on the shelf, used to suggest cocktails you can make. Built from the same
 * catalogue the event bars use (so names and colours match everywhere), plus fresh fruit and pantry staples that
 * cocktails need. Kept on this phone, per account.
 */
export type BarShelfItem = { key: string; name: string; tint: string };
export type BarShelf = { title: string; items: BarShelfItem[] };

const pick = (keys: string[], from: { key: string; name: string; tint: string }[]) =>
  keys.map((key) => from.find((entry) => entry.key === key)).filter((entry): entry is BarShelfItem => Boolean(entry))
    .map(({ key, name, tint }) => ({ key, name, tint }));
const ALL = [...ALCOHOL_CATALOG, ...MIXER_CATALOG, ...WATER_CATALOG];

const item = (key: string, name: string, tint: string): BarShelfItem => ({ key, name, tint });

export const MY_BAR_SHELVES: BarShelf[] = [
  { title: 'Spirits', items: [
    ...pick(['vodka', 'gin', 'tequila'], ALL), item('mezcal', 'Mezcal', '#E8E2CF'),
    ...pick(['white-rum', 'dark-rum', 'spiced-rum'], ALL), item('coconut-rum', 'Coconut rum', '#F3F0E6'),
    ...pick(['bourbon'], ALL), item('rye', 'Rye whiskey', '#C27C3E'), ...pick(['whiskey', 'scotch', 'brandy'], ALL),
    item('apple-brandy', 'Apple brandy', '#D69B57'), item('pisco', 'Pisco', '#F0EBDD'), item('cachaca', 'Cachaça', '#EFEADB'),
    item('sloe-gin', 'Sloe gin', '#9A2C47'), item('absinthe', 'Absinthe', '#A7C97B'),
  ] },
  { title: 'Liqueurs & aperitifs', items: [
    ...pick(['triple-sec', 'aperol', 'campari', 'sweet-vermouth', 'dry-vermouth', 'coffee-liqueur', 'amaretto', 'irish-cream', 'peach-schnapps', 'elderflower-liqueur', 'blue-curacao', 'limoncello'], ALL),
    item('lillet-blanc', 'Lillet Blanc', '#EFD88E'), item('maraschino', 'Maraschino', '#ECE9DD'),
    item('green-chartreuse', 'Green Chartreuse', '#93B83F'), item('yellow-chartreuse', 'Yellow Chartreuse', '#E2C84A'),
    item('benedictine', 'Bénédictine', '#C48A2E'), item('drambuie', 'Drambuie', '#D29A3D'), item('galliano', 'Galliano', '#E9C630'),
    item('amaro', 'Amaro', '#6A3925'), item('fernet', 'Fernet', '#2F2A1F'), item('jagermeister', 'Jägermeister', '#3B2B1D'),
    item('creme-de-cacao', 'Crème de cacao', '#6A4428'), item('creme-de-menthe', 'Crème de menthe', '#4FB35C'),
    item('creme-de-cassis', 'Crème de cassis', '#5C1A36'), item('creme-de-violette', 'Crème de violette', '#8E7DBC'),
    item('raspberry-liqueur', 'Raspberry liqueur', '#8E1F43'), item('cherry-liqueur', 'Cherry liqueur', '#8A1A2C'),
    item('apricot-liqueur', 'Apricot liqueur', '#E59A48'), item('banana-liqueur', 'Banana liqueur', '#F1D55E'),
    item('melon-liqueur', 'Melon liqueur', '#7CC445'), item('apple-schnapps', 'Sour apple schnapps', '#B6D86C'),
    item('pimms', 'Pimm’s', '#9B4A2D'), item('falernum', 'Falernum', '#E7DCB4'),
  ] },
  { title: 'Wine, beer & bubbles', items: [
    ...pick(['prosecco', 'champagne', 'white-wine', 'red-wine', 'rose-wine'], ALL),
    item('port', 'Port', '#6C1D2D'), item('sherry', 'Dry sherry', '#D8B467'), ...pick(['beer', 'cider'], ALL),
  ] },
  { title: 'Mixers', items: [
    ...pick(['soda-water', 'sparkling-water', 'tonic-water', 'ginger-beer', 'ginger-ale', 'coke', 'diet-coke', 'lemonade', 'lemon-lime-soda', 'grapefruit-soda', 'iced-tea', 'red-bull'], ALL),
    item('kombucha', 'Kombucha', '#E0B56A'), item('coconut-water', 'Coconut water', '#EEF0E4'),
  ] },
  { title: 'Juices', items: [
    ...pick(['orange-juice', 'pineapple-juice', 'cranberry-juice', 'grapefruit-juice', 'apple-juice', 'tomato-juice'], ALL),
    item('peach-juice', 'Peach nectar', '#F5B98C'), item('mango-juice', 'Mango juice', '#F4B23A'),
  ] },
  { title: 'Café & tea', items: [
    item('espresso', 'Espresso', '#4A2C1C'), item('cold-brew', 'Cold brew concentrate', '#3B2416'), item('instant-coffee', 'Instant coffee', '#6B4426'),
    item('drinking-chocolate', 'Drinking chocolate', '#6B3F2A'), item('chocolate-sauce', 'Chocolate sauce', '#4A2A1A'),
    item('vanilla-syrup', 'Vanilla syrup', '#E8D3A6'), item('caramel-syrup', 'Caramel syrup', '#C8843C'), item('hazelnut-syrup', 'Hazelnut syrup', '#B98A55'),
    item('black-tea', 'English breakfast tea', '#8A4B22'), item('earl-grey', 'Earl Grey tea', '#7A4A2A'), item('green-tea', 'Green tea', '#B8C27A'),
    item('jasmine-tea', 'Jasmine tea', '#D9D59A'), item('peppermint-tea', 'Peppermint tea', '#9FC48E'), item('chamomile-tea', 'Chamomile tea', '#E8C96A'),
    item('rooibos', 'Rooibos tea', '#C0552E'), item('hibiscus-tea', 'Hibiscus tea', '#B3224A'), item('chai', 'Chai', '#B07A4A'), item('matcha', 'Matcha', '#8DB05A'),
    item('turmeric', 'Ground turmeric', '#E3A21A'), item('tapioca-pearls', 'Tapioca pearls', '#2A1C16'), item('malt-powder', 'Malt powder', '#D9B98A'), item('marshmallows', 'Marshmallows', '#F4E4EC'),
  ] },
  { title: 'Dairy & milks', items: [
    item('milk', 'Full-cream milk', '#F4F2EA'), item('skim-milk', 'Skim milk', '#EEF1F2'), item('oat-milk', 'Oat milk', '#EADFC9'), item('almond-milk', 'Almond milk', '#EFE3D2'),
    item('soy-milk', 'Soy milk', '#EEE6D2'), item('macadamia-milk', 'Macadamia milk', '#F1E8D6'), item('lactose-free-milk', 'Lactose-free milk', '#F3F1EA'),
    item('coconut-milk', 'Coconut milk', '#F4F1EA'), item('condensed-milk', 'Condensed milk', '#F1E4C2'), item('cream', 'Cream', '#FBF5E6'), item('coconut-cream', 'Coconut cream', '#F6F2E8'),
    item('yoghurt', 'Greek yoghurt', '#F5F2EA'), item('ice-cream', 'Vanilla ice cream', '#F5E9C8'), item('eggs', 'Eggs', '#F1E6CC'),
  ] },
  { title: 'Fruit & veg', items: [
    item('lime', 'Limes', '#C9DE8B'), item('lemon', 'Lemons', '#F3E39A'), item('orange', 'Oranges', '#F2B25C'), item('grapefruit', 'Grapefruits', '#F2A08A'),
    item('banana', 'Bananas', '#F2D35B'), item('strawberries', 'Strawberries', '#E3474F'), item('raspberries', 'Raspberries', '#D23A5C'), item('blueberries', 'Blueberries', '#4A5BA8'),
    item('blackberries', 'Blackberries', '#3D2340'), item('mixed-berries', 'Frozen mixed berries', '#8A2E55'), item('mango', 'Mangoes', '#F4B23A'), item('pineapple', 'Pineapple', '#F2C73C'),
    item('watermelon', 'Watermelon', '#EF6470'), item('passion-fruit', 'Passion fruit', '#6E3A5E'), item('peach', 'Peaches', '#F5A77A'), item('kiwi', 'Kiwi fruit', '#8DB33F'),
    item('apple', 'Apples', '#C9473B'), item('pear', 'Pears', '#C9D36A'), item('avocado', 'Avocados', '#6E8F3A'), item('dates', 'Dates', '#6B3A22'),
    item('cucumber', 'Cucumber', '#9BC27B'), item('celery', 'Celery', '#A9CF6E'), item('carrot', 'Carrots', '#EE8A2E'), item('beetroot', 'Beetroot', '#8E1E3E'),
    item('spinach', 'Baby spinach', '#3E7A32'), item('kale', 'Kale', '#355E2E'), item('ginger', 'Fresh ginger', '#E2C27F'), item('chilli', 'Chillies', '#D6372C'),
    item('mint', 'Mint', '#9CCB97'), item('basil', 'Basil', '#6DAE57'), item('rosemary', 'Rosemary', '#6E9466'),
  ] },
  { title: 'Pantry', items: [
    ...pick(['simple-syrup'], ALL), item('honey', 'Honey', '#E5B14C'), item('agave-syrup', 'Agave syrup', '#E7BF72'), item('maple-syrup', 'Maple syrup', '#B5722D'),
    item('orgeat', 'Orgeat', '#F0E5D0'), item('grenadine', 'Grenadine', '#C8434F'), ...pick(['bitters', 'lime-cordial'], ALL),
    item('oats', 'Rolled oats', '#D9C39A'), item('chia-seeds', 'Chia seeds', '#5A5550'), item('peanut-butter', 'Peanut butter', '#C08A4A'),
    item('hazelnut-spread', 'Chocolate hazelnut spread', '#5A3622'), item('protein-powder', 'Protein powder', '#E9E1D2'), item('cookies', 'Chocolate cookies', '#2E2420'),
  ] },
];
export const MY_BAR_ITEMS = new Map(MY_BAR_SHELVES.flatMap((shelf) => shelf.items).map((item) => [item.key, item]));

/** A sensible starting shelf: the handful of things that open up the most classic cocktails. */
export const STARTER_BAR = ['vodka', 'gin', 'white-rum', 'tequila', 'triple-sec', 'lime', 'lemon', 'simple-syrup', 'soda-water', 'tonic-water', 'ginger-beer', 'coke', 'orange-juice', 'cranberry-juice'];
/** The everyday kitchen basics for coffee, tea, smoothies, shakes, juices and refreshers. */
export const KITCHEN_STARTER = ['milk', 'oat-milk', 'banana', 'strawberries', 'honey', 'black-tea', 'ice-cream', 'yoghurt', 'oats', 'drinking-chocolate', 'lemon', 'orange', 'apple', 'soda-water', 'simple-syrup'];

/** A cocktail you made, when, and how you rated it (1-5). */
export type MadeDrink = { key: string; at: string; rating: number };

// One shared copy, so the bar page and a cocktail page always agree.
let shelf = new Set<string>();
let saved = new Set<string>();
let made: MadeDrink[] = [];
let owner: string | null = null;
let loading: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const storageKey = (id: string) => `drink2:my-bar:${id}`;
const strings = (value: unknown) => Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];

async function load() {
  const id = (await getSessionUser().catch(() => null))?.data.user?.id ?? 'guest';
  if (loaded && owner === id) return;
  owner = id;
  try {
    const raw = await AsyncStorage.getItem(storageKey(id));
    const value = raw ? JSON.parse(raw) as unknown : null;
    // Older builds saved just the list of bottles.
    const data = Array.isArray(value) ? { items: value } : (value ?? {}) as { items?: unknown; saved?: unknown; made?: unknown };
    shelf = new Set(strings(data.items).filter((key) => MY_BAR_ITEMS.has(key)));
    saved = new Set(strings(data.saved));
    made = Array.isArray(data.made) ? (data.made as MadeDrink[]).filter((entry) => entry && typeof entry.key === 'string' && typeof entry.at === 'string')
      .map((entry) => ({ key: entry.key, at: entry.at, rating: Math.min(5, Math.max(1, Math.round(Number(entry.rating) || 0))) })).slice(0, 100) : [];
  } catch { shelf = new Set(); saved = new Set(); made = []; }
  loaded = true;
  notify();
}
function ensureLoaded() {
  if (!loading) loading = load().finally(() => { loading = null; });
  return loading;
}
function save() {
  const id = owner ?? 'guest';
  void AsyncStorage.setItem(storageKey(id), JSON.stringify({ items: [...shelf], saved: [...saved], made })).catch(() => undefined);
  notify();
}

export function setInMyBar(keys: string[], on: boolean) {
  const next = new Set(shelf);
  for (const key of keys) { if (!MY_BAR_ITEMS.has(key)) continue; if (on) next.add(key); else next.delete(key); }
  shelf = next;
  save();
}
export const toggleInMyBar = (key: string) => setInMyBar([key], !shelf.has(key));
export function clearMyBar() { shelf = new Set(); save(); }

/** Saved cocktails (the bookmark on a cocktail page). */
export function toggleSaved(key: string) {
  const next = new Set(saved);
  if (next.has(key)) next.delete(key); else next.add(key);
  saved = next;
  save();
}

/** "I made this": logs it with your rating (newest first), which also tunes "Made for you". */
export function logMade(key: string, rating: number) {
  made = [{ key, at: new Date().toISOString(), rating: Math.min(5, Math.max(1, Math.round(rating))) }, ...made].slice(0, 100);
  save();
}

/** Your bar, saved cocktails and what you've made (live), and whether they've been read from the phone yet. */
export function useMyBar() {
  const [state, setState] = useState(() => ({ bar: shelf, saved, made, ready: loaded }));
  useEffect(() => {
    // Unchanged since the last render (the usual case on mount): keep the same object, so nothing re-renders.
    const listener = () => setState((now) => now.bar === shelf && now.saved === saved && now.made === made && now.ready === loaded ? now : { bar: shelf, saved, made, ready: loaded });
    listeners.add(listener);
    void ensureLoaded();
    listener();
    return () => { listeners.delete(listener); };
  }, []);
  return state;
}

/**
 * True while the bar has nothing on it (or hasn't loaded yet). Then "Need limes", "You need ..." and "one bottle away"
 * mean nothing (every drink needs everything), so screens leave them out and just show the drinks.
 */
const subscribeBar = (listener: () => void) => { listeners.add(listener); void ensureLoaded(); return () => { listeners.delete(listener); }; };
const barEmptyNow = () => !loaded || shelf.size === 0;
export function useBarEmpty() { return useSyncExternalStore(subscribeBar, barEmptyNow, barEmptyNow); }

/** Sign-out / account switch: the next read loads the new account's bar. */
export function resetMyBar() { loaded = false; owner = null; shelf = new Set(); saved = new Set(); made = []; notify(); }
