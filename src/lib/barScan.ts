import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  ALCOHOL_CATALOG, getEventBar, ICE, MIXER_CATALOG, setBarItems, setBarQuantity, slugify, WATER_CATALOG, type BarItem, type BarKind,
} from './bar';
import { MY_BAR_SHELVES } from './myBar';
import { withTimeout } from './network';
import { supabase } from './supabase';

/**
 * AI bar scan (drink2 Platinum): one photo in, stock lines out. The edge function (scan-bar-stock)
 * runs the vision model; this file prepares the photo, groups what it found into stock lines and
 * saves them with the member's own bar-team permissions.
 */

type ScanKind = Extract<BarKind, 'alcohol' | 'mixer' | 'water'>;

export type ScanDetection = {
  key: string;
  kind: ScanKind;
  name: string;
  brand: string | null;
  container: 'bottle' | 'can' | 'carton' | 'other';
  seeThrough: boolean;
  /** 0-1 for see-through bottles whose liquid line was visible; null when it could not be judged. */
  fill: number | null;
  /** Normalised [x1, y1, x2, y2] (0-1) on the photo, for drawing the box. */
  box: [number, number, number, number] | null;
  confidence: number;
};

export type ScanLine = {
  /** Stable id for the review list (the stock key the line will be saved under). */
  id: string;
  kind: ScanKind;
  itemKey: string;
  name: string;
  custom: boolean;
  brands: string[];
  /** How many physical containers were seen. */
  count: number;
  /** Counted per can (beer, cider, energy drinks...) rather than read as a fill level. */
  canned: boolean;
  /** What will be stored: cans for canned lines, otherwise containers' worth (1.6 = one full + one at 60%). */
  quantity: number;
  /** True when at least one fill level was read off the photo (the rest count as full). */
  measured: boolean;
  /** Indexes into the detections, so the photo can highlight this line's boxes. */
  detections: number[];
};

/** Lines the stock tab counts per can; must match CAN_KEYS in EventDetailsScreen. */
const CAN_KEYS = new Set(['v-energy', 'v-blue', 'red-bull', 'beer', 'cider', 'hard-seltzer']);

const CATALOG: Array<{ key: string; name: string; kind: ScanKind }> = [
  ...ALCOHOL_CATALOG.map((entry) => ({ key: entry.key, name: entry.name, kind: 'alcohol' as const })),
  ...MIXER_CATALOG.map((entry) => ({ key: entry.key, name: entry.name, kind: 'mixer' as const })),
  ...WATER_CATALOG.filter((entry) => entry.key !== ICE).map((entry) => ({ key: entry.key, name: entry.name, kind: 'water' as const })),
];
const POSITIONS: Record<ScanKind, string[]> = {
  alcohol: ALCOHOL_CATALOG.map((entry) => entry.key),
  mixer: MIXER_CATALOG.map((entry) => entry.key),
  water: WATER_CATALOG.map((entry) => entry.key),
};
const CUSTOM_POSITION = 900;

export type PreparedPhoto = { uri: string; base64: string; width: number; height: number };

/** Shrinks the photo to ~1920px on its long edge: sharp enough for small bottles on a packed back shelf. */
export async function prepareScanPhoto(uri: string, width?: number, height?: number): Promise<PreparedPhoto> {
  const edge = 1920;
  const context = ImageManipulator.manipulate(uri);
  try {
    const longest = Math.max(width ?? 0, height ?? 0);
    if (!longest || longest > edge) context.resize((width ?? 0) >= (height ?? 0) ? { width: edge } : { height: edge });
    const image = await withTimeout(context.renderAsync(), 20_000, 'Preparing the photo took too long. Try again.');
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: .75, base64: true });
      if (!saved.base64) throw new Error('Could not read the photo. Try again.');
      return { uri: saved.uri, base64: saved.base64, width: saved.width, height: saved.height };
    } finally { image.release(); }
  } finally { context.release(); }
}

export type ScanResult = { items: ScanDetection[]; remaining: number | null };

