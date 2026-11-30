import { ALCOHOL_CATALOG, ICE, inStock, isReorderable, MIXER_CATALOG, nameBuiltDrink, tintFor, WATER_CATALOG, type BarItem, type MenuDrink } from './bar';
import type { DrinkStrength } from './drinks';
import { percentForStrength, ratioForPercent } from './drinkStrength';
import { supabase } from './supabase';

/**
 * Voice to drink (drink2 Platinum). Speech becomes text on the phone; the server's language model maps
 * that text onto this event's exact menu (and every key it returns is re-checked there and here). If the
 * model can't be reached, a careful on-device matcher takes over, so ordering by voice never dead-ends.
 */

type BarMenu = { pours: BarItem[]; mixers: BarItem[]; waters: BarItem[]; cocktails: MenuDrink[] };
export type VoiceMode = 'guest' | 'bar';

export type VoiceOrder = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  mixer2: string | null;
  strength: DrinkStrength;
  ice: boolean;
  notes: string | null;
  forName: string | null;
  /** The order called back the way a bartender would say it. */
  heard: string;
  tint: string;
  shape: 'rocks' | 'beer' | 'wine' | 'flute' | 'highball';
  /** A named cocktail: the bar picks its glass, as with a menu order. */
  cocktail?: boolean;
  outOfStock: boolean;
  confidence: number;
};

type Parsed = {
  kind: 'cocktail' | 'built' | 'none';
  cocktail: string | null;
  alcohol: string | null;
  mixers: string[];
  strength: 'light' | 'standard' | 'strong';
  ice: boolean | null;
  forName: string | null;
  notes: string | null;
  confidence: number;
  heard: string;
  reason: string | null;
};

export class VoiceOrderError extends Error {}

const WINE = new Set(['red-wine', 'white-wine', 'rose-wine']);
const BUBBLES = new Set(['prosecco', 'champagne']);
const BEERS = new Set(['beer', 'cider', 'hard-seltzer']);

/** Keys and names the server is allowed to choose from. Only what can be poured right now. */
export function voiceMenu(menu: BarMenu) {
  const mixers = [...menu.mixers, ...menu.waters.filter((item) => item.item_key !== ICE)];
  return {
    pours: menu.pours.filter(inStock).map((item) => ({ k: item.item_key, n: item.name })),
    mixers: mixers.filter(inStock).map((item) => ({ k: item.item_key, n: item.name })),
    cocktails: menu.cocktails.filter((drink) => !drink.outOfStock).map((drink) => ({ k: drink.key, n: drink.name, spirit: drink.alcohol, mix: drink.mixer })),
  };
}

/** Words the speech recognizer should expect at this bar: it hears "Aperol spritz" instead of "a pearl spritz". */
export function voiceVocabulary(menu: BarMenu) {
  const names = [...menu.pours, ...menu.mixers, ...menu.waters].filter(inStock).map((item) => item.name);
  const drinks = menu.cocktails.filter((drink) => !drink.outOfStock).map((drink) => drink.name);
  return [...new Set([...drinks, ...names, 'G and T', 'on the rocks', 'no ice', 'double', 'neat'])].slice(0, 100);
}

/** A sample order from this menu, for the preview where there's no speech recognizer (Expo Go). */
export function sampleOrder(menu: BarMenu) {
  const pour = menu.pours.find((item) => inStock(item) && ['bourbon', 'vodka', 'gin', 'dark-rum'].includes(item.item_key)) ?? menu.pours.find(inStock);
  const mixer = menu.mixers.find((item) => inStock(item) && item.item_key === 'coke') ?? menu.mixers.find(inStock);
  if (pour && mixer) return `Can I please get a ${pour.name.toLowerCase()} and ${mixer.name.toLowerCase()}, make it strong`;
  const cocktail = menu.cocktails.find((drink) => !drink.outOfStock);
  return cocktail ? `Could I grab a ${cocktail.name.toLowerCase()} please` : 'Can I get a glass of water please';
}

