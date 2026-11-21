import type { DrinkStrength } from './drinks';

// Percentage of base spirit in the mix, not alcohol by volume. Keep the former pour range.
export const MIN_STRENGTH_PERCENT = 11;
export const MAX_STRENGTH_PERCENT = 86;
export const HOUSE_STRENGTH_PERCENT = 33;
export const STRONG_STRENGTH_PERCENT = 80;

export function clampStrengthPercent(value: number) {
  return Math.max(MIN_STRENGTH_PERCENT, Math.min(MAX_STRENGTH_PERCENT,
    Math.round(Number.isFinite(value) ? value : HOUSE_STRENGTH_PERCENT)));
}

export function percentForStrength(strength: DrinkStrength) {
  if (strength === 'none') return 0;
  if (strength === 'light') return 18;
  if (strength === 'strong') return STRONG_STRENGTH_PERCENT;
  return HOUSE_STRENGTH_PERCENT;
}

export function strengthForPercent(percent: number): DrinkStrength {
  if (percent < 22) return 'light';
  if (percent < (HOUSE_STRENGTH_PERCENT + STRONG_STRENGTH_PERCENT) / 2) return 'standard';
  return 'strong';
}

/** Preserve exact percentages through the existing serving and stock accounting contract. */
export function ratioForPercent(percent: number) {
  const value = clampStrengthPercent(percent);
  return `${value}:${100 - value}`;
}

/** Also understands existing tickets, which store a base-to-mixer ratio. */
export function servingStrengthLabel(ratio: string) {
  const match = ratio.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  if (!match) return ratio;
  const base = Number(match[1]), mixer = Number(match[2]);
  if (base + mixer === 0) return ratio;
  if (base === 0) return 'Alcohol free';
  if (mixer === 0) return 'Neat';
  return `${Math.round(base / (base + mixer) * 100)}% base`;
}