/** A scan of your own bar looks for everything on the My bar shelves that comes in a bottle, can or carton. */
function personalCatalog(): Array<{ key: string; name: string; kind: ScanKind }> {
  return MY_BAR_SHELVES.filter((shelf) => shelf.title !== 'Fresh').flatMap((shelf) => shelf.items
    .filter((item) => item.key !== 'eggs')
    .map((item) => ({ key: item.key, name: item.name, kind: (/spirits|liqueurs|wine/i.test(shelf.title) ? 'alcohol' : 'mixer') as ScanKind })));
}

/** Sends the photo to the AI. Throws a sentence fit to show the member. No event: a scan of your own bar at home. */
export async function scanBarPhoto(eventId: string | null, base64: string): Promise<ScanResult> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(
    supabase.functions.invoke('scan-bar-stock', { body: { ...(eventId ? { eventId } : {}), image: base64, catalog: eventId ? CATALOG : personalCatalog() } }),
    130_000,
    'The AI took too long. Try again with a closer photo.',
  );
  if (error) {
    let message = 'The AI could not read that photo. Try again.';
    try {
      const body = await (error as { context?: Response }).context?.json() as { message?: string } | undefined;
      if (body?.message) message = body.message;
    } catch { /* keep the generic sentence */ }
    throw new Error(message);
  }
  const payload = data as { items?: ScanDetection[]; remaining?: number | null } | null;
  return { items: Array.isArray(payload?.items) ? payload.items : [], remaining: payload?.remaining ?? null };
}

/** Folds individual containers into the stock lines they belong to. */
export function groupDetections(items: ScanDetection[]): ScanLine[] {
  const lines = new Map<string, ScanLine>();
  items.forEach((item, index) => {
    const custom = item.key === 'other';
    const itemKey = custom ? slugify(item.name) || `scan-${index}` : item.key;
    const id = `${item.kind}:${itemKey}`;
    const canned = CAN_KEYS.has(itemKey) || item.container === 'can';
    const line = lines.get(id) ?? {
      id, kind: item.kind, itemKey, name: item.name, custom, brands: [], count: 0, canned, quantity: 0, measured: false, detections: [],
    };
    line.count += 1;
    line.canned = line.canned || canned;
    line.measured = line.measured || item.fill !== null;
    line.quantity += item.fill ?? 1;
    if (item.brand && !line.brands.includes(item.brand)) line.brands.push(item.brand);
    line.detections.push(index);
    lines.set(id, line);
  });
  return [...lines.values()].map((line) => ({
    ...line,
    // Cans are whole numbers; bottles keep their measured fraction.
    quantity: line.canned ? line.count : Math.round(line.quantity * 100) / 100,
  })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'alcohol' ? -1 : b.kind === 'alcohol' ? 1 : a.kind.localeCompare(b.kind)) || a.name.localeCompare(b.name));
}

/**
 * Puts the lines on the bar (switched on) and, unless the event runs auto quantity, sets each one's
 * level from the photo. A scan is a stocktake: it replaces the count for every line it saw.
 */
export async function applyScan(eventId: string, lines: ScanLine[], current: BarItem[], setLevels: boolean) {
  if (!lines.length) return 0;
  const existing = new Map(current.map((item) => [`${item.kind}:${item.item_key}`, item]));
  await setBarItems(eventId, lines.map((line) => {
    const known = existing.get(line.id);
    const index = POSITIONS[line.kind].indexOf(line.itemKey);
    return {
      kind: line.kind,
      itemKey: line.itemKey,
      name: known?.name ?? line.name,
      detail: known?.detail ?? null,
      available: true,
      custom: known?.custom ?? line.custom,
      position: known?.position ?? (line.custom || index < 0 ? CUSTOM_POSITION : index),
    };
  }));
  if (!setLevels) return lines.length;
  const fresh = await getEventBar(eventId);
  const ids = new Map(fresh.map((item) => [`${item.kind}:${item.item_key}`, item.id]));
  await Promise.all(lines.map((line) => {
    const id = ids.get(line.id);
    return id ? setBarQuantity(id, line.quantity) : Promise.resolve();
  }));
  return lines.length;
}
