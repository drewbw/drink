import { ALCOHOL_CATALOG, bottlesLeft, ICE, MIXER_CATALOG, setBarItem, setBarQuantity, WATER_CATALOG, type BarItem, type BarKind } from './bar';
import { findPhrases, MIXER_WORDS, normalize, POUR_WORDS, VoiceOrderError } from './voiceOrder';
import { supabase } from './supabase';

/**
 * Voice to stock (drink2 Platinum, bar team). "Three bottles of vodka, a dozen cokes, we're out of tonic"
 * becomes count changes against the bar's lines. The server's language model reads it; a phrase matcher on
 * the phone is the fallback. Nothing is written until the bartender confirms, and then with their own
 * permissions (only the bar team can change stock).
 */

export type StockChange = { key: string; kind: Exclude<BarKind, 'cocktail' | 'coffee'>; name: string; before: number; after: number; isNew: boolean };
type Line = { k: string; n: string; kind: StockChange['kind']; count: number | null; item?: BarItem };
type Raw = { k: string; op: 'set' | 'add' | 'remove'; n: number };

/** Every line the bar could hold: the catalogue plus the bar's own custom lines, with today's counts. */
function lines(stock: BarItem[]): Line[] {
  const held = new Map(stock.filter((item) => item.kind === 'alcohol' || item.kind === 'mixer' || item.kind === 'water').map((item) => [`${item.kind}:${item.item_key}`, item]));
  const catalogue = ([['alcohol', ALCOHOL_CATALOG], ['mixer', MIXER_CATALOG], ['water', WATER_CATALOG]] as const)
    .flatMap(([kind, entries]) => entries.filter((entry) => entry.key !== ICE).map((entry) => ({ kind, key: entry.key, name: entry.name })));
  const seen = new Set<string>();
  const out: Line[] = [];
  for (const { kind, key, name } of catalogue) {
    const item = held.get(`${kind}:${key}`);
    seen.add(`${kind}:${key}`);
    out.push({ k: key, n: item?.name ?? name, kind, count: item ? (item.available ? bottlesLeft(item) : 0) : null, item });
  }
  held.forEach((item, id) => { if (!seen.has(id) && item.item_key !== ICE) out.push({ k: item.item_key, n: item.name, kind: item.kind as Line['kind'], count: item.available ? bottlesLeft(item) : 0, item }); });
  return out;
}

export async function readVoiceStock(input: { eventId: string; transcript: string; alternatives?: string[]; stock: BarItem[] }): Promise<StockChange[]> {
  const transcript = input.transcript.trim();
  if (!transcript) throw new VoiceOrderError('Didn’t catch that. Try again a little closer.');
  const catalogue = lines(input.stock);
  let raw: Raw[] | null = null;
  if (supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('voice-order', {
        body: { task: 'stock', eventId: input.eventId, transcript, alternatives: input.alternatives ?? [], stock: catalogue.map(({ k, n, kind, count }) => ({ k, n, kind, count })) },
      });
      if (error) {
        const status = (error as { context?: { status?: number } }).context?.status;
        if (status === 402) throw new VoiceOrderError('Voice to stock is a drink2 Platinum feature.');
        if (status === 409) throw new VoiceOrderError('This event has finished.');
        if (status === 429) throw new VoiceOrderError('That’s a lot of voice updates today. Update stock by hand instead.');
      } else if (Array.isArray((data as { changes?: Raw[] })?.changes)) raw = (data as { changes: Raw[] }).changes;
    } catch (error) {
      if (error instanceof VoiceOrderError) throw error;
    }
  }
  raw ??= parseStockLocally([transcript, ...(input.alternatives ?? [])], catalogue);
  const changes = raw.flatMap((change) => {
    const line = catalogue.find((item) => item.k === change.k);
    if (!line) return [];
    const before = line.count ?? 0;
    const after = Math.max(0, Math.min(999, change.op === 'add' ? before + change.n : change.op === 'remove' ? before - change.n : change.n));
    return [{ key: line.k, kind: line.kind, name: line.n, before, after, isNew: line.count === null }];
  });
  if (!changes.length) throw new VoiceOrderError('Didn’t catch any stock. Try “three bottles of vodka”.');
  return changes;
}

