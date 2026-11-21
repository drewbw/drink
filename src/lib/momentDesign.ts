export const MOMENT_LIFETIME_HOURS = 48;
export const MOMENT_VIDEO_SECONDS = 30;
export const MOMENT_MAX_BYTES = 25 * 1024 * 1024;
export const MOMENT_CAPTIONS = [
  { id: 'custom', label: 'Custom ✍️', color: '#FFFFFF', ink: '#11110F', icon: 'create-outline' },
  { id: 'morning', label: 'Morning ☀️', color: '#FFE5A0', ink: '#4A330B', icon: 'sunny-outline' },
  { id: 'night', label: 'Goodnight 🌙', color: '#D7D3FF', ink: '#302654', icon: 'moon-outline' },
  { id: 'here', label: 'Right here ✨', color: '#D6ECD9', ink: '#20452D', icon: 'sparkles-outline' },
] as const;
const LEGACY_CAPTIONS = [
  { id: 'out', color: '#FFCDB9', ink: '#66301E' }, { id: 'little', color: '#FFD9E6', ink: '#69243E' }, { id: 'mood', color: '#CDE7FF', ink: '#254664' },
];

export function momentCaption(id: string | null | undefined) {
  return MOMENT_CAPTIONS.find((preset) => preset.id === id) ?? LEGACY_CAPTIONS.find((preset) => preset.id === id) ?? MOMENT_CAPTIONS[0];
}

export function mergeRecentEmoji(current: string[], emoji: string) {
  return [emoji, ...current.filter((value) => value !== emoji)].slice(0, 3);
}

// Native keyboards may include joiners, skin tones, flags and variation selectors.
// A single grapheme is checked again on the server; plain text is never a reaction.
export function validMomentEmoji(value: string) {
  if (!value || value.length > 32 || /[\r\n]/u.test(value)) return false;
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const one = segmenter ? [...segmenter.segment(value)].length === 1 : !/[\p{L}\p{White_Space}]/u.test(value) && [...value].length <= 16;
  return one && /\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3/u.test(value);
}

export function momentAge(createdAt: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}
