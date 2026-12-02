import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getDialog } from './dialogs';
import { isAnyModalPresented } from './motionActivity';

/**
 * Development only (never in a release build), and off unless asked for: start Expo with
 * EXPO_PUBLIC_POPUP_SHOWCASE=1 and, on every reload, every one-time pop-up is shown once, one after another, so
 * they can all be reviewed without resetting storage. Each pop-up waits for its turn here, ignores its usual
 * "already seen" and eligibility rules while showcasing, and hands the turn on when it closes.
 */
export const POPUP_SHOWCASE = __DEV__ && process.env.EXPO_PUBLIC_POPUP_SHOWCASE === '1';

const ORDER = ['welcome', 'premium', 'verified', 'elite', 'platinum', 'review', 'newyear', 'update'] as const;
export type ShowcaseStep = typeof ORDER[number];

/** A pop-up that can't appear (its screen isn't open, no account yet) is skipped after this long. */
const SKIP_AFTER_MS = 9000;

let index = -1;
let claimed = false;
let watchdog: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function notify() { listeners.forEach((listener) => listener()); }
function arm() {
  clearTimeout(watchdog);
  claimed = false;
  if (index >= 0 && index < ORDER.length) watchdog = setTimeout(() => { if (!claimed) advance(); }, SKIP_AFTER_MS);
}
function advance() { index += 1; arm(); notify(); }

/** Called once Home is on screen: the queue starts there, after sign-in and the boot screen. */
export function startShowcase() {
  if (!POPUP_SHOWCASE || index !== -1) return;
  index = 0;
  arm();
  notify();
}

export function showcaseTurn(step: ShowcaseStep) { return POPUP_SHOWCASE && ORDER[index] === step; }

/** The pop-up is now on screen: stop the skip timer. */
export function claimShowcase(step: ShowcaseStep) {
  if (!showcaseTurn(step) || claimed) return false;
  claimed = true;
  clearTimeout(watchdog);
  return true;
}

/** The pop-up closed: the next one may show. */
export function finishShowcase(step: ShowcaseStep) { if (showcaseTurn(step)) advance(); }

/**
 * For pop-ups that open themselves: once it's this step's turn and nothing else has been on screen for a moment
 * (the previous pop-up has fully left), claim the turn and open. Returns a cancel function.
 */
export function openWhenClear(step: ShowcaseStep, open: () => void) {
  let clearFor = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    const clear = showcaseTurn(step) && AppState.currentState === 'active' && !isAnyModalPresented() && !getDialog();
    clearFor = clear ? clearFor + 125 : 0;
    if (clearFor >= 500) { if (claimShowcase(step)) open(); return; }
    timer = setTimeout(tick, 125);
  };
  timer = setTimeout(tick, 125);
  return () => clearTimeout(timer);
}

export function useShowcaseTurn(step: ShowcaseStep) {
  const [turn, setTurn] = useState(() => showcaseTurn(step));
  useEffect(() => {
    if (!POPUP_SHOWCASE) return;
    const listener = () => setTurn(showcaseTurn(step));
    listeners.add(listener);
    listener();
    return () => { listeners.delete(listener); };
  }, [step]);
  return turn;
}
