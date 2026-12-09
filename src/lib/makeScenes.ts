import type { Action, Beat, GlassState, Pour, Scene, Tool, ToolState } from '../components/make/contract';
import type { Cocktail, Ingredient } from './cocktails';
import { MY_BAR_ITEMS } from './myBar';

/**
 * The step reader for the guided "Let's make it" stage: turns a recipe's method into one animation Scene per step.
 * It reads each step clause by clause (chill, rim, muddle, pour, ice, shake, stir, strain, top, float, garnish...),
 * keeps track of what is in the serving glass, the tool (shaker, mixing glass, blender) and anything made on the side
 * (whipped cream, steamed milk, fresh juice), and turns the millilitres into fill levels. Each scene ends where the
 * next one starts, and the last one ends with the finished drink.
 */

const EMPTY_GLASS: GlassState = { fill: 0, ice: 0, rim: 0, garnish: 0, foam: 0, under: 0, over: 0, fizz: 0, frost: 0, muddled: 0, heat: 0 };
const EMPTY_TOOL: ToolState = { tool: null, fill: 0, ice: 0, muddled: 0, frost: 0 };

/** The finished drink: every feature on (the glass ignores features the drink doesn't have). */
export const doneState = (): GlassState => ({ fill: 1, ice: 1, rim: 1, garnish: 1, foam: 1, under: 1, over: 1, fizz: 1, frost: 1, muddled: 1, heat: 1 });

// ——— Recipe reading ———————————————————————————————————————————————————————————————————————————————————————————

const FIZZY = new Set(['soda-water', 'sparkling-water', 'tonic-water', 'ginger-beer', 'ginger-ale', 'coke', 'diet-coke', 'lemonade', 'lemon-lime-soda', 'champagne', 'prosecco', 'grapefruit-soda', 'beer', 'cider', 'red-bull', 'kombucha']);
const THICK = new Set(['cream', 'coconut-cream', 'condensed-milk', 'simple-syrup', 'honey', 'agave-syrup', 'maple-syrup', 'orgeat', 'grenadine', 'chocolate-sauce', 'caramel-syrup', 'vanilla-syrup', 'hazelnut-syrup', 'ice-cream', 'yoghurt', 'eggs', 'irish-cream', 'peanut-butter', 'hazelnut-spread', 'falernum', 'lime-cordial']);
const HOT_KEYS = new Set(['espresso', 'instant-coffee', 'black-tea', 'earl-grey', 'green-tea', 'jasmine-tea', 'peppermint-tea', 'chamomile-tea', 'rooibos', 'hibiscus-tea', 'chai', 'matcha', 'drinking-chocolate']);
const FLOATS = new Set(['dark-and-stormy', 'new-york-sour', 'black-velvet']);
/** Juice from a whole fruit, in ml, for "Juice 4 oranges". */
const YIELD: Record<string, number> = { orange: 80, lemon: 40, lime: 30, grapefruit: 120, apple: 70, pear: 70, pineapple: 300, carrot: 50, watermelon: 300, celery: 25, cucumber: 100, beetroot: 60, ginger: 5, kiwi: 30 };
/** Colours for things that aren't on the bar shelf. */
const FALLBACK: [RegExp, string][] = [
  [/espresso|coffee/, '#3B2416'], [/chocolate|cocoa/, '#4A2C1C'], [/tea\b/, '#A0602A'], [/egg/, '#F6F1DF'], [/cream/, '#FBF6EA'], [/milk/, '#F7F4EC'],
  [/lime/, '#D9E89A'], [/lemon/, '#F8EBA6'], [/orange/, '#F5A63A'], [/grapefruit/, '#F4A18C'], [/pineapple/, '#F2C64B'], [/cranberr|grenadine|pomegranate/, '#B81D34'],
  [/tomato|clamato|consomm|worcestershire|hot sauce|tabasco|valentina/, '#A8321E'], [/honey/, '#E5B14C'], [/maple|demerara|brown sugar|piloncillo/, '#B5722D'], [/syrup|sugar/, '#EFE2C4'],
  [/brine|olive/, '#D8D6B0'], [/vanilla|orange flower|rose water/, '#F2E9D4'], [/saline|salt|water/, '#DDEFF3'],
];

type Unit = { ml: number; dash: number };
type Item = {
  ing: Ingredient; key: string; name: string;
  /** 'liquid' pours by the ml; 'dash' in dashes or drops; 'solid' only counts in a blender or when juiced; 'ice'; 'garnish'. */
  kind: 'liquid' | 'dash' | 'solid' | 'ice' | 'garnish';
  ml: number; dash: number; solidMl: number; juiceMl: number;
  aliases: string[]; colour: string; fizzy: boolean; thick: boolean; hot: boolean; drops: boolean;
  poured: number;
};

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/([a-z])[-–—](?=[a-z])/gi, '$1 ').toLowerCase();
const NUM = '(?:^|[^a-z])(\\d+(?:[.,]\\d+)?(?:\\s*\\/\\s*\\d+)?|½|¼|¾|a|an|one|two|three|four|five|six)';
function num(s: string) {
  const t = s.trim();
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, '½': .5, '¼': .25, '¾': .75 };
  if (t in words) return words[t];
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const v = parseFloat(t.replace(',', '.'));
  return Number.isFinite(v) ? v : 1;
}
/** Volume of an amount string, in ml, or a count of dashes. */
function measure(amount: string): Unit & { found: boolean } {
  const a = plain(amount);
  const m = (re: RegExp) => a.match(new RegExp(NUM + '\\s*-?\\s*' + re.source));
  let x;
  if ((x = m(/ml\b/))) return { ml: num(x[1]), dash: 0, found: true };
  if ((x = m(/cl\b/))) return { ml: num(x[1]) * 10, dash: 0, found: true };
  if ((x = m(/oz\b/))) return { ml: num(x[1]) * 30, dash: 0, found: true };
  if ((x = m(/(?:l|litres?)\b/))) return { ml: num(x[1]) * 1000, dash: 0, found: true };
  if ((x = m(/pints?\b/))) return { ml: num(x[1]) * 568, dash: 0, found: true };
  if ((x = m(/(?:heaped )?(?:bar ?spoons?)\b/))) return { ml: num(x[1]) * 5, dash: 0, found: true };
  if ((x = m(/(?:heaped )?(?:tbsp|tablespoons?)\b/))) return { ml: num(x[1]) * 15, dash: 0, found: true };
  if ((x = m(/(?:heaped )?(?:tsp|teaspoons?)\b/))) return { ml: num(x[1]) * 5, dash: 0, found: true };
  if ((x = m(/cups?\b/))) return { ml: num(x[1]) * 200, dash: 0, found: true };
  if ((x = m(/(?:dash|dashes|drops?)\b/))) return { ml: 0, dash: num(x[1]), found: true };
  if ((x = m(/(?:egg )?whites?\b/))) return { ml: num(x[1]) * 30, dash: 0, found: true };
  if ((x = m(/whole eggs?\b/))) return { ml: num(x[1]) * 50, dash: 0, found: true };
  if ((x = a.match(new RegExp(NUM + '\\s*(?:very fresh |large |small |fresh )?(?:whole )?eggs?\\b')))) return { ml: num(x[1]) * 50, dash: 0, found: true };
  if (/splash/.test(a)) return { ml: 15, dash: 0, found: true };
  if (/^(to )?top|to fill/.test(a)) return { ml: 80, dash: 0, found: true };
  return { ml: 0, dash: 0, found: false };
}
function solidVolume(amount: string, key: string) {
  const a = plain(amount);
  const n = a.match(new RegExp('^' + NUM));
  const count = n ? num(n[1]) : 1;
  if (/\bg\b/.test(a) && n) return count * .8;
  if (/scoop/.test(a)) return count * 60;
  if (/leaves|leaf|sprig|pinch|grind|grating|bag|pod|clove|stick|cm\b|peel|strip|twist|wedge|wheel|slice|rim/.test(a)) return 0;
  if (/^(blended|plenty|crushed)$/.test(a)) return 0;
  return (YIELD[key] ? 90 : 60) * count;
}

const ADJECTIVES = new Set(['very', 'cold', 'chilled', 'hot', 'warm', 'fresh', 'freshly', 'squeezed', 'good', 'premium', 'homemade', 'home', 'made', 'brewed', 'quality', 'ideally', 'plain', 'strong', 'cooled', 'ice', 'iced', 'frozen', 'ripe', 'thick', 'thin', 'small', 'large', 'big', 'extra', 'room', 'temperature', 'just', 'boiled', 'filtered', 'bottled', 'well', 'shaken', 'unsweetened', 'sweetened', 'light', 'full', 'fat', 'whole', 'double', 'single', 'heavy', 'whipping', 'sweet', 'dry', 'simple', 'sugar', 'rich', 'salted', 'flavoured', 'plain']);
const STOP = /^(fresh(ly)?( squeezed)?|chilled|cold|very cold|ice cold|good|premium|homemade|quality|your|a|the|of|ideally|plain|cubed)\s+/;
function aliasesFor(ing: Ingredient) {
  const out = new Set<string>();
  const add = (s: string) => {
    let t = plain(s).replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim();
    while (STOP.test(t)) t = t.replace(STOP, '');
    t = t.replace(/,? ?(to garnish|to express|to flame|to grate|to dust|to squeeze|to top|to serve|for the rim|for shaking|for stirring).*$/, '').trim();
    if (!t) return;
    const words = t.split(' ');
    for (let i = 0; i < words.length; i++) out.add(words.slice(i).join(' '));
  };
  for (const key of [ing.key, ...(ing.alt ?? [])]) if (key) add(key.replace(/-/g, ' '));
  const parts = ing.name.replace(/\(([^)]*)\)/g, (_, inner) => /^(or|ideally) /.test(inner) ? ` / ${inner.replace(/^(or|ideally) /, '')}` : ' ').split(/\s*\/\s*|\s+or\s+|,\s*|\s+and\s+(?=\w+ (?:juice|syrup|liqueur))/);
  // "for the foam", "to top", "plus a sprig" say what it's for, not what it is.
  for (const part of parts) if (!/^\s*(for|to|on|in|as|optional|plus|about|ideally|if)\b/.test(plain(part))) add(part);
  // "Angostura" for Angostura bitters, "tonic" for tonic water.
  for (const alias of [...out]) {
    const words = alias.split(' ');
    if (words.length === 2 && /^(juice|syrup|water|solution|liqueur|soda|puree|nectar|cordial|sauce|bitters|schnapps|milk|cream|liquor|concentrate|shrub|brine)$/.test(words[1])) out.add(words[0]);
  }
  if (ing.key) out.delete('water');
  out.delete('juice');
  if (ing.key === 'eggs') { out.add('egg white'); out.add('egg'); out.add('the white'); out.add('aquafaba'); out.delete('white'); out.delete('eggs'); }
  if (ing.key === 'espresso') { out.add('coffee'); out.add('espresso'); }
  if (ing.key === 'soda-water' || ing.key === 'sparkling-water') out.add('soda');
  if (ing.key === 'champagne' || ing.key === 'prosecco') { out.add('champagne'); out.add('prosecco'); out.add('sparkling wine'); out.add('fizz'); }
  if (ing.key === 'beer') out.add('lager');
  for (const generic of ['of', 'or', 'a', 'the', 'and', 'ice', 'large', 'fresh', 'leaves', 'dry', 'sweet', 'white', 'dark', 'black', 'green', 'red', 'blanco', 'aged', 'light', 'golden', 'smoked', 'spiced', 'old', 'whole', 'ground', 'demerara', 'rich', 'just']) out.delete(generic);
  return [...out].filter((a) => a.length > 1 && !a.split(' ').every((word) => ADJECTIVES.has(word)));
}

function colourFor(ing: Ingredient) {
  const tint = ing.key ? MY_BAR_ITEMS.get(ing.key)?.tint : undefined;
  const name = plain(ing.name);
  // Juice is paler than the fruit it comes from.
  if (ing.key === 'lime' && /juice/.test(name)) return '#D9E89A';
  if (ing.key === 'lemon' && /juice/.test(name)) return '#F8EBA6';
  // Stout shares the beer shelf item, but pours black.
  if (/\b(stout|porter|guinness)\b/.test(name)) return '#2A1A12';
  if (tint) return tint;
  return FALLBACK.find(([re]) => re.test(name))?.[1] ?? '#E4EEF0';
}

