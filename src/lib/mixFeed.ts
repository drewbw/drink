import { bestNextBuys, categoryOf, CLASSICS, COCKTAIL_BY_KEY, COCKTAILS, isHot, missingFor, uses, type Cocktail, type DrinkCategory, type Flavour, type Suggestion } from './cocktails';
import type { RatingSummary } from './cocktailRatings';
import type { BarShelfItem, MadeDrink } from './myBar';

/**
 * The Mix home: a short, fresh, personal mix of drinks every day, for one category (cocktails, coffee, tea, smoothies,
 * shakes, juices, refreshers) or all of them. Today's pick, what you can make now, a short "For you" list, then a few
 * rows (trending, one bottle away, because you liked, a daily theme) and a way into the rest. Ranked by what you can
 * make, what you tend to like, what drink2 members rate and a daily shuffle; with "All", the time of day leans it
 * (coffee in the morning, cocktails in the evening). Variants (oat milk, caramel...) show once, as their best match.
 */
export type FeedCategory = DrinkCategory | 'all';
export type FeedReason = { icon: 'checkmark-circle' | 'flame' | 'heart' | 'add-circle' | 'flash' | 'sparkles' | 'leaf'; label: string };
export type FeedRail = { id: string; title: string; items: Suggestion[]; more?: { ready?: boolean; query?: string; category?: DrinkCategory } };
export type FeedItem =
  | { type: 'today'; id: string; suggestion: Suggestion }
  | { type: 'stock'; id: string; kitchen?: boolean }
  | { type: 'rail'; id: string; rail: FeedRail }
  | { type: 'grid'; id: string; title: string; items: { suggestion: Suggestion; reason: FeedReason }[] }
  | { type: 'unlock'; id: string; item: BarShelfItem; drinks: Suggestion[] }
  | { type: 'end'; id: string; total: number };

type Input = { bar: Set<string>; saved: Set<string>; made: MadeDrink[]; ratings: Record<string, RatingSummary>; salt: number; category?: FeedCategory; now?: Date };

const FLAVOURS: (keyof Flavour)[] = ['sweet', 'sour', 'bitter', 'boozy', 'fresh'];
const LIKE_WORD: Record<keyof Flavour, string> = { sweet: 'sweet drinks', sour: 'sours', bitter: 'bitter drinks', boozy: 'strong drinks', fresh: 'fresh drinks' };
const POPULAR: Record<DrinkCategory, string[]> = {
  cocktail: ['espresso-martini', 'margarita', 'aperol-spritz', 'negroni', 'mojito', 'old-fashioned', 'pornstar-martini', 'paloma', 'whiskey-sour', 'french-75', 'pina-colada', 'cosmopolitan'],
  coffee: ['flat-white', 'latte', 'cappuccino', 'iced-latte', 'long-black', 'mocha', 'oat-latte', 'espresso', 'iced-oat-latte', 'caramel-frappe', 'hot-chocolate', 'cold-brew'],
  tea: ['chai-latte', 'matcha-latte', 'english-breakfast-tea', 'iced-matcha-latte', 'classic-milk-tea-boba', 'london-fog', 'peach-iced-tea', 'earl-grey-tea', 'turmeric-latte', 'brown-sugar-boba'],
  smoothie: ['strawberry-banana-smoothie', 'berry-blast-smoothie', 'tropical-smoothie', 'mango-lassi-smoothie', 'peanut-butter-banana-smoothie', 'green-goddess-smoothie', 'banana-smoothie', 'blueberry-oat-smoothie'],
  shake: ['chocolate-milkshake', 'vanilla-milkshake', 'strawberry-milkshake', 'cookies-and-cream-milkshake', 'caramel-milkshake', 'loaded-chocolate-shake', 'chocolate-thickshake', 'coke-float'],
  juice: ['fresh-orange-juice', 'green-machine-juice', 'abc-juice', 'orange-carrot-and-ginger-juice', 'watermelon-and-mint-juice', 'ginger-shot', 'apple-celery-and-ginger-juice', 'pineapple-and-mint-juice'],
  refresher: ['fresh-lemonade', 'pink-lemonade', 'sparkling-fresh-lemonade', 'watermelon-agua-fresca', 'vanilla-italian-cream-soda', 'cucumber-mint-water', 'virgin-margarita', 'lime-and-soda'],
};
const FRUIT = ['orange-juice', 'pineapple-juice', 'cranberry-juice', 'mango-juice', 'peach-juice', 'strawberries', 'raspberries', 'blackberries', 'watermelon', 'passion-fruit', 'raspberry-liqueur', 'peach-schnapps', 'melon-liqueur'];
const iced = (c: Cocktail) => c.ingredients.some((item) => item.key === null && item.name === 'Ice' && !/^for /i.test(item.amount));