/** Turns what was said into an order. Throws VoiceOrderError with a sentence fit to show. */
export async function readVoiceOrder(input: { eventId: string; transcript: string; alternatives?: string[]; menu: BarMenu; mode: VoiceMode; people?: string[] }): Promise<VoiceOrder> {
  const transcript = input.transcript.trim();
  if (!transcript) throw new VoiceOrderError('Didn’t catch that. Try again a little closer.');
  const catalogue = voiceMenu(input.menu);
  let parsed: Parsed | null = null;
  if (supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('voice-order', {
        body: { eventId: input.eventId, transcript, alternatives: input.alternatives ?? [], menu: catalogue, mode: input.mode, people: input.people ?? [] },
      });
      if (error) {
        const status = (error as { context?: { status?: number } }).context?.status;
        if (status === 402) throw new VoiceOrderError('Voice to drink is a drink2 Platinum feature.');
        if (status === 409) throw new VoiceOrderError('This event has finished.');
        if (status === 429) throw new VoiceOrderError('That’s a lot of voice orders today. Order from the menu instead.');
        if (status === 403) throw new VoiceOrderError('Join this event to order.');
      } else if ((data as { order?: Parsed })?.order) parsed = (data as { order: Parsed }).order;
    } catch (error) {
      if (error instanceof VoiceOrderError) throw error;
      // Network trouble or the model is down: read it on the phone instead.
    }
  }
  parsed ??= parseLocally([transcript, ...(input.alternatives ?? [])], input.menu, input.mode === 'bar' ? input.people ?? [] : []);
  // Whatever name came back is snapped to the person at the event it sounds like ("Jon" -> "John Smith").
  if (input.mode === 'bar' && parsed.forName) parsed = { ...parsed, forName: matchPerson(parsed.forName, input.people ?? []) ?? cap(parsed.forName.trim()) };
  if (input.mode !== 'bar') parsed = { ...parsed, forName: null };
  if (parsed.kind === 'none') throw new VoiceOrderError(parsed.reason ? `${parsed.reason}. Try again?` : 'Didn’t catch a drink. Try again?');
  const order = toOrder(parsed, input.menu, transcript);
  const count = askedFor(transcript);
  return count > 1 ? { ...order, notes: [order.notes, `Asked for ${count}`].filter(Boolean).join(', ') } : order;
}

const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };
/** "Two vodka sodas", "can I get three G&Ts": how many were asked for at the start of the order. */
function askedFor(transcript: string) {
  const match = /^(?:(?:can|could) (?:i|we) (?:get|have|grab) |(?:i|we)(?:ll| will) (?:have|get|take) |get (?:me|us) |grab (?:me|us) )?(two|three|four|five|six|[2-6])\b/.exec(normalize(transcript));
  return match ? COUNTS[match[1]] ?? 1 : 1;
}