function itemsFor(cocktail: Cocktail): Item[] {
  return cocktail.ingredients.map((ing) => {
    const name = plain(ing.name), amount = plain(ing.amount), key = ing.key ?? '';
    const unit = measure(ing.amount);
    // An egg counted rather than measured: a white is about 30 ml, a whole egg 50.
    if (key === 'eggs' && !unit.found) { unit.ml = num((amount.match(new RegExp(NUM)) ?? ['', '1'])[1]) * (/white/.test(name + amount) ? 30 : 50); unit.found = true; }
    const isIce = !ing.key && /^(crushed )?ice( cubes?)?$/.test(name);
    const garnishy = /to garnish|garnish|to express|to flame|to grate|to dust|for the rim|half the rim|for a half rim|rim\b/.test(name + ' ' + amount)
      || (!unit.found && /wheel|wedge|slice|sprig|peel|twist|strip|ribbon|stick|half wheel|cherry|olive|onion|coin|grating|to grate|to dust|pinch|grind|clove|pod|star anise|leaf\b/.test(amount + ' ' + name) && !/juice/.test(name));
    // Butter, sugar and powders measured by the spoon dissolve rather than pour ("Coca-Cola (cane sugar)" still pours).
    const head = name.replace(/\(.*?\)/g, ' ').split(',')[0];
    const powder = /\bbutter\b|\bsugar\b|\bsalt\b|powder|\bground\b|\bcocoa\b|\bflour\b|granules|\bspices?\b|\bdrinking chocolate|\bmatcha\b(?! (shot|tea))|\bcinnamon\b|\bnutmeg\b|\bpepper\b|cookie|biscuit|crumb|sprinkles|grated|chopped|flakes|crushed (?!ice)/.test(head) && !/syrup|sauce|water|liquid|solution|juice|milk|cream|soda|cola|tea\b/.test(head);
    const kind: Item['kind'] = isIce ? 'ice' : unit.dash ? 'dash' : unit.ml && !powder ? 'liquid' : garnishy ? 'garnish' : 'solid';
    const hot = /\bhot\b|boiling|just boiled|warm|steamed|brewed|freshly brewed/.test(name) || HOT_KEYS.has(key);
    return {
      ing, key, name, kind, ml: unit.ml, dash: unit.dash, poured: 0,
      solidMl: kind === 'solid' ? solidVolume(ing.amount, key) : 0,
      juiceMl: kind === 'solid' && YIELD[key] ? (num((amount.match(new RegExp('^' + NUM)) ?? ['', '1'])[1]) || 1) * YIELD[key] : 0,
      aliases: isIce ? [] : aliasesFor(ing), colour: colourFor(ing),
      fizzy: FIZZY.has(key) || /soda|sparkling|tonic|fizzy/.test(name),
      thick: (THICK.has(key) || /\b(syrup|cream|puree|honey|nectar|jam|marmalade|egg|condensed|sauce)\b/.test(name)) && !/\bmilk\b/.test(name.replace(/condensed milk/, 'condensed')),
      drops: /drop/.test(amount) || /saline/.test(name), hot,
    };
  });
}

/** What the finished drink has, read the same way the glass reads it, so the last scene can switch it all on. */
function featuresOf(cocktail: Cocktail) {
  const keys = new Set(cocktail.ingredients.flatMap((item) => item.key ? [item.key, ...(item.alt ?? [])] : []));
  const inGlass = cocktail.ingredients.find((item) => item.key === null && /^ice$/i.test(item.name) && !/^for (shaking|stirring)$/i.test(item.amount));
  const blended = !!inGlass && /blend/i.test(inGlass.amount);
  const hot = (cocktail.shape === 'mug' || cocktail.shape === 'cup') && !inGlass;
  const kind = cocktail.shape === 'mug' ? hot ? 'glassMug' : 'copper' : cocktail.shape;
  const look = cocktail.look ?? {};
  return {
    hot, blended,
    ice: !!inGlass && !blended && kind !== 'coupe' && !hot,
    foam: !!look.foam || !!look.whip || !!look.art || keys.has('eggs') || (keys.has('beer') && /highball|rocks|beer/.test(cocktail.shape)) || (keys.has('espresso') && kind === 'coupe') || (keys.has('cream') && kind === 'glassMug'),
    fizz: [...FIZZY].some((key) => keys.has(key)),
    under: !!look.sink || (keys.has('grenadine') && cocktail.method.some((step) => /grenadine/i.test(step) && !/shake|blend|stir/i.test(step))) || cocktail.key === 'white-russian',
    over: !!look.float || FLOATS.has(cocktail.key),
    rim: cocktail.ingredients.some((item) => item.key === null && /salt|sugar/i.test(item.name) && /rim/i.test(item.amount)) || /(salt|sugar) rim/i.test(cocktail.garnish ?? ''),
  };
}

// ——— Step reading ———————————————————————————————————————————————————————————————————————————————————————————

const TOOL_WORDS: [RegExp, Exclude<Tool, null>][] = [
  [/\bblender\b|\bblend(er)? jug\b/, 'blender'],
  [/\bmixing (glass|jug|tin)\b|\bstirring (glass|vessel)\b|\bbeaker\b|\b(small |large |big |glass |punch )?(jug|pitcher|carafe|(?<!small )bowl|jar)\b(?! of)/, 'mixingGlass'],
  [/\bshaker\b|\btins?\b|\bboston\b|\bcobbler\b/, 'shaker'],
];
const ASIDE_WORDS = /\b(sauce)?pan\b|\b(handled |metal |other |water |whisky |first |second )mugs?\b|\bone mug\b|\bsmall (bowl|cup|dish|saucer)\b|\bpot\b|\bkettle\b|\bmicrowave\b|\bsteam wand\b|\bfrother\b|\bmilk jug\b|\bcafetiere\b|\bfrench press\b|\bteapot\b|\bmoka\b|\bjuicer\b|\bsieve\b(?= set over)/;
const GLASS_WORDS = /\b(glass(es)?|highball|coupe|flute|mug|cup(?! of)|tumbler|rocks|collins|nick (&|and) nora|julep|copa|goblet|snifter|martini|hurricane|tiki|teacup|schooner|pint|tankard|tall one)\b/;
type Loc = 'glass' | 'tool' | 'aside';