type Theme = { id: string; title: string; category: DrinkCategory; test: (cocktail: Cocktail) => boolean };
const THEMES: Theme[] = [
  // Cocktails
  { id: 'spritz', category: 'cocktail', title: 'Spritz o’clock', test: (c) => uses(c, 'prosecco', 'champagne', 'soda-water', 'sparkling-water') && c.strength === 'Light' && !isHot(c) && c.flavour.boozy > 0 },
  { id: 'tiki', category: 'cocktail', title: 'Tiki time', test: (c) => uses(c, 'white-rum', 'dark-rum', 'spiced-rum', 'coconut-rum', 'cachaca') && uses(c, 'orgeat', 'falernum', 'coconut-rum', 'coconut-cream', 'passion-fruit', 'pineapple-juice') },
  { id: 'bitter', category: 'cocktail', title: 'Bitter & boozy', test: (c) => c.flavour.bitter >= 3 && c.flavour.boozy >= 3 },
  { id: 'sours', category: 'cocktail', title: 'Silky sours', test: (c) => uses(c, 'eggs') || / sour$/i.test(c.name) },
  { id: 'mocktails', category: 'cocktail', title: 'Alcohol-free cocktails', test: (c) => c.flavour.boozy === 0 },
  { id: 'agave', category: 'cocktail', title: 'Agave & smoke', test: (c) => uses(c, 'tequila', 'mezcal') },
  { id: 'martini', category: 'cocktail', title: 'Martini hour', test: (c) => c.shape === 'coupe' && c.flavour.boozy >= 4 },
  { id: 'fruity', category: 'cocktail', title: 'Fruity & fun', test: (c) => uses(c, ...FRUIT) && c.flavour.sweet >= 3 },
  { id: 'bubbles', category: 'cocktail', title: 'Bubbles', test: (c) => uses(c, 'champagne', 'prosecco') },
  // Coffee
  { id: 'iced-coffee', category: 'coffee', title: 'Iced coffee', test: iced },
  { id: 'cafe-classics', category: 'coffee', title: 'Café classics', test: (c) => !c.variantOf && /^(espresso|flat white|latte|cappuccino|long black|macchiato|piccolo|magic|cortado|mocha)$/i.test(c.name) },
  { id: 'sweet-coffee', category: 'coffee', title: 'Sweet treats', test: (c) => c.flavour.sweet >= 4 },
  { id: 'hot-chocolate', category: 'coffee', title: 'Hot chocolate', test: (c) => /hot chocolate/i.test(c.name) },
  // Tea
  { id: 'iced-tea', category: 'tea', title: 'Iced tea', test: iced },
  { id: 'boba', category: 'tea', title: 'Bubble tea', test: (c) => uses(c, 'tapioca-pearls') },
  { id: 'tea-lattes', category: 'tea', title: 'Tea lattes', test: (c) => /latte|fog|chai/i.test(c.name) },
  { id: 'herbal', category: 'tea', title: 'Caffeine-free', test: (c) => uses(c, 'peppermint-tea', 'chamomile-tea', 'rooibos', 'hibiscus-tea', 'turmeric') },
  // Smoothies
  { id: 'green-smoothies', category: 'smoothie', title: 'Green smoothies', test: (c) => uses(c, 'spinach', 'kale', 'cucumber', 'avocado', 'matcha') },
  { id: 'berry-smoothies', category: 'smoothie', title: 'Berry smoothies', test: (c) => uses(c, 'strawberries', 'raspberries', 'blueberries', 'mixed-berries') },
  { id: 'tropical-smoothies', category: 'smoothie', title: 'Tropical', test: (c) => uses(c, 'mango', 'pineapple', 'passion-fruit', 'coconut-milk', 'coconut-water') },
  { id: 'protein-smoothies', category: 'smoothie', title: 'Protein-packed', test: (c) => uses(c, 'protein-powder', 'peanut-butter') },
  // Shakes
  { id: 'milkshakes', category: 'shake', title: 'Milk-bar classics', test: (c) => /milkshake$/i.test(c.name) },
  { id: 'loaded', category: 'shake', title: 'Loaded shakes', test: (c) => /^loaded/i.test(c.name) },
  { id: 'floats', category: 'shake', title: 'Spiders & floats', test: (c) => !!c.look?.scoop },
  { id: 'protein-shakes', category: 'shake', title: 'Protein shakes', test: (c) => uses(c, 'protein-powder') },
  // Juices
  { id: 'green-juices', category: 'juice', title: 'Green juices', test: (c) => uses(c, 'spinach', 'kale', 'celery', 'cucumber') },
  { id: 'citrus-juices', category: 'juice', title: 'Citrus', test: (c) => uses(c, 'orange', 'grapefruit', 'lemon', 'lime') },
  { id: 'sparkling-juices', category: 'juice', title: 'Sparkling juices', test: (c) => /^sparkling/i.test(c.name) },
  { id: 'shots', category: 'juice', title: 'Wellness shots', test: (c) => / shot$/i.test(c.name) },
  // Refreshers
  { id: 'lemonades', category: 'refresher', title: 'Lemonades', test: (c) => /lemonade|limeade/i.test(c.name) },
  { id: 'italian-sodas', category: 'refresher', title: 'Italian sodas', test: (c) => /italian/i.test(c.name) },
  { id: 'frescas', category: 'refresher', title: 'Agua frescas', test: (c) => /agua|horchata/i.test(c.name) },
  { id: 'waters', category: 'refresher', title: 'Infused waters', test: (c) => / water$/i.test(c.name) },
  { id: 'mocktails', category: 'refresher', title: 'Mocktails', test: (c) => /virgin|mocktail/i.test(c.name) },
];
const FESTIVE_KEYS = new Set(['eggnog', 'mulled-wine', 'poinsettia', 'kir-royale', 'champagne-cocktail', 'french-75', 'cosmopolitan', 'mimosa', 'bellini', 'rossini', 'coquito', 'brandy-alexander', 'russian-spring-punch', 'seelbach', 'negroni-sbagliato', 'gingerbread-latte']);
const FESTIVE: Theme = { id: 'festive', category: 'cocktail', title: 'Festive fizz', test: (c) => FESTIVE_KEYS.has(c.key) || (uses(c, 'champagne', 'prosecco') && uses(c, 'cranberry-juice', 'creme-de-cassis', 'raspberry-liqueur', 'strawberries', 'raspberries')) };