/** Writes the confirmed changes: counts on existing lines, new lines switched on with their count. */
export async function applyVoiceStock(eventId: string, stock: BarItem[], changes: StockChange[]) {
  for (const change of changes) {
    let item = stock.find((line) => line.kind === change.kind && line.item_key === change.key);
    if (!item || (!item.available && change.after > 0)) {
      // Re-enabling a line keeps what it was (its name, detail and whether the bar team added it themselves).
      item = await setBarItem(eventId, { kind: change.kind, itemKey: change.key, name: item?.name ?? change.name, detail: item?.detail ?? null, custom: item?.custom ?? false, available: change.after > 0, position: item?.position ?? 900 }) as BarItem;
    }
    await setBarQuantity(item.id, change.after);
  }
}

// ---------------------------------------------------------------------------------------------
// On-device fallback.
// ---------------------------------------------------------------------------------------------

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, two: 2, couple: 2, pair: 2, three: 3, few: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, slab: 24, box: 24, crate: 12,
};

function countIn(segment: string) {
  if (/\bhalf a dozen\b/.test(segment)) return 6;
  const words = segment.split(' ');
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const value = /^\d+$/.test(word) ? Number(word) : NUMBERS[word];
    if (value === undefined) continue;
    // "two dozen", "twenty four", "a slab"
    if (words[i + 1] === 'dozen' && value < 12) return value * 12;
    const next = NUMBERS[words[i + 1] ?? ''];
    if (value >= 20 && value % 10 === 0 && next !== undefined && next < 10 && words[i + 1] !== 'a') return value + next;
    if ((word === 'a' || word === 'an') && next !== undefined && next > 1) return next;
    return value;
  }
  return null;
}

function parseStockLocally(lines: string[], catalogue: Line[]): Raw[] {
  const keys = new Set(catalogue.map((line) => line.k));
  const phrases = [
    ...catalogue.flatMap((line) => { const name = normalize(line.n); return [{ key: line.k, phrase: name }, { key: line.k, phrase: `${name}s` }]; }),
    ...Object.entries({ ...POUR_WORDS, ...MIXER_WORDS }).flatMap(([key, words]) => keys.has(key) ? words.flatMap((phrase) => [{ key, phrase }, { key, phrase: `${phrase}s` }]) : []),
    ...(keys.has('tonic-water') ? [{ key: 'tonic-water', phrase: 'tonics' }] : []),
  ];
  for (const line of lines) {
    const text = normalize(line);
    const changes: Raw[] = [];
    // Each item takes the words since the previous item ("three bottles of vodka", "a dozen cokes",
    // "and we're out of tonic"); if those hold no count it looks just after it ("vodka, three").
    const hits = findPhrases(text, phrases);
    hits.forEach((hit, index) => {
      const before = text.slice(index ? hits[index - 1].end : 0, hit.end);
      const after = text.slice(hit.end, hits[index + 1]?.at ?? text.length);
      const out = /\b(out of|no more|run out|ran out|finished|gone|empty|none left)\b/.test(before) || /^ ?(is |are )?(out|gone|finished|empty)\b/.test(after);
      const window = `${before} ${after}`;
      const op: Raw['op'] = out ? 'set' : /\b(add|another|more|plus|extra|brought|bought)\b/.test(before) ? 'add' : /\b(used|took|minus|less|drank|remove)\b/.test(before) ? 'remove' : 'set';
      let count = out ? 0 : countIn(before.replace(/\b(seven up|7up)\b/g, '')) ?? countIn(after);
      if (count === null && op === 'add' && /\b(another|one more)\b/.test(window)) count = 1;
      if (count === null) return;
      const existing = changes.findIndex((change) => change.k === hit.key);
      if (existing >= 0) changes.splice(existing, 1);
      changes.push({ k: hit.key, op, n: count });
    });
    if (changes.length) return changes;
  }
  return [];
}