function toOrder(parsed: Parsed, menu: BarMenu, transcript: string): VoiceOrder {
  const notes = parsed.notes?.trim() || null;
  if (parsed.kind === 'cocktail') {
    const drink = menu.cocktails.find((item) => item.key === parsed.cocktail);
    if (!drink) throw new VoiceOrderError('Didn’t catch a drink. Try again?');
    const strength: DrinkStrength = parsed.strength !== 'standard' ? parsed.strength : drink.strength;
    const order = { name: drink.name, alcohol: drink.alcohol, mixer: drink.mixer, mixer2: null, strength: drink.alcohol ? strength : 'none' as DrinkStrength };
    return {
      ...order, ice: parsed.ice ?? true, notes, forName: parsed.forName, cocktail: true,
      heard: parsed.heard || describe(order.name, strength, parsed.ice), tint: drink.tint,
      shape: /spritz|mojito|collins|highball|mule|dark/i.test(drink.name) ? 'highball' : /75|fizz|mimosa|bellini/i.test(drink.name) ? 'flute' : 'rocks',
      outOfStock: !isReorderable({ drink_name: order.name, alcohol: order.alcohol, mixer: order.mixer }, menu as never),
      confidence: parsed.confidence,
    };
  }
  const pour = menu.pours.find((item) => item.item_key === parsed.alcohol) ?? null;
  const shelf = [...menu.mixers, ...menu.waters];
  const mixers = parsed.mixers.map((key) => shelf.find((item) => item.item_key === key)).filter((item): item is BarItem => Boolean(item)).slice(0, 2);
  const served = pour && (WINE.has(pour.item_key) || BUBBLES.has(pour.item_key) || BEERS.has(pour.item_key)) && !mixers.length;
  const ice = served ? false : parsed.ice ?? true;
  const name = served ? pour!.name
    : pour && !mixers.length ? (ice ? `${pour.name}, on the rocks` : `${pour.name}, neat`)
      : nameBuiltDrink(pour?.name ?? null, mixers[0]?.name ?? null, mixers[0]?.item_key, mixers[1]?.name ?? null);
  const strength: DrinkStrength = pour ? (served ? 'standard' : parsed.strength) : 'none';
  const order = { name, alcohol: pour?.name ?? null, mixer: served ? null : mixers[0]?.name ?? null, mixer2: served ? null : mixers[1]?.name ?? null };
  return {
    ...order, strength, ice, notes, forName: parsed.forName,
    heard: parsed.heard || describe(name, strength, parsed.ice) || transcript,
    tint: tintFor(mixers[0]?.item_key && !pour ? mixers[0].item_key : pour?.item_key ?? mixers[0]?.item_key ?? 'bourbon'),
    shape: pour && BEERS.has(pour.item_key) ? 'beer' : pour && WINE.has(pour.item_key) ? 'wine' : pour && BUBBLES.has(pour.item_key) ? 'flute' : mixers.length ? 'highball' : 'rocks',
    outOfStock: !isReorderable({ drink_name: name, alcohol: order.alcohol, mixer: order.mixer, mixer_2: order.mixer2 }, menu as never),
    confidence: parsed.confidence,
  };
}

function describe(name: string, strength: DrinkStrength, ice: boolean | null) {
  return [name, strength === 'strong' ? 'strong' : strength === 'light' ? 'light' : null, ice === false && !/neat/i.test(name) ? 'no ice' : null].filter(Boolean).join(', ');
}

/** What goes on the ticket for the bar: the same serve spec the menu sends. */
export function voiceServe(order: VoiceOrder) {
  const ratio = order.alcohol && order.mixer ? (order.strength === 'strong' ? ratioForPercent(percentForStrength('strong')) : order.strength === 'light' ? '1:6' : '1:4') : order.alcohol ? '1:0' : '0:1';
  const glass = order.cocktail ? 'auto' as const : order.shape === 'wine' ? 'wine' as const : order.shape === 'highball' ? 'highball' as const : order.shape === 'rocks' ? 'rocks' as const : 'auto' as const;
  return { ice: order.ice ? 'regular' as const : 'none' as const, glass, ratio };
}

// ---------------------------------------------------------------------------------------------
// On-device fallback: phrase matching with brand and slang names, longest phrase first.
// ---------------------------------------------------------------------------------------------