/** With "All": what suits the hour. Coffee, tea and smoothies in the morning; juices and refreshers by day; cocktails at night. */
function hourBoost(category: DrinkCategory, hour: number) {
  const morning = hour >= 5 && hour < 11, day = hour >= 11 && hour < 17, evening = hour >= 17 || hour < 2;
  if (morning) return { coffee: 1.6, tea: 1.1, smoothie: 1.2, juice: .9, shake: 0, refresher: .3, cocktail: -2.5 }[category];
  if (day) return { coffee: .5, tea: .5, smoothie: .8, juice: .8, shake: .8, refresher: 1, cocktail: -.6 }[category];
  if (evening) return { coffee: -.8, tea: .2, smoothie: -.4, juice: -.3, shake: .2, refresher: .2, cocktail: 1.8 }[category];
  return { coffee: -1, tea: 1.2, smoothie: -.5, juice: -.5, shake: .4, refresher: .2, cocktail: .4 }[category];
}

/** A small, fast, seeded random number in [0, 1): the same day and seed always give the same feed. */
function seeded(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  hash += hash << 13; hash ^= hash >>> 7; hash += hash << 3; hash ^= hash >>> 17; hash += hash << 5;
  return ((hash >>> 0) % 100000) / 100000;
}

/** Your taste, as an average flavour profile of what you rated well, made or saved. Null until there's something to go on. */
function tasteProfile(made: MadeDrink[], saved: Set<string>) {
  const picks = [...made.filter((entry) => entry.rating >= 4).map((entry) => entry.key), ...saved].map((key) => COCKTAIL_BY_KEY.get(key)).filter((c): c is Cocktail => Boolean(c));
  if (!picks.length) return null;
  const profile = Object.fromEntries(FLAVOURS.map((key) => [key, picks.reduce((sum, c) => sum + c.flavour[key], 0) / picks.length])) as Flavour;
  const top = FLAVOURS.reduce((best, key) => profile[key] > profile[best] ? key : best, FLAVOURS[0]);
  return { profile, top };
}

