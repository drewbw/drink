import { supabase } from './supabase';
import { withTimeout } from './network';

/**
 * A sticker on a moment (the poll is separate): an emoji, the time, your own text, or a drink2 label. Position is
 * its centre, 0-1 of the media; `scale` is the pinch and `rotation` the twist (radians).
 */
export type StickerKind = 'emoji' | 'time' | 'text' | 'label';
export type MomentSticker = { id: string; kind: StickerKind; value: string; style: string; x: number; y: number; scale: number; rotation: number };

export const MAX_STICKERS = 20;
export const STICKER_TEXT_MAX = 80;

/** Ready-made drink2 labels. */
export const DRINK_LABELS = ['CHEERS 🥂', 'LAST ROUND', 'BAR’S OPEN', 'ON ME 🍸', 'HYDRATE 💧', 'PARTY MODE', 'BIG NIGHT', 'NEXT ROUND?'];
export const STICKER_EMOJI = [
  '🍸', '🍹', '🍺', '🍻', '🥂', '🍷', '🥃', '🍾', '🧉', '☕', '🧊', '🍋',
  '🎉', '🎊', '🪩', '🎶', '🎤', '🔥', '✨', '💫', '⭐', '🌙', '☀️', '🌈',
  '😂', '🥳', '😎', '🤩', '😍', '🥹', '😴', '🤪', '👀', '🙌', '👏', '🫶',
  '❤️', '💜', '💙', '💚', '💛', '🧡', '💯', '🚀', '📸', '🎈', '🍕', '🌮',
];
/** Styles each kind cycles through when tapped (time, label) or picks from (text). */
export const STICKER_STYLES: Record<StickerKind, string[]> = {
  emoji: [''],
  time: ['light', 'dark', 'glass'],
  text: ['pill', 'ink', 'clear', 'neon'],
  label: ['sunset', 'ocean', 'lime', 'ink'],
};

export const newStickerId = () => Math.random().toString(36).slice(2, 10);

/** "9:41 PM · Sat", in the phone's own time format. */
export function timeStickerValue(date = new Date()) {
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = date.toLocaleDateString([], { weekday: 'short' });
  return `${time} · ${day}`;
}

async function stickerAction<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Moments is unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('moment_sticker_api', { operation, payload }), 15_000);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Puts the stickers on a draft moment (before it's published). */
export const attachMomentStickers = (id: string, items: MomentSticker[]) =>
  stickerAction('attach', { id, items: items.slice(0, MAX_STICKERS).map(({ id: _local, ...item }) => item) });

/** The stickers on these moments, by moment id (moments without any are left out). */
export async function getMomentStickers(ids: string[]) {
  if (!ids.length) return {} as Record<string, MomentSticker[]>;
  const found = await stickerAction<Record<string, Omit<MomentSticker, 'id'>[]>>('get', { ids: ids.slice(0, 40) });
  return Object.fromEntries(Object.entries(found).map(([post, items]) => [post, items.map((item, index) => ({ ...item, id: `${post}-${index}` }))]));
}