export const POUR_WORDS: Record<string, string[]> = {
  bourbon: ['bourbon', 'jack daniels', 'jack daniel', 'jack', 'jd', 'jim beam', 'makers mark', 'wild turkey', 'woodford'],
  whiskey: ['whiskey', 'whisky', 'jameson', 'jamie', 'canadian club', 'fireball'],
  scotch: ['scotch', 'johnnie walker', 'johnny walker', 'glenfiddich', 'chivas'],
  vodka: ['vodka', 'smirnoff', 'absolut', 'grey goose', '42 below'],
  gin: ['gin', 'bombay', 'tanqueray', 'gordons', 'hendricks', 'beefeater'],
  'white-rum': ['white rum', 'bacardi'],
  'dark-rum': ['dark rum', 'coruba', 'mount gay', 'appleton', 'lambs'],
  'spiced-rum': ['spiced rum', 'captain morgan', 'captain', 'sailor jerry', 'kraken'],
  tequila: ['tequila', 'cuervo', 'patron'],
  brandy: ['brandy', 'cognac', 'hennessy', 'st remy'],
  aperol: ['aperol'], campari: ['campari'], 'irish-cream': ['irish cream', 'baileys'], 'coffee-liqueur': ['coffee liqueur', 'kahlua'],
  'triple-sec': ['triple sec', 'cointreau'], amaretto: ['amaretto', 'disaronno'], limoncello: ['limoncello'], 'peach-schnapps': ['peach schnapps', 'schnapps'],
  beer: ['beers', 'beer', 'pints', 'pint', 'lagers', 'lager', 'stubbie', 'stubby', 'cold one', 'brew', 'pilsner', 'ipa'], cider: ['cider'], 'hard-seltzer': ['seltzer', 'hard seltzer'],
  'red-wine': ['red wine', 'glass of red', 'a red', 'pinot noir', 'merlot', 'shiraz', 'cab sav'],
  'white-wine': ['white wine', 'glass of white', 'a white', 'sauvignon blanc', 'sauv', 'sav', 'chardonnay', 'chardy', 'pinot gris'],
  'rose-wine': ['rose', 'rosay'], prosecco: ['prosecco', 'bubbles', 'fizz', 'champers'], champagne: ['champagne'],
};
const RUMS = ['spiced-rum', 'dark-rum', 'white-rum'];
const WHISKIES = ['bourbon', 'whiskey', 'scotch'];
export const MIXER_WORDS: Record<string, string[]> = {
  'diet-coke': ['diet coke', 'coke zero', 'pepsi max', 'diet'], coke: ['coke', 'cola', 'coca cola', 'pepsi'],
  lemonade: ['lemonade', 'sprite', '7up', 'seven up'], 'lemon-lime-soda': ['lemon lime'], 'ginger-ale': ['ginger ale'], 'ginger-beer': ['ginger beer', 'ginger'],
  'soda-water': ['soda water', 'soda', 'club soda'], 'tonic-water': ['tonic water', 'tonic'], 'sparkling-water': ['sparkling water', 'fizzy water', 'sparkling'], 'still-water': ['still water', 'water'],
  'orange-juice': ['orange juice', 'oj', 'orange'], 'cranberry-juice': ['cranberry juice', 'cranberry', 'cran'], 'pineapple-juice': ['pineapple juice', 'pineapple'],
  'apple-juice': ['apple juice', 'apple'], 'grapefruit-juice': ['grapefruit juice'], 'tomato-juice': ['tomato juice'], 'red-bull': ['red bull', 'redbull'],
  'lime-cordial': ['lime cordial', 'lime'], 'iced-tea': ['iced tea', 'ice tea'],
};
const LLB = ['lemon lime and bitters', 'lemon lime bitters', 'lemon and lime and bitters', 'llb', 'l l b'];
/** Mixers close enough to pour instead when the bar is out of the one asked for. */
const MIXER_STANDINS: Record<string, string[]> = {
  'ginger-ale': ['ginger-beer'], 'ginger-beer': ['ginger-ale'], 'soda-water': ['sparkling-water'], 'sparkling-water': ['soda-water'],
  lemonade: ['lemon-lime-soda'], 'lemon-lime-soda': ['lemonade'],
};
const NAMES = new Map([...ALCOHOL_CATALOG, ...MIXER_CATALOG, ...WATER_CATALOG].map((entry) => [entry.key, entry.name]));
const ICE_OFF = /\b(no ice|without ice|hold the ice|skip the ice|minus the ice|leave out the ice|no ice please|neat|straight up)\b/;
const ICE_ON = /\b(on the rocks|with ice|over ice|extra ice|lots of ice|plenty of ice)\b/;
/** Garnishes are serving notes, never mixers: "with a lime wedge", "slice of lemon", "twist of orange". */
const GARNISH = [
  { pattern: /\b(?:with )?(?:a |an )?(wedge|slice|squeeze|twist) of (lime|lemon|orange)\b/g, note: (m: RegExpExecArray) => `${cap(m[1])} of ${m[2]}` },
  { pattern: /\b(?:with )?(?:a |an )?(lime|lemon|orange) (wedge|slice|twist|squeeze)s?\b/g, note: (m: RegExpExecArray) => `${cap(m[1])} ${m[2]}` },
  { pattern: /\bwith (?:a |some )?(lemon|lime)(?! (?:cordial|juice))\b/g, note: (m: RegExpExecArray) => `${cap(m[1])} wedge` },
];
const cap = (value: string) => value.replace(/^./, (c) => c.toUpperCase());

