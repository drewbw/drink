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

/** Ready-made drink2 labels, each shown in the tray in its own design (any design can be picked after). */
export const DRINK_LABELS: { value: string; style: string }[] = [
  { value: 'CHEERS 🥂', style: 'sunset' }, { value: 'LAST ROUND', style: 'stamp' }, { value: 'BAR’S OPEN', style: 'neonsign' },
  { value: 'ON ME 🍸', style: 'gold' }, { value: 'HYDRATE 💧', style: 'ocean' }, { value: 'PARTY MODE', style: 'retro' },
  { value: 'BIG NIGHT', style: 'ink' }, { value: 'NEXT ROUND?', style: 'bubble' }, { value: 'ADMIT ONE', style: 'ticket' },
  { value: 'main character energy', style: 'marker' }, { value: 'pre-drinks', style: 'tape' }, { value: 'HAPPY HOUR', style: 'heat' },
  { value: 'SAY CHEESE', style: 'lime' }, { value: 'VIP', style: 'chrome' }, { value: 'out out', style: 'serif' },
  { value: 'dear diary…', style: 'type' }, { value: 'SQUAD', style: 'berry' }, { value: 'DANCE FLOOR', style: 'outline' },
  { value: 'ONE MORE SONG', style: 'lilac' }, { value: 'DESIGNATED DRIVER 🚗', style: 'mint' }, { value: '10/10', style: 'stamp' },
  { value: 'SUNSET SZN', style: 'heat' }, { value: 'TABLE FOR 6', style: 'ticket' }, { value: 'mood', style: 'glass' },
];
/** Emoji by section, as the tray lists them. */
export const STICKER_EMOJI_SECTIONS: { title: string; items: string[] }[] = [
  { title: 'Drinks', items: ['🍸', '🍹', '🍺', '🍻', '🥂', '🍷', '🥃', '🍾', '🧉', '🍶', '🧋', '☕', '🥤', '🧃', '🍵', '🧊', '🍋', '🍒', '🍓', '🍑', '🥥', '🍍', '🫒', '🌿'] },
  { title: 'Party', items: ['🎉', '🎊', '🪩', '🎶', '🎵', '🎤', '🎧', '🎸', '🥁', '🎈', '🎁', '🎂', '🍰', '🧁', '🎆', '🎇', '✨', '💫', '⭐', '🌟', '🔥', '💥', '🎯', '🎳'] },
  { title: 'Faces', items: ['😂', '🤣', '🥳', '😎', '🤩', '😍', '🥰', '😘', '🥹', '😭', '😴', '🤪', '😜', '🤭', '🫣', '😏', '🤯', '🥴', '😵‍💫', '🤠', '😇', '👻', '💀', '🤡'] },
  { title: 'Love', items: ['❤️', '🩷', '🧡', '💛', '💚', '💙', '🩵', '💜', '🖤', '🤍', '💖', '💘', '💝', '💕', '💞', '💓', '❤️‍🔥', '💋', '🫶', '😻', '🌹', '💐', '🌸', '🌷'] },
  { title: 'Night', items: ['🌙', '🌛', '🌜', '🌝', '🌚', '⭐', '🌃', '🌆', '🌇', '🏙️', '🌌', '🌠', '🪐', '☀️', '🌅', '🌈', '☁️', '⛈️', '❄️', '🌊', '🏖️', '🏝️', '⛱️', '🏔️'] },
  { title: 'Food', items: ['🍕', '🌮', '🌯', '🍔', '🍟', '🌭', '🥨', '🍿', '🧀', '🥑', '🍣', '🍜', '🥟', '🍩', '🍪', '🍫', '🍦', '🍉', '🍌', '🥐', '🥞', '🍳', '🥗', '🍝'] },
  { title: 'Hands', items: ['🙌', '👏', '🤘', '🤙', '✌️', '🤞', '👌', '👍', '👎', '👋', '🫡', '💪', '🙏', '🫵', '☝️', '👀', '👑', '💎', '💸', '💯', '✅', '❌', '⚡', '🚀'] },
  { title: 'Fun', items: ['🐶', '🐱', '🦄', '🐸', '🐵', '🦋', '🐝', '🦩', '🐙', '🦖', '🍄', '🌵', '🎲', '🃏', '🎮', '🕹️', '📸', '🎬', '📍', '🚕', '✈️', '🏆', '🥇', '🧿'] },
];
export const STICKER_EMOJI = STICKER_EMOJI_SECTIONS.flatMap((section) => section.items);

/** Text and label designs (one list: any text can wear any of them; the kind is the design's). */
export const TEXT_DESIGNS = ['pill', 'ink', 'clear', 'neon'] as const;
export const LABEL_DESIGNS = ['sunset', 'ocean', 'lime', 'ink', 'gold', 'berry', 'heat', 'chrome', 'marker', 'tape', 'stamp', 'ticket', 'bubble', 'neonsign', 'retro', 'type', 'serif', 'outline', 'glass', 'mint', 'lilac'] as const;
/** A design name shared by both lists ('ink') means the text one when typed, the label one when tapped in the tray. */
export const designKind = (style: string): 'text' | 'label' => (TEXT_DESIGNS as readonly string[]).includes(style) ? 'text' : 'label';

/** Styles each kind cycles through when tapped (time) or picks from (text, label). */
export const STICKER_STYLES: Record<StickerKind, string[]> = {
  emoji: [''],
  time: ['light', 'dark', 'glass', 'digital', 'stamp', 'big', 'pink'],
  text: [...TEXT_DESIGNS],
  label: [...LABEL_DESIGNS],
};

export const newStickerId = () => Math.random().toString(36).slice(2, 10);

/**
 * "9:41 PM · Sat · 2026-12-11", in the phone's own time format. The date rides along as a third part so the film
 * date-stamp style can show it; versions that only read the first two parts still show time and day.
 */
export function timeStickerValue(date = new Date()) {
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = date.toLocaleDateString([], { weekday: 'short' });
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${time} · ${day} · ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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