/** Where a clause puts things: the vessel after "into/in/to/over/fill", or the first one it names. "Until the glass frosts" doesn't count. */
function locationOf(clause: string, toolKind: Tool, shotAside = false, asGlass: string[] = []): { loc: Loc; tool?: Exclude<Tool, null> } | null {
  let text = clause.replace(/\b(until|so (that )?|as|while|which|where|when|like|before|after|because|leaving|keeping|letting|without)\b[^,;:]*/g, '');
  const named: { at: number; loc: Loc; tool?: Exclude<Tool, null>; aimed: number }[] = [];
  // How surely a vessel is where things go: "into the tin" beats "over a small bowl"; "from the shaker" is the source.
  const aimedAt = (at: number) => {
    const m = text.slice(Math.max(0, at - 60), at).match(/\b(into|in|to|inside|fill|over|onto|on|from|above)\s+(?:(?:the|a|an|your|its|chilled|frozen|cold|warm|warmed|tall|small|large|big|fresh|clean|salted|rimmed|sugared|empty|serving|same|other|prepared|second|heatproof|glass|ice filled|iced|tin|base of the|bottom of the|bottom of a|base of a)\s+){0,4}$/);
    return !m ? 0 : m[1] === 'from' ? -1 : /^(over|onto|on|above)$/.test(m[1]) ? 1 : 2;
  };
  const blank = (at: number, length: number) => { text = text.slice(0, at) + ' '.repeat(length) + text.slice(at + length); };
  for (const [re, tool] of TOOL_WORDS) {
    for (const m of [...text.matchAll(new RegExp(re.source, 'g'))]) {
      const at = m.index ?? 0;
      // "a jar or tall glass": the glass.
      const orGlass = /^\s*(\(?or|\/)\s+(a |an |the |your )?(\w+ )?(glass|mug|cup|highball|tumbler|collins|tall one)\b/.test(text.slice(at + m[0].length)) && !/\bfirst\b/.test(text);
      if (asGlass.some((word) => m[0].includes(word))) named.push({ at, loc: 'glass', aimed: aimedAt(at) });
      else if (!orGlass) named.push({ at, loc: 'tool', tool, aimed: aimedAt(at) });
      // Blank it out so "mixing glass" isn't also read as the serving glass.
      blank(at, m[0].length);
    }
  }
  const shot = shotAside ? text.match(/\bshot glass(es)?\b/) : null;
  if (shot && shot.index !== undefined) {
    named.push({ at: shot.index, loc: 'aside', aimed: aimedAt(shot.index) });
    text = text.slice(0, shot.index) + ' '.repeat(shot[0].length) + text.slice(shot.index + shot[0].length);
  }
  // "1 cup of ice", "a heaped cup" are measures, not the mug.
  const g = text.replace(/\b(\d+|one|half a|a heaped|heaped|level)( heaped| level)? (cups?|mugs?)\b|\b(a|one) (cups?|mugs?) of\b|\bcupful\b/g, (m) => ' '.repeat(m.length)).match(GLASS_WORDS);
  if (g && g.index !== undefined && !/shot of $/.test(text.slice(0, g.index))) named.push({ at: g.index, loc: 'glass', aimed: aimedAt(g.index) });
  // "over the drink", "onto the surface": the serving glass, even without naming it.
  const d = text.match(/\b(over|onto|on|above|into|top of|across) (the )?(drink|surface|cocktail|coffee|foam|top|shake|smoothie|latte|chocolate|tea)\b/);
  if (d && d.index !== undefined) named.push({ at: d.index, loc: 'glass', aimed: 1 });
  const a = text.match(ASIDE_WORDS);
  // "a jar or tall glass": the glass.
  if (a && a.index !== undefined && !(g && /^\s*(\(?or|\/)/.test(text.slice(a.index + a[0].length)) && !/\bfirst\b/.test(text))) named.push({ at: a.index, loc: 'aside', aimed: aimedAt(a.index) });
  if (!named.length) return null;
  named.sort((x, y) => y.aimed - x.aimed || x.at - y.at);
  const best = named[0];
  return best.loc === 'tool' ? { loc: 'tool', tool: best.tool ?? toolKind ?? 'shaker' } : { loc: best.loc };
}

type Mention = { item: Item; at: number; ml?: number; dash?: number };
/** Ingredients a clause names, longest alias first, with any amount written just before each. */
function mentionsIn(text: string, items: Item[]): Mention[] {
  const spans: { item: Item; at: number; end: number; len: number }[] = [];
  const liquid = items.filter((item) => item.kind !== 'ice');
  for (const item of liquid) for (const alias of item.aliases) {
    // One-word aliases only count when no other ingredient shares them ("rum" with a white and a dark rum).
    if (!alias.includes(' ') && liquid.some((other) => other !== item && other.kind !== 'garnish' && other.aliases.includes(alias))) continue;
    // Plurals only for specific names ("limes"), not categories ("cold liqueurs layer more cleanly").
    const plural = /^(liqueur|juice|syrup|cream|water|milk|wine|beer|soda|bitters|spirit|rum|gin|whisky|whiskey|brandy|tea|coffee|cordial|sauce)$/.test(alias) ? '' : '(e?s)?';
    const re = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${plural}\\b`, 'g');
    let m;
    while ((m = re.exec(text))) spans.push({ item, at: m.index, end: m.index + m[0].length, len: alias.length });
  }
  spans.sort((a, b) => b.len - a.len || a.at - b.at);
  const taken: typeof spans = [];
  for (const span of spans) if (!taken.some((t) => span.at < t.end && t.at < span.end)) taken.push(span);
  taken.sort((a, b) => a.at - b.at);
  const out: Mention[] = [];
  for (const span of taken) {
    if (out.some((m) => m.item === span.item)) continue;
    const before = text.slice(Math.max(0, span.at - 48), span.at);
    const amount = before.match(new RegExp(NUM + '\\s*(ml|cl|oz|dash(?:es)?|drops?|bar ?spoons?|tsp|teaspoons?|tbsp|tablespoons?)\\b(?:\\s+of)?[^0-9]{0,30}$'));
    let ml: number | undefined, dash: number | undefined;
    const between = amount ? before.slice(before.lastIndexOf(amount[0]) + amount[0].length) : '';
    // "60 ml cold, strained orange juice" is one amount; "30 ml gin, 20 ml lime and the soda" is not.
    if (amount && !/\band\b/.test(between) && between.replace(/[,()]/g, ' ').split(/\s+/).filter(Boolean).every((word) => word === 'of' || ADJECTIVES.has(word) || /^(strained|cooled|brewed|squeezed|pressed|good|quality|best|your|the)$/.test(word))) {
      const unit = measure(amount[0]);
      if (unit.dash) dash = unit.dash; else ml = unit.ml;
    }
    out.push({ item: span.item, at: span.at, ml, dash });
  }
  // "Squeeze 10 ml of juice": an amount with no name, matched to the one unpoured ingredient of that size.
  const amounts = text.matchAll(new RegExp(NUM + '\\s*(ml|cl|oz)\\b', 'g'));
  for (const amount of amounts) {
    const end = (amount.index ?? 0) + amount[0].length;
    if (out.some((m) => m.at >= end && m.at - end < 40 && !/[,;]|\band\b/.test(text.slice(end, m.at)))) continue;
    const ml = measure(amount[0]).ml;
    let fits = items.filter((item) => item.kind === 'liquid' && Math.abs(item.ml - ml) < .01 && item.poured === 0 && !out.some((m) => m.item === item));
    // "25 ml of the juice": the word after the amount picks between ingredients of the same size.
    const word = text.slice(end).match(/^\s*(?:of\s+)?(?:the\s+|your\s+|fresh\s+|cold\s+)*([a-z]+)/)?.[1];
    if (word && word.length > 2) { const named = fits.filter((item) => item.name.includes(word)); if (named.length || /juice|syrup|water|milk|cream/.test(word)) fits = named; }
    if (fits.length === 1) out.push({ item: fits[0], at: end, ml });
  }
  out.sort((a, b) => a.at - b.at);
  return out;
}

const DURATION: Record<Action, number> = {
  idle: 800, chill: 1600, rim: 1800, ice: 1400, pour: 1800, dash: 1200, muddle: 2000, shake: 2600, dryShake: 2200, stir: 2600, strain: 2200,
  blend: 2600, top: 2000, float: 2200, layer: 2200, garnish: 1400, express: 1400, dust: 1300, flame: 1800, heat: 1800, swizzle: 2600, rinse: 2000, serve: 1200,
  cut: 2200, squeeze: 2000,
};
/** When a step does several things, the one the stage shows. */
const RANK: Action[] = ['flame', 'blend', 'shake', 'dryShake', 'strain', 'swizzle', 'muddle', 'layer', 'float', 'top', 'rinse', 'pour', 'rim', 'stir', 'dash', 'ice', 'express', 'dust', 'garnish', 'heat', 'chill', 'squeeze', 'cut', 'serve', 'idle'];

type Vessel = { ml: number; dash: number; items: Set<Item> };
type Sim = {
  glass: GlassState; tool: ToolState; glassV: Vessel; toolV: Vessel; aside: Mention[]; asideHot: boolean; asideFoam: boolean;
  ctx: Loc; ctxNamed: boolean; foamPending: boolean; toolKind: Tool; strained: boolean; lastToolStep: number;
};
/** A pour as read: its volume, the clause it was read in and where in it, and whether it comes out of the tool (the strain) or is a rinse. */
type RawPour = Omit<Pour, 'share' | 'squeeze'> & Unit & { clause: number; at: number; strain?: boolean; rinse?: boolean; squeezed?: boolean };
/** The glass and tool (with their volumes) at a moment in the step. */
type Snap = { glass: GlassState; tool: ToolState; glassV: Unit; toolV: Unit };
type RawBeat = { action: Action; into: 'glass' | 'tool'; pours: RawPour[]; from: Snap; to: Snap };
type Raw = { action: Action; into: 'glass' | 'tool'; glass: GlassState; tool: ToolState; glassV: Unit; toolV: Unit; pours: RawPour[]; extra: number; beats: RawBeat[] };

// ——— Beats: what a step does, in the order it says it ————————————————————————————————————————————————————————————————

/** Where in a clause each kind of action is said, so a clause's beats play in its own order. */
const ACT_AT: Partial<Record<Action, RegExp>> = {
  chill: /freez|fridge|chill|ice water|iced water/, rim: /(run|rub|wet|moisten|dip|roll)|rim/, ice: /(ice|cubes?|crushed)/,
  muddle: /muddl|press|bruise|crush|pound|mash|smash/, shake: /shak/, dryShake: /shak/, blend: /blend|blitz|pulse|whizz/,
  stir: /stir|churn|lift|whisk|mix|dissolve|back and forth|roll/, swizzle: /swizzl|twirl|spin|palms/,
  garnish: /garnish|perch|tuck|drop|plant|place|lay|set|rest|hang|clip|thread|spear|slide|pop|stick|add|serve with|finish|top|scatter|sprinkle|pile|crown|dollop|spoon|float/,
  express: /express|pinch|squeez|twist|spray|oils?/, dust: /grat|dust|sprinkle|shave|scatter|sift/,
  flame: /flam|ignit|alight|match|light|lighter|fire/, heat: /warm|heat|hot|boil|steam|simmer|brew|steep/,
  rinse: /rinse|coat|swirl|discard|tip (it |the |any )?(\w+ )?out|pour out|empty|dump/, cut: /cut|pare|peeler|peel|slice|shave|take/, squeeze: /squeez|juice/,
};
/** Actions said early in a clause by default (getting ready); everything else defaults to its end. */
const PREP = new Set<Action>(['chill', 'rim', 'heat', 'rinse', 'cut', 'ice', 'squeeze']);
/** Actions that work on what's already in the vessel: whatever the clause adds goes in first ("stir 60 ml rye with ice"). */
const PROCESS = new Set<Action>(['muddle', 'shake', 'dryShake', 'stir', 'blend', 'swizzle']);
const POURISH = new Set<Action>(['pour', 'top', 'dash', 'float', 'layer', 'strain']);
const actAt = (a: Action, clause: string) => {
  const m = ACT_AT[a] ? clause.search(ACT_AT[a]!) : -1;
  return m >= 0 ? m : PREP.has(a) ? 0 : clause.length;
};
const G_OWN: Partial<Record<Action, (keyof GlassState)[]>> = {
  chill: ['frost', 'ice'], rim: ['rim', 'frost'], muddle: ['muddled'], stir: ['frost'], swizzle: ['frost'], heat: ['heat'],
  garnish: ['garnish', 'foam'], express: ['garnish'], dust: ['garnish'], flame: ['garnish'], rinse: ['ice'],
  pour: ['fizz', 'heat', 'foam', 'over', 'under'], top: ['fizz', 'heat', 'foam', 'over', 'under'], dash: ['fizz', 'heat', 'foam', 'over', 'under'],
  float: ['fizz', 'heat', 'foam', 'over', 'under'], layer: ['fizz', 'heat', 'foam', 'over', 'under'], squeeze: ['fizz', 'heat', 'foam', 'over', 'under'],
  strain: ['fizz', 'heat', 'foam', 'over', 'under'],
};
const T_OWN: Partial<Record<Action, (keyof ToolState)[]>> = {
  shake: ['tool', 'ice', 'frost'], dryShake: ['tool', 'ice', 'frost'], blend: ['tool', 'ice', 'frost'], stir: ['tool', 'ice', 'frost'], muddle: ['tool', 'muddled'],
  pour: ['tool'], top: ['tool'], dash: ['tool'], layer: ['tool'], float: ['tool'], squeeze: ['tool'], strain: ['ice'],
};
const cloneSnap = (s: Snap): Snap => ({ glass: { ...s.glass }, tool: { ...s.tool }, glassV: { ...s.glassV }, toolV: { ...s.toolV } });

/** Splits a step into clauses, dropping advice that isn't an action ("Taste: ...", "next time"). */
function clausesOf(step: string) {
  // Everything from "Taste..." on is advice for next time, not something to animate.
  return plain(step).replace(/\(([^)]*)\)/g, (m, inner: string) => inner.length > 28 || /\?|^(no|or|if|using|for|optional|instead)\b/.test(inner) ? '' : m)
    .replace(/[^.!?]*\?\s*[^.!?]*[.!]?/g, '').replace(/(^|[.!?;:]\s+|\band\s+)(taste\b|tip:|note:)[^.!]*?(?=,? then |[.!]|$)[.!]?/g, '$1').split(/(?<=[.!?;])\s+|:\s+(?=[a-z])|,\s*(?:then|and then)\s+|\s+then\s+|,?\s+and\s+(?=(?:add|pour|top|(?:double |fine )?strain|stir|shake|fill|garnish|float|drop|serve|squeeze)\b)/)
    .map((c) => c.trim()).filter((c) => c && !/^(safety|practise|practice)\b|next time|^taste\b|^tip:|^if (it'?s|it is|you want|you prefer) (too|more|less)|^(it|this) should|^the (drink|result)/.test(c));
}

export function scenesFor(cocktail: Cocktail): Scene[] {
  const items = itemsFor(cocktail);
  const has = featuresOf(cocktail);
  const steps = cocktail.method.map(plain);
  // Which tool the recipe uses, and when it's poured out: until then, unnamed additions go into the tool.
  const allText = steps.join(' ').replace(/\bshake (\d+|a few|two|three|four|five|several)( \w+)? (dash|drop)|\bshake (the|a|your) (can|carton|bottle|tin of|jar of)/g, '');
  const toolKind: Tool = /\bblend/.test(allText) ? 'blender' : /\bshak(e|er|ing)\b|\btins?\b/.test(allText) ? 'shaker' : /mixing (glass|jug)|\bjug\b|\bpitcher\b|\bcarafe\b|\bpunch bowl\b|\bstir\b[^.]*\.[^.]*\bstrain/.test(allText) ? 'mixingGlass' : null;
  const transferAt = toolKind ? steps.findIndex((s) => /\bstrain(?! (out|off|the (tea|leaves|bag|pips|seeds|flowers|spices)))|pour (it |the (drink|mix|mixture|cocktail|smoothie|shake|contents)|everything|into)|\btip (it|everything|the)|\bdump\b/.test(s) && /\b(glass|glasses|mug|cup|coupe|flute|highball|tumbler|over|onto)\b/.test(s)) : -1;

  const asGlass = [...allText.matchAll(/\b(jar|jug|pitcher|bowl)\s+(\(?or|\/)\s+(a |an |the )?(\w+ )?(glass|mug|cup|highball|tumbler)\b(?! first)/g)].map((m) => m[1]);
  // Bombs: the shot glass is filled on the side and dropped in.
  const shotAside = /\b(drop|lower|sink|plunge)\b[^.]*\bshot\b|\bshot glass\b[^.]*\b(into|in) the (beer|stout|lager|ale|cider|energy|drink|glass)/.test(allText);
  const sim: Sim = {
    glass: { ...EMPTY_GLASS }, tool: { ...EMPTY_TOOL }, glassV: { ml: 0, dash: 0, items: new Set() }, toolV: { ml: 0, dash: 0, items: new Set() },
    aside: [], asideHot: false, asideFoam: false, ctx: 'glass', ctxNamed: false, foamPending: false, toolKind, strained: false, lastToolStep: -1,
  };
  const raws: Raw[] = [];
  // Where each ingredient's amount is written out, so a passing mention earlier doesn't pour it.
  const measuredAt = new Map<Item, number[]>();
  steps.forEach((step, at) => { for (const clause of clausesOf(step)) for (const m of mentionsIn(clause, items)) if (m.ml !== undefined || m.dash !== undefined) measuredAt.set(m.item, [...(measuredAt.get(m.item) ?? []), at]); });
  const toolItems = new Set<Item>();
  const bareAmount = new RegExp(NUM + '\\s*ml\\b(?!\\s+(of\\s+)?[a-z]*\\s*(' + items.flatMap((item) => item.aliases).map((a) => a.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + '))', 'g');
  const floats = steps.filter((s) => /back of (a|the|its) (bar ?|tea)?spoon|over (the back of )?(a|the|its) (bar ?|tea)?spoon|(raise|lift) the spoon|(in )?the same way/.test(s)).length;

  steps.forEach((step, index) => {
    // An empty tool leaves the stage once it's been poured out, or when the last step didn't touch it.
    if (sim.tool.tool && sim.toolV.ml + sim.toolV.dash === 0 && (sim.strained || sim.lastToolStep < index - 1)) sim.tool = { ...EMPTY_TOOL };
    const toolAtStart = JSON.stringify(sim.tool);
    const actSet = new Set<Action>();
    // Every action as it's read, with the clause it's in and where in that clause it's said.
    const events: { a: Action; clause: number; at: number; into?: 'glass' | 'tool' }[] = [];
    let clauseNo = -1, clauseText = '';
    const acts = {
      add(a: Action, into?: 'glass' | 'tool') { actSet.add(a); events.push({ a, clause: clauseNo, at: actAt(a, clauseText), into }); },
      has: (a: Action) => actSet.has(a),
    };
    // Where the pour being read is said in its clause, and whether it's squeezed straight from the fruit.
    let pourAt = 0, squeezing = false;
    const snap = (): Snap => ({ glass: { ...sim.glass }, tool: { ...sim.tool }, glassV: { ml: sim.glassV.ml, dash: sim.glassV.dash }, toolV: { ml: sim.toolV.ml, dash: sim.toolV.dash } });
    const beats: RawBeat[] = [];
    let before = snap();
    /** Turns the clause just read into beats, in the order it says them, each carrying its share of the clause's change. */
    const finishClause = () => {
      if (clauseNo < 0) return;
      const end = snap();
      const own = events.filter((e) => e.clause === clauseNo);
      const said = new Set(own.map((e) => e.a));
      const mine = pours.filter((p) => p.clause === clauseNo);
      const list: { a: Action; into: 'glass' | 'tool'; at: number; pours: RawPour[] }[] = [];
      const intoOf = (e: typeof own[number]): 'glass' | 'tool' => e.into ?? (e.a === 'shake' || e.a === 'dryShake' || e.a === 'blend' ? 'tool' : e.a === 'ice' ? placeOf.ice ?? 'glass' : e.a === 'muddle' ? placeOf.muddle ?? 'glass' : e.a === 'stir' ? placeOf.stir ?? 'glass' : 'glass');
      for (const e of own) {
        // Pours are beats of their own; a layer with nothing poured ("let the grenadine sink") is a settling beat.
        if ((POURISH.has(e.a) && !(e.a === 'layer' && !mine.length)) || e.a === 'idle' || e.a === 'serve') continue;
        if (list.some((x) => x.a === e.a && x.into === intoOf(e))) continue;
        list.push({ a: e.a, into: intoOf(e), at: e.at, pours: e.a === 'rinse' ? mine.filter((p) => p.rinse) : [] });
      }
      const plain = mine.filter((p) => !p.strain && !p.rinse);
      for (const p of mine) {
        if (p.rinse) continue;
        const a: Action = p.strain ? (p.style === 'spoon' ? 'float' : 'strain') : p.squeezed ? 'squeeze'
          : p.style === 'dash' || p.style === 'drops' ? 'dash' : p.style === 'spoon' ? (said.has('layer') ? 'layer' : 'float')
            : said.has('layer') && p.into === 'glass' ? 'layer'
              : said.has('top') && p.into === 'glass' && (p.style === 'fizz' || p === plain[plain.length - 1]) ? 'top' : 'pour';
        list.push({ a, into: p.into, at: p.at, pours: [p] });
      }
      if (!list.length) {
        // Nothing to show here: the change rides on the last beat so far, or on the next clause's beats.
        if (beats.length) { beats[beats.length - 1].to = end; before = end; }
        return;
      }
      // What a clause puts in goes in before it's muddled, shaken or stirred; the squeeze it pours comes with it.
      const lastIn = Math.max(-1, ...list.filter((x) => x.a === 'ice' || ((x.a === 'pour' || x.a === 'dash' || x.a === 'squeeze') && x.pours.length)).map((x) => x.at));
      for (const x of list) if (PROCESS.has(x.a)) x.at = Math.max(x.at, lastIn + .5);
      list.sort((x, y) => x.at - y.at);
      let cur = cloneSnap(before);
      const made: RawBeat[] = [];
      for (const x of list) {
        const from = cloneSnap(cur);
        for (const p of x.pours) {
          if (p.rinse) continue;
          if (p.strain) { cur.glassV.ml += p.ml; cur.glassV.dash += p.dash; cur.toolV = { ml: 0, dash: 0 }; }
          else if (p.into === 'glass') { cur.glassV.ml += p.ml; cur.glassV.dash += p.dash; }
          else { cur.toolV.ml += p.ml; cur.toolV.dash += p.dash; }
        }
        const gOwn = x.into === 'glass' || x.a === 'strain' || x.a === 'chill' || x.a === 'rim' ? G_OWN[x.a] ?? [] : [];
        const tOwn = x.into === 'tool' || x.a === 'strain' || x.a === 'shake' || x.a === 'dryShake' || x.a === 'blend' ? T_OWN[x.a] ?? [] : [];
        for (const k of gOwn) (cur.glass[k] as number) = end.glass[k];
        for (const k of tOwn) (cur.tool[k] as unknown) = end.tool[k];
        if (x.a === 'ice') { if (x.into === 'tool') { cur.tool.ice = end.tool.ice; cur.tool.tool = end.tool.tool; } else cur.glass.ice = end.glass.ice; }
        made.push({ action: x.a, into: x.into, pours: x.pours, from, to: cloneSnap(cur) });
      }
      // Anything else the clause changed lands with the beat it most belongs to: what's poured in the glass with the
      // last pour into it, the tool's with the last beat that used the tool, the rest with the clause's last beat.
      const settle = (pick: (b: RawBeat) => boolean, apply: (s: Snap) => void) => {
        let at = made.length - 1;
        for (let j = made.length - 1; j >= 0; j--) if (pick(made[j])) { at = j; break; }
        for (let j = at; j < made.length; j++) { apply(made[j].to); if (j > at) apply(made[j].from); }
      };
      const intoGlass = (b: RawBeat) => b.pours.some((p) => p.into === 'glass' && !p.rinse);
      for (const k of Object.keys(end.glass) as (keyof GlassState)[]) {
        if (made[made.length - 1].to.glass[k] === end.glass[k]) continue;
        settle((b) => k === 'fill' ? false : intoGlass(b), (s) => { s.glass[k] = end.glass[k]; });
      }
      for (const k of Object.keys(end.tool) as (keyof ToolState)[]) {
        if (made[made.length - 1].to.tool[k] === end.tool[k]) continue;
        settle((b) => b.into === 'tool' || b.action === 'strain', (s) => { (s.tool[k] as unknown) = end.tool[k]; });
      }
      // Volumes moved without a pour (a shake moving the side jug into the tin) settle on the clause's last beat.
      made[made.length - 1].to.glassV = { ...end.glassV }; made[made.length - 1].to.toolV = { ...end.toolV };
      beats.push(...made);
      before = end;
    };
    const pours: Raw['pours'] = [];
    const placeOf: Partial<Record<Action, 'glass' | 'tool'>> = {};
    const stepMentions: Item[] = [];
    // Where unnamed additions go: wherever the last step was working, else the tool until the drink is poured out of it.
    if (sim.strained && sim.toolV.ml + sim.toolV.dash === 0 && sim.ctx === 'tool') sim.ctx = 'glass';
    if (!sim.ctxNamed) sim.ctx = toolKind && transferAt >= 0 && index <= transferAt && !sim.strained ? 'tool' : 'glass';
    let ctx: Loc = sim.ctx;

    // Something shaken in a jar or blitzed after being squeezed: it goes into the tool for the stage.
    const moveAsideToTool = (kind?: Exclude<Tool, null>) => {
      if (sim.toolV.ml + sim.toolV.dash > 0 || !sim.aside.length) return;
      if (!sim.tool.tool || (kind && sim.tool.tool !== kind)) sim.tool = { ...EMPTY_TOOL, tool: kind ?? 'shaker' };
      for (const m of sim.aside) { sim.toolV.ml += m.ml ?? 0; sim.toolV.dash += m.dash ?? 0; sim.toolV.items.add(m.item); }
      sim.aside = []; sim.lastToolStep = index;
    };
    const useTool = (kind?: Exclude<Tool, null>) => {
      if (!sim.tool.tool) sim.tool = { ...EMPTY_TOOL, tool: kind ?? toolKind ?? 'shaker' };
      sim.lastToolStep = index;
    };
    const addTo = (where: Loc, item: Item, unit: Unit, style: Pour['style']) => {
      if (where === 'aside') { sim.aside.push({ item, at: 0, ml: unit.ml, dash: unit.dash }); return; }
      const v = where === 'glass' ? sim.glassV : sim.toolV;
      v.ml += unit.ml; v.dash += unit.dash; v.items.add(item);
      if (where === 'tool') { useTool(); toolItems.add(item); }
      pours.push({ colour: item.colour, into: where, style, label: item.ing.name, ...unit, clause: clauseNo, at: pourAt, ...(squeezing ? { squeezed: true } : {}) });
      if (where === 'glass') {
        if (item.fizzy) sim.glass.fizz = 1;
        if (has.hot && (item.hot || sim.asideHot)) sim.glass.heat = 1;
        if (item.key === 'beer' && has.foam) sim.glass.foam = 1;
      }
    };

    for (const clause of clausesOf(step)) {
      finishClause();
      clauseNo++; clauseText = clause; pourAt = Math.max(0, clause.search(/\b(add|pour|top|strain|squeeze|drop|float|layer|splash|dash|fill|spoon|tip|build)\b/));
      // Ingredients named after "because", "so the", "until" are reasons, not additions ("the soda adds water").
      const mentions = mentionsIn(clause.replace(/\b(because|so that|so the|so it|so they|as the|until|which|while the|unless|instead of|rather than|like a)\b[^,;:]*/g, (m) => ' '.repeat(m.length)), items);
      // "Stir the can of cream of coconut, then add 30 ml to the blender": a bare amount is what the step just named.
      for (const amount of clause.matchAll(bareAmount)) {
        const ml = measure(amount[0]).ml;
        const earlier = stepMentions.find((item) => Math.abs(item.ml - ml) < .01 && item.poured < item.ml && !mentions.some((m) => m.item === item));
        if (earlier) mentions.push({ item: earlier, at: amount.index ?? 0, ml });
      }
      // "Hull 5 strawberries and drop them into a blender": "them" is what the step just named.
      if (!mentions.length && /\b(drop|add|put|tip|pour) (them|it) (in|into)\b/.test(clause)) for (const item of stepMentions) if (item.poured === 0 && item.kind !== 'garnish') mentions.push({ item, at: 0 });
      let where = locationOf(clause, toolKind, shotAside, asGlass);
      // "Pour the juice over the Campari": into whatever is already in the glass.
      if (!where && mentions.some((m) => sim.glassV.items.has(m.item) && /\b(over|onto|into|on top of|on) the ([\w']+ )?$/.test(clause.slice(Math.max(0, m.at - 30), m.at)))) where = { loc: 'glass' };
      // Shaking or blending happens in the tool, whatever else the clause mentions.
      if (!where && /^(seal and |then |now )?(dry )?(shake|blend|blitz|pulse)\b(?! (\d+|a few|two|three|four|five|several)( \w+)? (dash|drop))(?! (the|a|your) (can|carton|bottle|tin of|jar of))/.test(clause)) where = { loc: 'tool' };
      // "Pour 45 ml Campari over the ice" goes where the ice is.
      if (!where && /\b(over|onto|on|into) (the )?(ice|cubes|crushed ice|big cube|large cube)\b/.test(clause) && sim.glass.ice > 0 && sim.tool.ice === 0) where = { loc: 'glass' };
      const named = () => {
        // Only clauses that put something somewhere move the working vessel ("put a coupe in the freezer" doesn't).
        if (!where) return;
        // Ice into the glass before a shaken drink doesn't make the glass where the next "Add 25 ml lime" goes.
        if (where.loc === 'glass' && toolKind && transferAt > index && !mentions.some((m) => m.item.kind === 'liquid' || m.item.kind === 'dash')) return;
        ctx = where.loc; sim.ctxNamed = true;
        if (where.loc === 'tool') sim.lastToolStep = index;
        if (where.loc === 'tool' && where.tool && !sim.tool.tool) sim.tool = { ...EMPTY_TOOL, tool: where.tool };
      };
      const target: Loc = where?.loc ?? ctx;
      const iceText = clause.replace(/\b(sugar|stock) cubes?\b|\bcube of sugar\b|\bice[- ]?cream\b|\biced (tea|coffee)\b|\bice cold\b|\bicing\b/g, '');
      // "Pour onto the ice" mentions ice without adding any.
      const addsIce = /\b(fill|refill|add|put|pack|pile|drop|top (it )?up|mound|heap|load|tip in|scoop|fresh|more|plenty|half fill|two thirds|three quarters)\b/.test(iceText);
      const iceWord = /\b(ice|cubes?|crushed)\b/.test(addsIce ? iceText : iceText.replace(/\b(over|onto|on|into|through|among|between|down|above|against) (the |a |its )?(crushed |cubed |big |large )?(ice|cubes?)\b/g, ''));
      const iceOver = /\bover (fresh |new |more |plenty of )?(crushed |cubed )?ice\b/.test(iceText);
      // Cutting a strip of peel (it's then expressed, flamed or used as the garnish).
      if (/\b(cut|pare|peel off|slice off|shave off|take|remove|use a (y |vegetable )?peeler to (cut|take|remove))\b[^.;]*\b(strip|swath|piece|twist|coin|disc|length|ribbon|peel|zest)\b|\b(y |vegetable )peeler\b|\bchannel knife\b/.test(clause) && /peel|zest|twist|strip|swath|coin|disc|ribbon/.test(clause)) acts.add('cut');

      // Salt or sugar rim.
      if (/\brim\b/.test(step) && /\b(salt|sugar|tajin|chilli|chili|cocoa|coconut|crumbs?|sprinkles)\b/.test(step) && /\brim\b|\b(salt|sugar|tajin|crumbs?|sprinkles|saucer|plate)\b/.test(clause) && /\b(run|rub|roll|dip|wet|moisten|press|coat|rim)\b/.test(clause) && !/\bpeel|zest|twist|rub (it|the peel)|perch|wedge on|on the rim\b|\bstrain|\bpour|\bfloat|\bgarnish/.test(clause)) {
        sim.glass.rim = 1; acts.add('rim');
        if (/\bfreezer|\bfridge/.test(clause)) sim.glass.frost = 1;
        continue;
      }
      // Chilling the glass: the freezer, the fridge, or ice water left to stand.
      if (/\bfreezer\b|\bfridge\b|\bchill (a|the|your|both|two|\d+) (\w+ )?(glass|glasses|coupe|flute|mug|cup|tumbler|highball|copa|julep|tin|shaker)\b/.test(clause) && !/\bstrain|\bpour\b|\badd\b|\bsqueeze|from the (freezer|fridge)|\bfill\b[^.]*\b(ice|cubes?)\b/.test(clause)) {
        // "Chill the prosecco and soda in the fridge" chills the bottles, not the glass.
        if (/\bglass|coupe|flute|mug|cup|tumbler|julep|copa/.test(clause) || (/chill (a|the) /.test(clause) && !mentions.some((m) => m.item.kind === 'liquid'))) { sim.glass.frost = 1; acts.add('chill'); } else acts.add('idle');
        // "Put a large ice cube in a rocks glass and chill it": the cube stays.
        if (iceWord && has.ice && /\b(put|place|drop|add)\b[^.]*\b(ice|cubes?)\b[^.]*\b(in|into)\b/.test(clause) && !/\band (one|a|the|1) (big |large )?(ice )?cube in the freezer|\bglass and (one|a|1)/.test(clause)) sim.glass.ice = 1;
        continue;
      }
      if (iceWord && /to chill|(so it|it|while it) chills|while you (mix|make|build|prepare|shake|stir)|ice water|iced water|to cool/.test(clause) && target === 'glass') {
        sim.glass.frost = 1; acts.add('chill');
        if (has.ice && !/discard|tip out|empty|dump/.test(clause)) sim.glass.ice = 1;
        continue;
      }
      if (/\b(discard|tip out|empty|dump|throw away)\b.*\b(ice|water)\b|\btip (the|any|its) (\w+ )?(water|ice)\b.*\bout\b|\b(ice|water)\b.*\b(discard|tip(ped)? out|empt(y|ied)|dump)/.test(clause) && target === 'glass' && sim.glassV.ml === 0) {
        if (/hot|warm|boil/.test(clause) || has.hot) { sim.glass.heat = Math.max(sim.glass.heat, .4); acts.add('heat'); }
        // The chilling ice tipped out: the glass is tipped and the cubes go.
        else if (sim.glass.ice > 0 && /\b(ice|cubes?)\b/.test(clause)) { sim.glass.frost = 1; sim.glass.ice = 0; acts.add('rinse'); }
        else { sim.glass.frost = 1; acts.add('chill'); }
        if (/\brefill|\bfresh (crushed |cubed )?(ice|cubes)|\bnew ice|\bmore ice/.test(clause) && has.ice) { sim.glass.ice = 1; acts.add('ice'); placeOf.ice = 'glass'; }
        named();
        if (!/\b(strain|pour|add|top with|float)\b/.test(clause)) continue;
      }
      // Warming the mug with hot water, or heating something on the side.
      if (/\b(warm|preheat|heat|rinse)\b.*\b(hot|boiling|just boiled) water\b|\b(hot|boiling) water\b.*\bto warm\b/.test(clause) && (target !== 'glass' || sim.glassV.ml === 0) && !/\b(pour|add|top) (in |with )?\d/.test(clause)) {
        if (target === 'glass' || /\bglass|mug|cup/.test(clause)) sim.glass.heat = Math.max(sim.glass.heat, .4);
        acts.add('heat'); if (target === 'glass') named();
        continue;
      }
      if (/\b(heat|warm|simmer|boil|steam|froth|bring|whip)\b/.test(clause) && (target === 'aside' || (!where && /^(steam|warm|heat|froth|simmer|boil|bring|whip)\b/.test(clause) && (mentions.length > 0 || /\d+\s*ml\b/.test(clause))) || /steam(ed)? (the )?milk|until (steaming|hot|simmering|warm)|to a (simmer|boil)/.test(clause)) && !/\bpour|\bpile|\bspoon|\btop\b/.test(clause)) {
        if (/\b(heat|warm|simmer|boil|steam|bring)\b/.test(clause)) sim.asideHot = true;
        for (const m of mentions) if (m.item.kind === 'liquid' || m.item.kind === 'dash') { if (!sim.aside.some((a) => a.item === m.item) && m.item.poured < m.item.ml) { sim.aside.push({ ...m, ml: m.ml ?? m.item.ml - m.item.poured }); m.item.poured += m.ml ?? m.item.ml; } }
        acts.add(/\b(heat|warm|simmer|boil|steam|bring)\b/.test(clause) ? 'heat' : 'idle'); sim.ctx = ctx = 'aside';
        if (/froth|foam|\bair\b|whip|peaks/.test(clause)) sim.asideFoam = true;
        continue;
      }
      // Brewing or infusing something to use later (tea, a syrup) happens on the side.
      // A shot pulled with nowhere named waits for its pour, unless nothing later pours it (then it's pulled straight into the cup).
      const pullLater = /^pull\b/.test(clause) && [step.slice(Math.max(0, step.indexOf(clause)) + clause.length), ...steps.slice(index + 1)].some((later) => /espresso|coffee|\bshot\b|\bpour (it|in)\b/.test(later));
      if (!where && (/^(brew|steep|infuse|make (the|a)|prepare (the|a))\b/.test(clause) || pullLater) && (sim.glassV.ml + sim.toolV.ml === 0 || pullLater)) {
        for (const m of mentions) if ((m.item.kind === 'liquid' || m.item.kind === 'dash') && m.item.poured < (m.item.ml || m.item.dash)) { sim.aside.push({ ...m, ml: m.item.ml, dash: m.item.dash }); m.item.poured = m.item.ml || m.item.dash; }
        acts.add(/brew|steep/.test(clause) ? 'heat' : 'idle'); continue;
      }
      // Rinse the glass with a spirit and discard it.
      if (/\brinse\b|\bcoat (the|its) (inside|glass|whole)|swirl.*\b(coat|round|around)\b|roll it so|tilt and (roll|turn)/.test(clause) && sim.glassV.ml === 0 && !/water/.test(clause)) {
        for (const m of mentions) if (m.item.kind !== 'garnish' && m.item.kind !== 'solid') { m.item.poured = m.item.ml + m.item.dash; pours.push({ colour: m.item.colour, into: 'glass', style: m.item.kind === 'dash' ? 'dash' : 'stream', label: m.item.ing.name, ml: 0, dash: 0, clause: clauseNo, at: m.at, rinse: true }); }
        acts.add('rinse'); continue;
      }
      if (/\b(discard|tip out|pour out|empty)\b/.test(clause) && /excess|the rest|any (extra|excess|liquid)|it out|them out/.test(clause) && sim.glassV.ml + sim.glassV.dash > 0 && sim.glassV.ml < 20) {
        sim.glassV.ml = 0; sim.glassV.dash = 0; acts.add('rinse');
        for (const p of pours) if (p.into === 'glass') { p.ml = 0; p.dash = 0; }
        continue;
      }

      // Garnish, express, dust, flame (checked before pours so "float a mint leaf" isn't a float).
      const flame = /\bflame|\bflambe|\bignite|\balight|\blit match|\blight (a|the) match|\blight (it|the (drink|rum|surface|top|spirit|sugar))|\blighter\b|set (it )?(on fire|alight)/.test(clause) && !/burns? off|never (flame|ignite)|without (the |a )?flam|near a flame|put out the flame|extinguish/.test(clause);
      const peel = /\bpeel|\bzest|\btwist\b|\bskin side/.test(clause) || (/\bpeel|\bzest|\btwist\b|\bdisc\b|\bcoin\b|\bskin side/.test(step) && /\b(it|the strip|the disc|the coin)\b/.test(clause));
      const express = peel && /express|pinch|squeeze|twist (it )?(hard|over)|spray|mist|oils?\b/.test(clause);
      const dust = /\b(grate|grated|dust|sprinkle|shave|scatter|sift)\b/.test(clause) && /nutmeg|cinnamon|cocoa|chocolate|coffee|pepper|matcha|icing sugar|sugar|spice|zest|sprinkles|powder|cardamom|almonds|coconut/.test(clause);
      const garnishWord = /\bgarnish|\bwheel|\bwedge|\bsprig|\bcherr(y|ies)|\bolives?\b|\bonions?\b|\bslices?\b|\b\w*berr(y|ies)\b|\bmarshmallows?\b|\bcandy\b|\bstraw\b|\bpick\b|\bumbrella|\bflower|\bribbon|\bcinnamon stick|\bcelery|\bcoffee beans|\bmint (leaf|leaves|bunch|tip)|\bleaf\b|\bbunch\b|\bstar anise|\bmarshmallows?\b|\bwhipped cream\b|\bpineapple (leaf|frond|wedge|chunk)|\bskewer|\b(fruit|lime|lemon|orange) (half|shell)\b|\bshell\b|\bpeel\b|\bflag\b|\bsprinkles\b/.test(clause);
      const placeWord = /\bgarnish(?!es)(?<!(for|to) (the |a )?garnish)|\bperch|\btuck|\bdrop (it|them|a|an|the|one|in)|\bdrop\b.*\b(in|into)\b|\bplant|\bfloat (a|one|an|the|it|three|two)\b(?! *\d)|\bplace|\blay\b|\bset (it|a|the)|\brest (it|a|the)|\bhang|\bclip|\bthread|\bspear|\bslide|\bpop (in|a|it)|\bstick (it|a|in)|\badd (a|an|the|one|two|three)\b.*\b(wheel|wedge|sprig|straw|cherr|olive|onion|slice|leaf|leaves|twist|peel|stick|berr|pick|bunch|anise)|\bserve with|\bon (the|a) (rim|pick|skewer)|\bon top\b|\bfinish with|\btop (it )?with|\bscatter|\bsprinkle|\bpile|\bcrown|\bpress (it|them) (into|in|on)|\bdollop|\bspoon .* (whipped|cream) on/.test(clause);
      const placed = /\b(perch|sit|hook|hang|drop|float|tuck|plant|lay|rest)\b[^.]*\b(it|them|on|in|into|over|across)\b|\bon the rim\b/.test(clause);
      const garnish = (garnishWord || (/\b(it|them)\b/.test(clause) && /\bwheel|\bwedge|\bsprig|\bslice|\bcherr|\bolive|\bpeel\b|\btwist\b|\bshell\b|\bleaf\b|berr(y|ies)\b|\bbeans?\b|\bhalf\b/.test(step))) && (placeWord || placed) && (placed || !/\b(cut|prepare|slice (a|the|thin)|peel off|pick \d+|halve)\b/.test(clause.slice(0, 12)));
      if (flame) { acts.add('flame'); if (peel) sim.glass.garnish = Math.max(sim.glass.garnish, /drop|perch|rim|garnish/.test(clause) ? 1 : 0); }
      if (express) { acts.add('express'); if (!/\bdiscard/.test(clause) || /\bperch|\bdrop (it|the peel|them)? ?in/.test(clause)) sim.glass.garnish = 1; }
      else if (peel && /drop (it|the peel)? ?in|perch|garnish|on the rim|rub .* rim/.test(clause) && sim.glassV.ml > 0) { acts.add('garnish'); sim.glass.garnish = 1; }
      if (dust && (sim.glassV.ml > 0 || target === 'glass')) { acts.add('dust'); if (sim.glassV.ml > 0) sim.glass.garnish = 1; }
      // Mint dropped in with the syrup is for muddling, not the garnish.
      const forMuddling = mentions.some((m) => m.item.kind === 'liquid' && m.item.poured === 0) || /\b(leaves|leaf)\b/.test(clause) && /\bmuddl|\bpress|\bbruise/.test(steps.slice(index, index + 2).join(' '));
      if (garnish && !forMuddling && where?.loc !== 'tool' && where?.loc !== 'aside' && (sim.glassV.ml > 0 || sim.toolV.ml > 0 || sim.glass.ice > 0 || where?.loc === 'glass' || index === steps.length - 1)) {
        acts.add('garnish'); sim.glass.garnish = 1;
        if (/whipped cream|cream on top|dollop/.test(clause) && has.foam) sim.glass.foam = 1;
      }
      const garnished = flame || express || acts.has('garnish') || acts.has('dust');
      const garnishOnly = garnished && !/\bmuddl/.test(clause) && !/\b(pour|add|strain|top|fill|shake|stir)\b/.test(clause.replace(/\b(add|top) (a|an|the|one|it|with a)\b.*\b(wheel|wedge|sprig|straw|cherr|olive|slice|leaf|twist|peel|pick|bunch)/, ''));
      if (garnishOnly && !/(drops?|dashes) of|\d+\s*(ml|drops?|dashes)/.test(clause)) continue;
      named();

      // Muddle.
      if (/\bmuddl|\bpress (the|it|them|gently|firmly|down|lightly|hard|\d)|\bbruise|\bcrush (the|it|them|\d)|\bpound|\bmash|\bsmash/.test(clause) && !/(don't|do not|no need to|never|without) (muddle|muddling|press|crush)|\bpress (it|them|the \w+( \w+)?) (into|onto|against|down into|in) the (ice|top|drink)|\bpress the (flesh|cut|wedge)|\bgarlic press|press(ing)? (the|any|all) (pulp|solids|fruit) (in|through|against) the (sieve|strainer)/.test(clause)) {
        const at: Loc = where?.loc ?? ctx;
        if (at === 'tool') { useTool(); sim.tool.muddled = 1; placeOf.muddle = 'tool'; } else if (at === 'glass') { sim.glass.muddled = 1; placeOf.muddle = 'glass'; }
        acts.add('muddle');
      }

      // Ice into the glass or the tool.
      if (iceWord && /\b(fill|add|adds|put|pack|pile|drop|top (it )?up|mound|heap|over|load|tip in|scoop|half fill|two thirds|three quarters|with|plenty|more|fresh|cubed ice|crushed ice|cube)\b/.test(clause) && !/\bice[- ]?cream\b|ice cold/.test(clause)
        // "Have a glass and a bag of crushed ice ready" gets things out; nothing goes in yet.
        && !(/\b(ready|to hand|on hand|standing by)\b/.test(clause) && !/\b(fill|add|put|pack|pile|drop|scoop|load|tip in)\b/.test(clause))) {
        const at: Loc = /\bshake\b.*\bwith\b.*\bice\b|\bshake\b.*\bice\b/.test(clause) && sim.toolV.ml > 0 ? 'tool' : target;
        if (at === 'tool') { useTool(); if (!/no ice|without ice/.test(clause)) { sim.tool.ice = 1; acts.add('ice'); placeOf.ice = 'tool'; } }
        else if (at === 'glass' && has.ice && !/no ice|without ice|not ice|no more ice/.test(clause)) { sim.glass.ice = 1; acts.add('ice'); placeOf.ice = 'glass'; }
        else if (at === 'glass' && !has.ice && sim.toolV.ml > 0 && !sim.strained && /\bshake|\bstir/.test(clause)) { useTool(); sim.tool.ice = 1; }
      }

      // Pours: every ingredient named here that hasn't gone in yet (or has an amount written again).
      const verb = !/\b(keep|set|save|reserve|leave)\b[^.,]*\baside\b|\bkeep back\b/.test(clause) && /\b(season|dot|dribble|whisk|whip|pile|blend|blitz|add|pour|pouring|shake|squeeze|squeezing|measure|top (up|with|it|the drink|the glass|off with)|topped|topping|^top|float|drizzle|splash|combine|put|drop|pull|brew|build|stir in|whisk in|^layer|and layer|spoon (in|over|on|onto|the|a|some|it|them|\d+)|tip in|crack|separate|follow with|finish with|dash|shake (\d|a few|two|three|four|five)|drip|lengthen|fill|return|slide|swirl in|charge|empty|juice|introduce|go(es)? in|in goes|then)\b/.test(clause) || /^\d/.test(clause);
      // "Squeeze 2 oranges and strain the juice to get 120 ml": the juice waits on the side until it's poured.
      const juiceVerb = /\bjuice (\d+|the|all|a|an|one|two|three|four|half)\b|\bjuicer\b|\bsqueeze (\d+|the|a|an|half|one|two|three|and strain \d+)\b/;
      const juicing = juiceVerb.test(clause) || (!where && juiceVerb.test(step) && !/\b(add|pour)\b/.test(clause));
      const toPour = mentions.filter((m) => {
        const item = m.item;
        if (item.kind === 'ice' || item.kind === 'garnish') return false;
        if (item.kind === 'solid') {
          if (juicing && item.juiceMl && item.poured === 0) return true;
          return (target === 'tool' && (sim.tool.tool ?? toolKind) === 'blender' && item.solidMl > 0 && item.poured === 0);
        }
        if (!verb) return false;
        if (sim.aside.some((a) => a.item === item)) return true;
        // "Help the beer pour cleanly" before "pour 330 ml lager": wait for the step that measures it.
        if (m.ml === undefined && m.dash === undefined && (measuredAt.get(item) ?? []).some((at) => at > index)) return false;
        // "Put 1 tea bag in the mug" is the bag, not the brewed tea.
        if (/^\s*(bags?|leaves|sachets?|pods?)\b/.test(clause.slice(m.at).replace(/^[a-z' ]*?\b(tea|coffee)\b/, ''))) return false;
        const total = item.kind === 'dash' ? item.dash : item.ml;
        // A second pour of something already in only counts when the recipe splits it ("30 ml, plus a splash to top").
        return item.poured < total - 1e-6 || ((m.ml !== undefined || m.dash !== undefined) && /plus|and more|extra/.test(plain(item.ing.amount)));
      });
      // "Then top with another 50 ml": the rest of a split pour.
      if (verb) for (const m of mentions) if (m.ml === undefined && m.item.kind === 'liquid' && /\bsplash|\ba little more|\bmore\b/.test(clause) && /plus|splash|to top/.test(plain(m.item.ing.amount)) && !toPour.includes(m)) toPour.push({ ...m, ml: 15 });
      if (verb) for (const m of mentions) if (m.ml !== undefined && /\b(another|more|the rest|remaining|second)\b/.test(clause) && !toPour.includes(m) && m.item.kind === 'liquid' && m.item.poured + m.ml <= m.item.ml * 1.5 + 1) toPour.push(m);
      // Strain or pour out of the tool (or out of the jug of whatever was made on the side).
      const pourOut = /\bstrain\b(?! (out|off|the (tea|leaves|bag|pips|seeds|flowers|spices)))|\bpour (in |out )?(it|them|the ([\w ]{0,20} )?(drink|mix|mixture|cocktail|smoothie|shake|contents|lot|whole|punch|batch|liquid|coffee|tea|milk|cream|chocolate|juice|cider|wine|base|foam)|everything|into|over|straight|out|evenly|slowly into|carefully into|back)|\btip (it|everything|the|into)|\bdump|\btransfer|\bdecant|\b(drop|lower|sink|plunge) (it|the shot)\b|\bladle\b|\bdivide\b|\bthen pour\b|\bpour\.?$|\bpour and serve|\bspoon (it |the \w+ )?into\b|\bserve (it )?(into|in)\b/.test(clause);
      const fromTool = sim.toolV.ml + sim.toolV.dash > 0;
      // "Pour into the coupe" pours the tool out; "pour 30 ml soda into the highball first" doesn't.
      const pourInto = /\bpour\b.*\b(glass|glasses|mug|cup|coupe|flute|highball|tumbler)\b(?<!(mixing|stirring|shot) glass)/.test(clause) && toPour.every((m) => sim.toolV.items.has(m.item));
      // "Pour 75 ml stout over the spoon" when the stout is waiting in the jug.
      const spoonOver = /back of (a|the|its|your) (bar ?|tea)?spoon|over (the back of )?(a|the|its) (bar ?|tea)?spoon|over its back|\bfloat/.test(clause);
      const pourTool = pourOut || pourInto || (verb && !mentions.length && fromTool && where?.loc !== 'tool' && /\b(add|pour|measure|spoon)\b[^,]*\b(\d+ ml|some|a little|a splash|a dash|half) of the\b|\b(add|pour) (in )?the (mix|batch|base|shrub|syrup|brew|infusion|cordial|batter|punch|sangria|tea|coffee)\b/.test(clause)) || (/\b(pour|float|layer|tip)\b/.test(clause) && (where?.loc === 'glass' || spoonOver) && fromTool && mentions.some((m) => sim.toolV.items.has(m.item)) && toPour.every((m) => sim.toolV.items.has(m.item)));
      // Rolling a drink between two tins mixes it; it stays in the tool.
      if (/back and forth|between (two|the) tins|\broll the drink/.test(clause) && fromTool) { acts.add('stir'); placeOf.stir = 'tool'; continue; }
      // Anything named here that isn't in the tool is poured after the strain ("pour into the glass and splash 30 ml soda over").
      let rest = toPour;
      let pouredOut = false;
      // "Tip the egg white into the tin" adds to the tool; it doesn't pour the tool out.
      if (pourTool && fromTool && !(where?.loc === 'tool' && toPour.some((m) => !sim.toolV.items.has(m.item)))) {
        rest = toPour.filter((m) => !sim.toolV.items.has(m.item));
        const intoTool = where?.loc === 'tool' && /\b(into|in) (the |a |your )?(small |large |big |other |second |clean |empty )?(tin|shaker|mixing glass|jug|blender)\b/.test(clause) && !/\b(glass|coupe|flute|mug|cup|highball)\b/.test(clause.replace(/\b(mixing|stirring) glass\b/g, ''));
        if (intoTool) { sim.tool.ice = 0; acts.add('strain'); placeOf.strain = 'tool'; }
        else if (where?.loc === 'aside') {
          for (const item of sim.toolV.items) sim.aside.push({ item, at: 0, ml: sim.toolV.ml / sim.toolV.items.size, dash: 0 });
          sim.toolV = { ml: 0, dash: 0, items: new Set() }; sim.strained = true; acts.add('strain'); placeOf.strain = 'tool';
        }
        else {
          const unit = { ml: sim.toolV.ml, dash: sim.toolV.dash };
          const inTool = [...sim.toolV.items];
          const float = spoonOver && sim.glassV.ml > 0;
          sim.glassV.ml += unit.ml; sim.glassV.dash += unit.dash; inTool.forEach((item) => sim.glassV.items.add(item));
          if (inTool.some((item) => item.fizzy)) sim.glass.fizz = 1;
          if (has.hot && (inTool.some((item) => item.hot) || sim.glass.heat > 0)) sim.glass.heat = 1;
          // One thing shaken on its own (cream, juice) pours in its own colour; a mix pours as the drink.
          const colour = inTool.length === 1 ? inTool[0].colour : cocktail.liquid;
          pours.push({ colour, into: 'glass', style: float ? 'spoon' : sim.tool.tool === 'blender' ? 'thick' : 'stream', label: inTool.length === 1 ? inTool[0].ing.name : cocktail.name, ...unit, clause: clauseNo, at: Math.max(0, clause.search(/\b(strain|pour|tip|dump|transfer|decant|ladle|divide|spoon|serve|drop|lower|sink|plunge|float|layer)\b/)), strain: true });
          sim.toolV = { ml: 0, dash: 0, items: new Set() }; sim.tool.fill = 0; sim.strained = true; ctx = 'glass';
          if (sim.foamPending || (has.foam && sim.tool.tool === 'blender') || (has.foam && /foam|froth/.test(clause))) sim.glass.foam = 1;
          sim.foamPending = false;
          if (float) { sim.glass.over = 1; if (has.foam && inTool.some((item) => /cream/.test(item.name))) sim.glass.foam = 1; }
          if (/ice and all|with the ice|everything|unstrained|dirty dump|without straining/.test(clause) && has.ice) sim.glass.ice = 1;
          if (/\bover\b.*\b(ice|cubes?)\b|\bfresh ice|\bice filled|\bfilled with ice|\bon the rocks/.test(clause) && has.ice) sim.glass.ice = 1;
          acts.add(float ? 'float' : 'strain');
          pouredOut = true;
        }
        if (!rest.length) continue;
      }
      const drop = /\b(drop|lower|sink|plunge) (it|the shot)/.test(clause);
      const pronoun = verb && !mentions.length && /\b(it|them|\d+ ml)\b/.test(clause) && where && where.loc !== 'aside';
      if (sim.aside.length && where?.loc !== 'aside' && (drop || pronoun || (pourOut && where) || (pourOut && /\b(pour|ladle|divide)\b/.test(clause))) && toPour.every((m) => sim.aside.some((a) => a.item === m.item))) {
        const dest: Loc = !drop && target === 'tool' ? 'tool' : 'glass';
        const float = spoonOver && sim.glassV.ml > 0 && dest === 'glass';
        for (const m of sim.aside) addTo(dest, m.item, { ml: m.ml ?? 0, dash: m.dash ?? 0 }, float ? 'spoon' : m.item.fizzy ? 'fizz' : m.item.thick ? 'thick' : 'stream');
        if (sim.asideHot && dest === 'glass' && has.hot) sim.glass.heat = 1;
        if (has.over && dest === 'glass' && sim.glassV.ml > 0 && /\bslowly|\bover the (milk|ice|drink|top)|\bon top|\bcascade|\bfloat|\blayer/.test(clause)) sim.glass.over = 1;
        if (has.foam && (sim.asideFoam || /foam|froth|cream|whip/.test(clause + sim.aside.map((m) => m.item.name).join(' ')) || (sim.asideHot && sim.aside.some((m) => /milk/.test(m.item.name))))) sim.glass.foam = 1;
        acts.add(float ? 'float' : 'pour'); if (float) sim.glass.over = 1;
        sim.aside = []; sim.asideHot = false; sim.asideFoam = false;
        if (iceWord && dest === 'glass' && has.ice) sim.glass.ice = 1;
        rest = [];
      }

      if (rest.length) {
        const dest: Loc = pouredOut ? 'glass' : target;
        // The blender's purée poured by name ("pour 50 ml peach purée into the flute") when nothing later pours the tool out.
        if (dest === 'glass' && !pouredOut && sim.toolV.ml > 0 && ![step.slice(Math.max(0, step.indexOf(clause)) + clause.length), ...steps.slice(index + 1)].some((later) => /\bstrain\b|\bpour (in |out )?(it|the|everything|into)\b|\btip\b|\bdump\b|\bspoon (it )?into\b/.test(later))) {
          const inTool = [...sim.toolV.items];
          pours.push({ colour: inTool.length === 1 ? inTool[0].colour : cocktail.liquid, into: 'glass', style: sim.tool.tool === 'blender' ? 'thick' : 'stream', label: cocktail.name, ml: sim.toolV.ml, dash: sim.toolV.dash, clause: clauseNo, at: pourAt, strain: true });
          sim.glassV.ml += sim.toolV.ml; sim.glassV.dash += sim.toolV.dash; inTool.forEach((item) => sim.glassV.items.add(item));
          sim.toolV = { ml: 0, dash: 0, items: new Set() }; sim.strained = true;
        }
        const creamy = rest.some((m) => /cream|whip/.test(m.item.name)) && /\bpile|\bdollop|\bspoon (it |the \w+ |\d+ ml \w+ )?(on|over)|\btop (it )?with|\bfinish with|\bon top/.test(clause);
        const spoon = creamy || /\b(bar ?|tea)?spoon\b[^.]*\bover it\b|back of (a|the|its|your) (bar ?|tea)?spoon|over (the back of )?(a|the|its) (bar ?|tea)?spoon|over its back|over (it|the spoon) (in the same way|just as slowly)|\bfloat|\bon top\b|so it (floats|sits|settles) (on top|over)|\blayer/.test(clause);
        const sink = /\bsink|\bsettle (to|at|on) the bottom|to the bottom|bleed|drift(s)? down|down (the side|through|the inside|it\b|the spoon|the back)|\bdrizzle\b[^.]*\b(down|inside|bleeds?|sinks?)\b/.test(clause);
        const topUp = /\btop(ped|ping)? (up|it|with|off|the drink|the glass)\b|^(slowly |gently )?top\b|\blengthen|\bfinish with|\bcharge/.test(clause);
        for (const m of rest) {
          const item = m.item;
          pourAt = m.at;
          let unit: Unit;
          const kept = sim.aside.findIndex((a) => a.item === item);
          if (kept >= 0 && target !== 'aside') {
            // Made on the side earlier (squeezed, whipped, heated): it goes in now.
            const [a] = sim.aside.splice(kept, 1);
            addTo(target, item, { ml: a.ml ?? 0, dash: a.dash ?? 0 }, spoon && sim.glassV.ml > 0 ? 'spoon' : item.fizzy ? 'fizz' : item.thick ? 'thick' : 'stream');
            if (target === 'glass' && spoon && sim.glassV.ml > (a.ml ?? 0)) { sim.glass.over = 1; if (/cream|whip/.test(item.name) && has.foam) sim.glass.foam = 1; }
            if (target === 'glass' && has.hot && sim.asideHot) sim.glass.heat = 1;
            if (target === 'glass' && has.foam && (sim.asideFoam || (sim.asideHot && /milk/.test(item.name)))) sim.glass.foam = 1;
            if (!sim.aside.length) { sim.asideHot = false; sim.asideFoam = false; }
            continue;
          }
          if (item.kind === 'solid') unit = { ml: juicing ? item.juiceMl : item.solidMl, dash: 0 };
          else if (item.kind === 'dash') unit = { ml: 0, dash: m.dash ?? (m.ml !== undefined ? 0 : Math.max(0, item.dash - item.poured)) };
          else unit = { ml: m.ml ?? Math.max(0, item.ml - item.poured), dash: m.dash ?? 0 };
          if (item.kind === 'liquid' && unit.ml === 0 && m.ml === undefined) continue;
          item.poured += item.kind === 'dash' ? unit.dash : unit.ml;
          const style: Pour['style'] = item.kind === 'dash' || unit.dash ? (item.drops || /drops?/.test(clause) ? 'drops' : 'dash')
            : spoon && !sink && sim.glassV.ml > 0 && dest === 'glass' && (!item.fizzy || /back of|over (the|a|its) (bar ?)?spoon/.test(clause)) ? 'spoon' : item.fizzy ? 'fizz' : item.thick ? 'thick' : 'stream';
          if (juicing && (!where || dest === 'aside')) { addTo('aside', item, unit, style); acts.add('squeeze', 'tool'); continue; }
          squeezing = juicing && item.kind === 'solid';
          if (dest === 'aside' && !juicing) {
            // Whipping cream or making a mix on the side: keep it there until it's poured.
            addTo('aside', item, unit, style); continue;
          }
          addTo(dest, item, unit, style);
          squeezing = false;
          if (dest === 'tool' && (item.key === 'eggs' || /aquafaba|egg/.test(item.name))) sim.foamPending = true;
          if (dest === 'tool' && item.key === 'espresso' && has.foam) sim.foamPending = true;
          if (dest === 'glass' && has.over && sim.glassV.ml > unit.ml && /\bslowly|\bover the (milk|ice|drink|top)|\bon top|\bcascade|\bfloat|\blayer/.test(clause)) sim.glass.over = 1;
          if (dest === 'glass' && style === 'spoon') { sim.glass.over = 1; if (/cream|whip/.test(item.name) && has.foam) sim.glass.foam = 1; }
          if (dest === 'glass' && floats >= 1 && sim.glassV.ml === unit.ml && /grenadine|cassis|syrup|liqueur|creme|kahlua|cordial/.test(item.name)) sim.glass.under = 1;
          if (dest === 'glass' && sink && sim.glassV.ml > unit.ml && (item.thick || /grenadine|cassis|mure|liqueur|syrup|chambord|cordial|condensed|sauce/.test(item.name))) sim.glass.under = 1;
          if (dest === 'glass' && has.foam && /\bfoam|froth|\bhead\b|whipped|whip|crema/.test(clause)) sim.glass.foam = 1;
          if (dest === 'glass' && has.foam && /milk|cream/.test(item.name) && /steamed|frothed|foamed|whipped|whip/.test(clause + ' ' + item.name)) sim.glass.foam = 1;
        }
        const glassPours = pours.filter((p) => p.into === 'glass');
                if (dest === 'aside') acts.add('idle');
        else if (glassPours.some((p) => p.style === 'spoon')) acts.add(floats >= 2 ? 'layer' : 'float');
        else if (dest === 'glass' && sim.glass.under === 1 && (sink || (floats >= 1 && glassPours.length === 1 && sim.glassV.ml === glassPours[0].ml))) acts.add('layer');
        else if (pours.length && pours.every((p) => p.style === 'dash' || p.style === 'drops')) acts.add('dash');
        else if (dest === 'glass' && (topUp || glassPours.some((p) => p.style === 'fizz')) && sim.glassV.ml - glassPours.reduce((s, p) => s + p.ml, 0) > 0) acts.add('top');
        else if (pours.length) acts.add('pour');
      }

      // Citrus squeezed for later ("Squeeze 2 limes for 30 ml juice"): squeezed into a jigger on the side.
      if (juiceVerb.test(clause) && /\b(limes?|lemons?|oranges?|grapefruits?)\b/.test(clause) && !pours.some((p) => p.clause === clauseNo) && !acts.has('express')) acts.add('squeeze', 'tool');
      // Shake, dry shake, blend, stir, swizzle.
      const container = /\b(shake|stir) (the|a|your) (can|tin|carton|bottle|jar) of\b|\b(shake|stir) (the|a) (can|carton|bottle)\b/.test(clause);
      if (container) acts.add('idle');
      else if (/\bshak(e|ing)\b/.test(clause) && !/(don'?t|do not|never|no need to) (stir or )?shake|\b(the|a|your|this|that|long|good|hard|whip|after|while|when|before) shak(e|ing)\b(?! (hard|it|for|again|well|with|without|everything))|shak(e|ing) (does|will|adds|gives|helps|makes|dilutes)|(while|as|when|before) you shake|shake (\d+|a few|two|three|four|five|several)( \w+)? (dash|drop)|shake (the|a) (carton|bottle|can)|shake (off|out)|shake (in|over|on)\b|shake .* (dashes|drops) of/.test(clause)) {
        useTool(sim.tool.tool === 'blender' ? 'blender' : 'shaker');
        if (sim.tool.tool !== 'shaker' && sim.tool.tool !== 'blender' && sim.toolV.ml + sim.toolV.dash === 0) sim.tool.tool = 'shaker';
        if (sim.tool.tool === 'mixingGlass') sim.tool.tool = 'shaker';
        const whipping = sim.toolV.items.size > 0 && [...sim.toolV.items].every((item) => /cream|egg|aquafaba/.test(item.name));
        const dry = /dry shake|without ice|no ice|with no ice|before adding ice|without any ice/.test(clause) || (sim.tool.ice === 0 && (whipping || /\bwhip|\bemulsif|\bfroth/.test(clause)) && !iceWord);
        if (dry) { acts.add('dryShake'); sim.tool.ice = sim.tool.ice && !/without ice|no ice/.test(clause) ? 1 : sim.tool.ice; }
        else { acts.add('shake'); sim.tool.ice = 1; sim.tool.frost = 1; }
        moveAsideToTool();
        if (sim.glassV.ml > 0 && sim.toolV.ml === 0 && !sim.strained) {
          // The step reader routed things to the glass that belonged in the shaker: move them across (rare).
          sim.toolV = { ...sim.glassV, items: new Set(sim.glassV.items) }; sim.glassV = { ml: 0, dash: 0, items: new Set() };
        }
        if ([...sim.toolV.items].some((item) => item.key === 'eggs' || (item.key === 'espresso' && has.foam))) sim.foamPending = true;
      }
      if (/(^|[,;:]\s*|\b(and|then|to|or)\s+)(blend|blitz|pulse|whizz)\b|\b(blend|blitz|pulse|whizz) (it|them|everything|all|the|until|for|on|again|briefly|smooth|with|\d)|\bblender\b.*\b(on|run|whizz|blitz)\b/.test(clause) && !/blended ice|colours? blend|it blends/.test(clause)) {
        moveAsideToTool('blender');
        useTool('blender'); if (sim.tool.tool !== 'blender' && sim.toolV.ml === 0) sim.tool.tool = 'blender';
        acts.add('blend'); sim.tool.ice = 0;
      }
      if ((/\bswizzle\b(?! stick)/.test(clause) || (/\bswizzle stick/.test(steps.slice(Math.max(0, index - 1), index + 1).join(' ')) && /\b(twirl|spin|rub|roll|churn)\b|between (your|the) palms/.test(clause))) && !/\bmuddl/.test(clause)) { acts.add('swizzle'); if (/frost/.test(clause)) sim.glass.frost = 1; }
      else if (!container && (/\blift (it )?(gently |once |slowly )*(once|from the bottom|with)|\b(one|a) (gentle |slow |last |final )*lift\b/.test(clause) || /\bstir|\bchurn|\b(one|a) (gentle |slow |last |final )*stir\b|\bwhisk(\b|ing)|\bmix (well|it|everything|together|until|briefly|to)|\bdissolve/.test(clause) && !/stir in (\d+|a |an |some|another)|stir (it|them) when|can stir|to stir|ready to stir|so the drinker|\bor stir\b|stir it if you|don't stir|do not stir|without stirring|stirrer|stir stick|swizzle stick/.test(clause))) {
        // "Pour in the coffee and stir": stirring what was just poured, wherever that went.
        const lastPour = pours.filter((p) => !p.rinse).pop();
        let at: Loc = where?.loc ?? (lastPour && !lastPour.strain ? lastPour.into : sim.toolV.ml > 0 ? 'tool' : 'glass');
        if (at === 'tool' && sim.toolV.ml === 0 && sim.glassV.ml > 0) at = 'glass';
        if (at === 'glass' && sim.glassV.ml === 0 && sim.toolV.ml > 0) at = 'tool';
        if (at === 'aside') acts.add('idle');
        else if (/\bwhisk(\b|ing)/.test(clause) && at === 'glass' && sim.glassV.ml === 0) acts.add('idle');
        else {
          acts.add('stir'); placeOf.stir = at === 'tool' ? 'tool' : 'glass';
          if (at === 'tool') { useTool(sim.tool.tool ?? 'mixingGlass'); if (iceWord) { sim.tool.ice = 1; sim.tool.frost = 1; } }
          if (/frost|condensation|beads|ice cold|very cold/.test(clause)) { if (at === 'tool') sim.tool.frost = 1; else sim.glass.frost = 1; }
        }
      }
      if (/\b(let|leave) (it|the|them)\b.*\b(sink|settle to the bottom|fall)|\bsinks? (to the bottom|through)|\bsettles? to the bottom|\bbleeds? (up|down|into|through)/.test(clause) && has.under) { sim.glass.under = 1; acts.add('layer'); }
      if (/\bfoam\b|\bhead\b|\bfroth/.test(clause) && /rise|rises|settle|forms|form|cap|sit|layer/.test(clause) && has.foam && sim.glassV.ml > 0) sim.glass.foam = 1;
      if (/^(serve|drink|enjoy|present|hand)\b|\b(and|then|,) serve\b|\bserve (at once|immediately|straight|it|with|right)|\bdrink (it|at once|straight|immediately|while)/.test(clause)) acts.add('serve');
      // "Pour over ice": the ice is in the glass by now.
      if (iceOver && has.ice && pours.some((p) => p.into === 'glass')) sim.glass.ice = 1;
      ctx = target === 'aside' ? 'aside' : ctx;
      stepMentions.push(...mentions.map((m) => m.item));
    }
    finishClause();
    sim.ctx = ctx;
    if (JSON.stringify(sim.tool) !== toolAtStart || pours.some((p) => p.into === 'tool') || Object.values(placeOf).includes('tool')) sim.lastToolStep = index;

    // Tool fill follows what's in it.
    sim.tool.fill = sim.toolV.ml + sim.toolV.dash > 0 ? 1 : 0; // placeholder: scaled below
    const action = RANK.find((a) => acts.has(a)) ?? 'idle';
    const chosenInto: 'glass' | 'tool' = action === 'shake' || action === 'dryShake' || action === 'blend' ? 'tool'
      : action === 'pour' || action === 'dash' ? (pours.filter((p) => p.into === 'tool').length > pours.length / 2 ? 'tool' : 'glass')
        : placeOf[action] ?? 'glass';
    const extra = [...actSet].filter((a) => a !== action && a !== 'idle' && a !== 'serve').length;
    raws.push({ action, into: chosenInto, glass: { ...sim.glass }, tool: { ...sim.tool }, glassV: { ml: sim.glassV.ml, dash: sim.glassV.dash }, toolV: { ml: sim.toolV.ml, dash: sim.toolV.dash }, pours, extra, beats });
  });

  // A grenadine shaken into the drink never settles as a layer, whatever the recipe's look says.
  const underShaken = !cocktail.look?.sink && [...items].filter((item) => /grenadine/.test(item.name)).every((item) => toolItems.has(item)) && items.some((item) => /grenadine/.test(item.name));
  // Millilitres to fractions of the finished drink: dashes count ~1% each, the liquid shares the rest.
  const last = raws[raws.length - 1];
  const endMl = last ? last.glassV.ml : 0;
  const endDash = Math.min(last ? last.glassV.dash : 0, 15);
  const liquidShare = endMl > 0 ? 1 - endDash * .01 : 0;
  const frac = (u: Unit) => endMl > 0 ? Math.min(1, u.ml * liquidShare / endMl + Math.min(u.dash, 15) * .01) : 0;

  const scenes: Scene[] = [];
  let from = { glass: { ...EMPTY_GLASS }, tool: { ...EMPTY_TOOL } };
  raws.forEach((raw, i) => {
    const glass = { ...raw.glass, fill: Math.max(from.glass.fill, round(frac(raw.glassV))) };
    const tool: ToolState = { ...raw.tool, fill: round(frac(raw.toolV)) };
    if (i === raws.length - 1) {
      // The finished drink: everything the drink has, switched on.
      glass.fill = 1; glass.garnish = 1;
      if (has.ice && toolKind !== 'blender') glass.ice = 1;
      if (has.foam) glass.foam = 1;
      if (has.fizz) glass.fizz = 1;
      if (has.under && !underShaken) glass.under = 1;
      if (has.over) glass.over = 1;
      if (has.rim) glass.rim = 1;
      if (has.hot) glass.heat = 1;
    }
    if (!has.hot) glass.heat = 0;
    const shareOf = new Map<RawPour, Pour>();
    const pours: Pour[] = raw.pours.map((rp) => {
      const { ml, dash, clause: _c, at: _a, strain: _s, rinse: _r, squeezed, ...pour } = rp;
      const out: Pour = { ...pour, share: round(frac({ ml, dash })), ...(squeezed ? { squeeze: true } : {}) };
      shareOf.set(rp, out);
      return out;
    });
    let action = raw.action;
    // A last step that only says "serve" still shows the drink being finished if anything visible changes.
    const changed = (Object.keys(glass) as (keyof GlassState)[]).filter((k) => glass[k] !== from.glass[k]);
    if (action === 'idle' && changed.length && !pours.length) action = changed.includes('garnish') ? 'garnish' : changed.includes('fill') ? 'pour' : action;
    const duration = Math.round(Math.min(5200, DURATION[action] + (action === 'pour' || action === 'top' ? Math.max(0, pours.length - 1) * 600 : 0) + raw.extra * 400));
    const to = { glass, tool };
    // The beats, in fractions of the finished drink like the scene; the first starts at its `from`, the last ends at its `to`.
    const beats: Beat[] = [];
    let at = { glass: { ...from.glass }, tool: { ...from.tool } };
    let carry: Beat['to'] | null = null;
    raw.beats.forEach((b, j) => {
      const last = j === raw.beats.length - 1;
      const bt = last ? { glass: { ...glass }, tool: { ...tool } } : {
        glass: { ...b.to.glass, fill: Math.min(glass.fill, Math.max(at.glass.fill, round(frac(b.to.glassV)))) },
        tool: { ...b.to.tool, fill: round(frac(b.to.toolV)) },
      };
      if (!has.hot) bt.glass.heat = 0;
      const beat: Beat = { action: b.action, into: b.into, pours: b.pours.map((p) => shareOf.get(p)!).filter(Boolean), from: at, to: bt, duration: DURATION[b.action] };
      at = { glass: { ...bt.glass }, tool: { ...bt.tool } };
      const prev = beats[beats.length - 1];
      // "Run a wedge round the rim, then roll it in salt" is one rim; two clauses garnishing are one garnish.
      if (prev && prev.action === beat.action && prev.into === beat.into && !prev.pours.length && !beat.pours.length) { prev.to = beat.to; return; }
      // Ice that changes nothing ("dashes over the ice", "more ice on top" of a full glass) can't be shown: it rides along.
      const iceSame = beat.into === 'tool' ? beat.from.tool.ice === beat.to.tool.ice : beat.from.glass.ice === beat.to.glass.ice;
      if (beat.action === 'ice' && iceSame && (prev || !last)) {
        if (prev) prev.to = beat.to; else carry = beat.to;
        return;
      }
      if (carry) { beat.from = beats.length ? beats[beats.length - 1].to : from; carry = null; }
      beats.push(beat);
    });
    // A step whose only visible change is the finish ("Taste..." as the last step still garnishes): one beat for it.
    if (!beats.length && action !== 'idle' && action !== 'serve') beats.push({ action, into: raw.into, pours, from, to, duration: DURATION[action] });
    // A dropped first beat's change starts the next one.
    if (beats.length) beats[0].from = { glass: { ...from.glass }, tool: { ...from.tool } };
    scenes.push({ action, into: raw.into, from, to, pours, duration, beats });
    from = { glass: { ...glass }, tool: { ...tool } };
  });
  return scenes;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
