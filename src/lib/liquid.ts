import * as Haptics from 'expo-haptics';

/**
 * One place for the app's "liquid" feel: springs that land with a small overshoot but settle fast.
 * Damping ratios sit around 0.45-0.75, so nothing wobbles for long and nothing feels sluggish.
 * The configs work for both Animated.spring and Reanimated withSpring.
 */
export const LIQUID = {
  /** The squish when a finger lands. Stiff and nearly critically damped, so it never lags the touch. */
  pressIn: { damping: 30, stiffness: 560, mass: .6 },
  /** The release. Underdamped, so the surface pops past rest by a hair and settles. */
  pressOut: { damping: 13, stiffness: 320, mass: .7 },
  /** Thumbs on toggles and segmented controls: they travel quickly and overshoot a little. */
  thumb: { damping: 17, stiffness: 270, mass: .75 },
  /** A short jelly settle after a stretch. */
  settle: { damping: 11, stiffness: 240, mass: .6 },
  /** Icon "boop" on a state change, such as a heart filling or a tick appearing. */
  boop: { damping: 9, stiffness: 380, mass: .55 },
  /** Bottom sheets: a soft landing with roughly 4% overshoot, settled in about 350 ms. */
  sheet: { damping: 23, stiffness: 260, mass: 1 },
  /** Popups and dialogs: a little more bounce, since the travel is short. */
  popup: { damping: 17, stiffness: 300, mass: .8 },
  /** A sheet that was dragged and let go without dismissing it springs back into place. */
  snapBack: { damping: 20, stiffness: 300, mass: .8 },
  /** Staggered list entrances. */
  entrance: { damping: 19, stiffness: 190, mass: .85 },
} as const;

/** How much a press squashes vertically and widens horizontally around its scale target. */
export const PRESS_SQUASH = .008;

let lastHapticAt = 0;
/** Collapse haptics fired within a few frames of each other into one, so nested presses never double-buzz. */
function gate(windowMs = 45) {
  const now = Date.now();
  if (now - lastHapticAt < windowMs) return false;
  lastHapticAt = now;
  return true;
}

/** A light tap for meaningful presses. Fire it on press, never on press-in, so scroll touches stay silent. */
export function tapHaptic() {
  if (!gate()) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** The selection tick used when a toggle or segmented control settles on a new value. */
export function tickHaptic() {
  if (!gate()) return;
  void Haptics.selectionAsync().catch(() => undefined);
}