const closeness = (a: Flavour, b: Flavour) => 1 - FLAVOURS.reduce((sum, key) => sum + Math.abs(a[key] - b[key]), 0) / (FLAVOURS.length * 5);
const mainSpirit = (c: Cocktail) => c.ingredients.find((item) => item.key)?.key ?? '';
const group = (c: Cocktail) => c.variantOf ?? c.key;
/** One drink per family of variants: the first (best-ranked) one wins. */
function unique(list: Suggestion[]) {
  const seen = new Set<string>();
  return list.filter((s) => { const key = group(s.cocktail); if (seen.has(key)) return false; seen.add(key); return true; });
}

export function buildFeed({ bar, saved, made, ratings, salt, category = 'all', now = new Date() }: Input): FeedItem[] {
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}:${salt}:${category}`;
  const hour = now.getHours();
  const taste = tasteProfile(made, saved);
  const recent = new Set(made.filter((entry) => now.getTime() - Date.parse(entry.at) < 24 * 3600_000).map((entry) => entry.key));
  const all = COCKTAILS.filter((cocktail) => category === 'all' || categoryOf(cocktail) === category).map((cocktail) => ({ cocktail, missing: missingFor(cocktail, bar) }));
  const liked = (c: Cocktail) => taste ? closeness(taste.profile, c.flavour) : .5;
  const loved = (key: string) => { const r = ratings[key]; return r && r.count >= 2 ? (r.average - 3) * .5 + Math.min(1, Math.log10(r.count + 1)) * .5 : 0; };
  const known = (c: Cocktail) => categoryOf(c) === 'cocktail' ? CLASSICS.has(c.key) : !c.variantOf;
  const score = (s: Suggestion) => 2.4 * liked(s.cocktail) + (s.missing.length === 0 ? 1.6 : s.missing.length === 1 ? .7 : 0) + loved(s.cocktail.key)
    + (known(s.cocktail) ? .45 : 0) + seeded(`${day}:${s.cocktail.key}`) * 1.5 - (recent.has(s.cocktail.key) ? 3 : 0)
    + (category === 'all' ? hourBoost(categoryOf(s.cocktail), hour) : 0);
  const ranked = unique([...all].map((s) => ({ s, score: score(s) })).sort((a, b) => b.score - a.score).map(({ s }) => s));
  const rank = new Map(ranked.map((s, i) => [s.cocktail.key, i]));
  const byRank = (list: Suggestion[]) => unique([...list].filter((s) => rank.has(s.cocktail.key)).sort((a, b) => rank.get(a.cocktail.key)! - rank.get(b.cocktail.key)!));
  if (!ranked.length) return [{ type: 'end', id: 'end', total: 0 }];

  // Today's pick: a well-known or well-loved drink near the top of your ranking, ideally one you can make. Changes daily.
  const featured = ranked.filter((s) => known(s.cocktail) || loved(s.cocktail.key) > .4);
  const makeable = featured.filter((s) => s.missing.length <= 1);
  const pickFrom = (makeable.length >= 3 ? makeable : featured.length ? featured : ranked).slice(0, 6);
  const today = pickFrom[Math.floor(seeded(`${day}:today`) * pickFrom.length)] ?? ranked[0];

  const reasonFor = (s: Suggestion): FeedReason => {
    const r = ratings[s.cocktail.key];
    if (!s.missing.length) return { icon: 'checkmark-circle', label: 'Ready now' };
    if (r && r.count >= 3 && r.average >= 4.2) return { icon: 'flame', label: 'Loved on drink2' };
    if (taste && liked(s.cocktail) >= .84) return { icon: 'heart', label: `Because you like ${LIKE_WORD[taste.top]}` };
    if (s.missing.length === 1) return { icon: 'add-circle', label: 'One away' };
    if (s.cocktail.flavour.boozy === 0 && categoryOf(s.cocktail) === 'cocktail') return { icon: 'leaf', label: 'Alcohol-free' };
    if (s.cocktail.difficulty === 1) return { icon: 'flash', label: 'Easy win' };
    return { icon: 'sparkles', label: 'Worth a try' };
  };

  // What you can make now: the best ten go in a row near the top; "For you" then leans towards discovery,
  // folding in the rest of what's ready every third pick, and never the same base three times running.
  const readyRanked = ranked.filter((s) => s !== today && !s.missing.length);
  const readyRow = readyRanked.length >= 4 ? readyRanked.slice(0, 10) : [];
  const readyQueue = readyRanked.slice(readyRow.length);
  const otherQueue = ranked.filter((s) => s !== today && s.missing.length > 0);
  const posts: Suggestion[] = [];
  const take = (queue: Suggestion[]) => {
    const last = posts.slice(-2).map((s) => mainSpirit(s.cocktail));
    const index = queue.findIndex((s, i) => i > 6 || !last.includes(mainSpirit(s.cocktail)));
    posts.push(queue.splice(Math.max(0, index), 1)[0]);
  };
  while (posts.length < 6 && (readyQueue.length || otherQueue.length)) {
    const wantReady = posts.length % 3 === 1;
    take(wantReady && readyQueue.length ? readyQueue : otherQueue.length ? otherQueue : readyQueue);
  }

  const rail = (id: string, title: string, items: Suggestion[], more?: FeedRail['more']): FeedItem | null => {
    const list = unique(items);
    return list.length >= 4 ? { type: 'rail', id: `rail-${id}`, rail: { id, title, items: list.slice(0, 10), more } } : null;
  };

  // Trending: what members rate most; until there's enough of that, the drinks everyone orders.
  const inView = (key: string) => rank.has(key) || all.some((s) => s.cocktail.key === key);
  const rated = Object.entries(ratings).filter(([key, r]) => r.count >= 1 && inView(key)).sort((a, b) => b[1].count * b[1].average - a[1].count * a[1].average).map(([key]) => key);
  const popular = category === 'all' ? (hour >= 5 && hour < 11 ? [...POPULAR.coffee.slice(0, 4), ...POPULAR.smoothie.slice(0, 3), ...POPULAR.cocktail.slice(0, 3)] : [...POPULAR.cocktail.slice(0, 5), ...POPULAR.coffee.slice(0, 3), ...POPULAR.shake.slice(0, 2)]) : POPULAR[category];
  const trendingKeys = [...new Set([...rated, ...popular])].filter((key) => COCKTAIL_BY_KEY.has(key) && inView(key)).slice(0, 10);
  const trending = rail('trending', 'Trending on drink2', trendingKeys.map((key) => all.find((s) => s.cocktail.key === key)!).filter(Boolean));

  // One bottle away: the single thing that opens up the most drinks in this category.
  // (Variants count once: oat milk unlocking twelve oat lattes is one drink, not twelve.)
  const unlocked = (key: string) => unique(all.filter((s) => s.missing.length === 1 && s.missing[0].key === key).sort((a, b) => score(b) - score(a)));
  const next = bar.size ? bestNextBuys(bar, 6).find((buy) => unlocked(buy.item.key).length >= 2) : undefined;
  const unlock: FeedItem | null = next ? { type: 'unlock', id: `unlock-${next.item.key}`, item: next.item, drinks: unlocked(next.item.key) } : null;

  // Because you liked: drinks closest in taste to the one you rated best (in this category).
  const favourite = [...made].filter((entry) => entry.rating >= 4 && (category === 'all' || (COCKTAIL_BY_KEY.get(entry.key) && categoryOf(COCKTAIL_BY_KEY.get(entry.key)!) === category)))
    .sort((a, b) => b.rating - a.rating || Date.parse(b.at) - Date.parse(a.at))[0];
  const favCocktail = favourite ? COCKTAIL_BY_KEY.get(favourite.key) : undefined;
  const because = favCocktail ? rail('because', `Because you liked the ${favCocktail.name}`,
    ranked.filter((s) => group(s.cocktail) !== group(favCocktail) && categoryOf(s.cocktail) === categoryOf(favCocktail))
      .sort((a, b) => closeness(favCocktail.flavour, b.cocktail.flavour) - closeness(favCocktail.flavour, a.cocktail.flavour))) : null;

  // Themes rotate daily; with "All" they lean to the hour, and December brings the festive one to the front.
  const pool = THEMES.filter((theme) => category === 'all' || theme.category === category);
  const themes = [...pool].sort((a, b) => (seeded(`${day}:${a.id}`) - (category === 'all' ? hourBoost(a.category, hour) * .35 : 0)) - (seeded(`${day}:${b.id}`) - (category === 'all' ? hourBoost(b.category, hour) * .35 : 0)));
  if (now.getMonth() === 11 && (category === 'all' || category === 'cocktail')) themes.unshift(FESTIVE);
  const themed = themes.map((theme) => rail(theme.id, theme.title, byRank(all.filter((s) => theme.test(s.cocktail))))).filter((item): item is FeedItem => item !== null).slice(0, 3);

  const head: FeedItem[] = [{ type: 'today', id: `today-${today.cocktail.key}`, suggestion: today }];
  if (!readyRanked.length) head.push({ type: 'stock', id: 'stock', kitchen: category !== 'all' && category !== 'cocktail' });
  else {
    const title = category === 'cocktail' || (category === 'all' && (hour >= 17 || hour < 2)) ? 'Ready tonight' : 'Ready now';
    const now2 = rail('ready', title, readyRow, { ready: true, ...(category !== 'all' ? { category } : {}) });
    if (now2) head.push(now2);
  }

  // Kept short on purpose: a handful of picks and rows, then a way into the full library.
  const items: FeedItem[] = [...head, { type: 'grid', id: 'grid-for-you', title: 'For you', items: posts.slice(0, 6).map((suggestion) => ({ suggestion, reason: reasonFor(suggestion) })) }];
  for (const block of [trending, unlock, because ?? themed[0], because ? themed[0] : themed[1]]) if (block) items.push(block);
  items.push({ type: 'end', id: 'end', total: all.length });
  return items;
}