const NOT_NAMES = new Set(['me', 'us', 'him', 'her', 'them', 'the', 'a', 'an', 'my', 'your', 'this', 'that', 'here', 'there', 'now', 'later', 'tonight', 'later on', 'please', 'one', 'two', 'ice', 'it', 'road', 'later', 'now', 'everyone', 'everybody', 'all', 'table', 'round', 'bar', 'house', 'free', 'real', 'can', 'i', 'we', 'you', 'they', 'just', 'some', 'another']);

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/**
 * The person at the event a spoken name means: exact full or first name, then a first name that starts the
 * same, then the closest spelling (Jon/John, Kate/Cate, Sophie/Sofie). Null when nobody is close.
 */
export function matchPerson(spoken: string, people: string[]): string | null {
  const said = normalize(spoken);
  if (!said || NOT_NAMES.has(said)) return null;
  const pool = people.map((person) => ({ person, full: normalize(person), first: normalize(person).split(' ')[0] })).filter((entry) => entry.full);
  const exact = pool.find((entry) => entry.full === said) ?? pool.find((entry) => entry.first === said) ?? pool.find((entry) => entry.first === said.split(' ')[0]);
  if (exact) return exact.person;
  const prefix = pool.filter((entry) => said.length >= 3 && (entry.first.startsWith(said) || said.startsWith(entry.first)));
  if (prefix.length === 1) return prefix[0].person;
  let best: { person: string; score: number } | null = null;
  for (const entry of pool) {
    const score = Math.min(distance(said, entry.first), distance(said, entry.full));
    if (!best || score < best.score) best = { person: entry.person, score };
  }
  return best && best.score <= (said.length <= 4 ? 1 : 2) ? best.person : null;
}

/** "for Sam", "one for Sam", "Sam wants…", "Sam would like…", "get Sam a…", "Sam's having…" */
function nameIn(text: string, people: string[]): { name: string; spoken: string } | null {
  const patterns = [
    /\bfor ([a-z]+(?: [a-z]+)?)\b/, /\b([a-z]+) (?:wants|would like|would love|is having|will have|will take|needs|is after)\b/,
    /\b([a-z]+)s having\b/, /\b(?:get|grab|make|pour) ([a-z]+) (?:a|an|another|one|some)\b/,
  ];
  for (const pattern of patterns) {
    const found = pattern.exec(text)?.[1];
    if (!found) continue;
    // "for the road", "for me": the word straight after is not a name, so this phrase isn't one.
    const words = found.split(' ');
    if (NOT_NAMES.has(words[0])) continue;
    const named = NOT_NAMES.has(words[1] ?? '') ? [words[0]] : words;
    // Prefer a known person (two words, then one); otherwise the spoken first name.
    const both = matchPerson(named.join(' '), people);
    const known = both ?? matchPerson(named[0], people);
    if (known) return { name: known, spoken: both ? named.join(' ') : named[0] };
    const drinkWord = [...Object.values(POUR_WORDS), ...Object.values(MIXER_WORDS)].some((list) => list.includes(named[0]));
    if (!drinkWord && named[0].length > 1) return { name: cap(named[0]), spoken: named[0] };
  }
  return null;
}

const COCKTAIL_WORDS: Record<string, string[]> = { 'lemon-lime-bitters': LLB, 'gin-tonic': ['g and t', 'g n t', 'gnt', 'gin tonic', 'gin and tonic'], 'vodka-soda': ['vodka soda'], 'aperol-spritz': ['aperol spritz', 'spritz'], 'espresso-martini': ['espresso martini'] };

export const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Finds phrases in order of appearance, longest first, without one match reusing another's words. */
export function findPhrases(text: string, phrases: Array<{ key: string; phrase: string }>) {
  const taken: Array<[number, number]> = [];
  const found: Array<{ key: string; at: number; end: number }> = [];
  for (const { key, phrase } of [...phrases].sort((a, b) => b.phrase.length - a.phrase.length)) {
    // A trailing "s"/"es" still counts ("two vodka lemonades", "gin and tonics").
    const pattern = new RegExp(`(?:^| )${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?(?= |$)`, 'g');
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const start = match.index + (match[0].startsWith(' ') ? 1 : 0), end = match.index + match[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      taken.push([start, end]); found.push({ key, at: start, end });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

function parseLocally(lines: string[], menu: BarMenu, people: string[]): Parsed {
  const pours = new Map(menu.pours.filter(inStock).map((item) => [item.item_key, item]));
  const shelf = new Map([...menu.mixers, ...menu.waters].filter((item) => item.item_key !== ICE && inStock(item)).map((item) => [item.item_key, item]));
  const cocktails = menu.cocktails.filter((drink) => !drink.outOfStock);
  let missing: string | null = null;
  for (const line of lines) {
    let text = normalize(line);
    if (!text) continue;
    const strength = /\b(double|strong|stiff|heavy|big pour)\b/.test(text) ? 'strong' : /\b(light|weak|go easy|single|small one)\b/.test(text) ? 'light' : 'standard';
    const ice = ICE_OFF.test(text) ? false : ICE_ON.test(text) ? true : null;
    const notes: string[] = [];
    if (/\b(extra ice|lots of ice|plenty of ice)\b/.test(text)) notes.push('Extra ice');
    // Garnishes become notes and are taken out, so "lime wedge" never turns into lime cordial.
    for (const { pattern, note } of GARNISH) {
      text = text.replace(pattern, (...args) => { const match = args.slice(0, -2) as unknown as RegExpExecArray; notes.push(note(match)); return ' '; }).replace(/\s+/g, ' ').trim();
    }
    const person = people.length ? nameIn(text, people) : null;
    const forName = person?.name ?? null;
    // The name's words are not ingredients ("rum and coke for Jack" is not bourbon; "for Ginger" is not ginger beer).
    if (person) text = text.replace(new RegExp(`(?:^| )(?:for )?${person.spoken}(?= |$)`), ' ').replace(/\s+/g, ' ').trim();
    const base = { strength, ice, forName, notes: notes.length ? [...new Set(notes)].join(', ') : null, confidence: .62, heard: '', reason: null } as const;

    const cocktailPhrases = [
      ...cocktails.map((drink) => ({ key: drink.key, phrase: normalize(drink.name) })),
      ...Object.entries(COCKTAIL_WORDS).flatMap(([key, words]) => cocktails.some((drink) => drink.key === key) ? words.map((phrase) => ({ key, phrase })) : []),
    ];
    const cocktail = findPhrases(text, cocktailPhrases)[0];
    // Lemon, lime & bitters without bitters on the bar: lemonade and lime, bitters noted for the bartender.
    if (!cocktail && LLB.some((phrase) => new RegExp(`(?:^| )${phrase}(?: |$)`).test(text)) && shelf.has('lemonade') && shelf.has('lime-cordial')) {
      return { kind: 'built', cocktail: null, alcohol: null, mixers: ['lemonade', 'lime-cordial'], ...base, notes: [base.notes, 'Dash of bitters'].filter(Boolean).join(', ') };
    }

    // One pass over pours and mixers together, longest phrase first, so "ginger beer" is a mixer and
    // never the pour "beer", and "soda water" is never "water".
    const phrases = [
      ...Object.entries(POUR_WORDS).flatMap(([key, words]) => words.map((phrase) => ({ key: `pour:${key}`, phrase }))),
      // Plain "rum": whichever rum the bar has (the rum family stands in for itself below).
      { key: 'pour:spiced-rum', phrase: 'rum' },
      ...[...pours].map(([key, item]) => ({ key: `pour:${key}`, phrase: normalize(item.name) })),
      ...Object.entries(MIXER_WORDS).flatMap(([key, words]) => words.map((phrase) => ({ key: `mix:${key}`, phrase }))),
      ...[...shelf].map(([key, item]) => ({ key: `mix:${key}`, phrase: normalize(item.name) })),
    ];
    const hits = findPhrases(text, phrases);
    let pourKey: string | null = null;
    let lost: string | null = null;
    for (const hit of hits.filter((item) => item.key.startsWith('pour:'))) {
      const key = hit.key.slice(5);
      // A spirit the bar doesn't have can stand in for its nearest relative (rum for rum, whiskey for whiskey).
      const family = RUMS.includes(key) ? [key, ...RUMS] : WHISKIES.includes(key) ? [key, ...WHISKIES] : key === 'prosecco' ? ['prosecco', 'champagne'] : [key];
      pourKey = family.find((candidate) => pours.has(candidate)) ?? null;
      if (pourKey) break;
      lost ??= NAMES.get(key) ?? key;
    }
    if (!pourKey && /\brum\b/.test(text)) pourKey = RUMS.find((key) => pours.has(key)) ?? null;
    const mixerKeys: string[] = [];
    for (const hit of hits.filter((item) => item.key.startsWith('mix:'))) {
      const key = hit.key.slice(4);
      const poured = [key, ...(MIXER_STANDINS[key] ?? [])].find((candidate) => shelf.has(candidate));
      if (poured) { if (!mixerKeys.includes(poured)) mixerKeys.push(poured); }
      else lost ??= NAMES.get(key) ?? key;
    }
    // Something they asked for isn't behind the bar (and nothing close is): say so, never pour half an order.
    if (lost && !(cocktail && mixerKeys.length < 2)) { missing ??= lost; continue; }
    // A named cocktail wins, unless they asked for more mixers than it holds ("gin, tonic and soda").
    if (cocktail && mixerKeys.length < 2) return { kind: 'cocktail', cocktail: cocktail.key, alcohol: null, mixers: [], ...base };
    if (pourKey || mixerKeys.length) {
      const picked = mixerKeys.slice(0, 2);
      const match = cocktails.find((drink) => pourKey && picked.length === 1 && normalize(drink.name) === normalize(`${pours.get(pourKey)!.name} and ${shelf.get(picked[0])!.name}`));
      if (match) return { kind: 'cocktail', cocktail: match.key, alcohol: null, mixers: [], ...base };
      return { kind: 'built', cocktail: null, alcohol: pourKey, mixers: picked, ...base };
    }
  }
  return { kind: 'none', cocktail: null, alcohol: null, mixers: [], strength: 'standard', ice: null, forName: null, notes: null, confidence: 0, heard: '', reason: missing ? `No ${missing.toLowerCase()} behind the bar` : 'Didn’t catch a drink' };
}
