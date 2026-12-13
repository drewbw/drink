import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { useReducedMotion } from './motionPreferences';

const subscribers = new Set<() => void>();
const coveringModals = new Set<object>();
let foreground = AppState.currentState === 'active';
let appSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
const emit = () => subscribers.forEach((listener) => listener());
export function setMotionModalPresented(id: object, presented: boolean) {
  const wasCovered = coveringModals.size > 0;
  if (presented) coveringModals.add(id); else coveringModals.delete(id);
  if (wasCovered !== (coveringModals.size > 0)) emit();
}
/** True while any SmoothModal (a sheet, popup, AppAlert dialog or celebration) is on screen. */
export const isAnyModalPresented = () => coveringModals.size > 0;
function subscribe(listener: () => void) {
  subscribers.add(listener);
  if (!appSubscription) {
    foreground = AppState.currentState === 'active';
    appSubscription = AppState.addEventListener('change', (state) => { foreground = state === 'active'; emit(); });
  }
  return () => { subscribers.delete(listener); if (!subscribers.size) { appSubscription?.remove(); appSubscription = null; } };
}
const snapshot = () => foreground && coveringModals.size === 0;

// While a finger is moving the screen (a scroll, a swipe between pages), decorative loops that ask to (`yieldToTouch`)
// hold still: an animated drawing repaints on the main thread, and that frame belongs to the finger.
const holds = new Set<object>();
const releases = new Map<object, ReturnType<typeof setTimeout>>();
const HOLD_LINGER_MS = 160;
const HOLD_LIMIT_MS = 6000;
const limits = new Map<object, ReturnType<typeof setTimeout>>();
function drop(id: object) {
  const limit = limits.get(id); if (limit) { clearTimeout(limit); limits.delete(id); }
  releases.delete(id);
  if (holds.delete(id) && !holds.size) emit();
}
/** Hold (or let go of) touch-yielding loops. Letting go lingers a beat, so a scroll that carries on doesn't flicker them. */
export function setMotionHeld(id: object, held: boolean, linger = HOLD_LINGER_MS) {
  const pending = releases.get(id);
  if (pending) { clearTimeout(pending); releases.delete(id); }
  if (held) {
    const was = holds.size > 0;
    holds.add(id);
    // A lost "ended" event can never freeze them for good.
    const limit = limits.get(id); if (limit) clearTimeout(limit);
    limits.set(id, setTimeout(() => drop(id), HOLD_LIMIT_MS));
    if (!was) emit();
  } else if (holds.has(id)) releases.set(id, setTimeout(() => drop(id), linger));
}
const unheld = () => holds.size === 0;
const always = () => true;

const TOUCH_HOLD = {};
/** Long enough for what a tap sets off (a button's spring, a page or sheet arriving) to play out first. */
const TOUCH_LINGER_MS = 450;
type Touches = { nativeEvent: { touches: readonly unknown[] } };
/**
 * Props for the app's root view: touch-yielding loops hold still while a finger is anywhere on the screen, and for a
 * moment after it lifts. A drawing that repaints itself takes the main thread for a frame or more at a time; this
 * way it only ever does so when nothing else is moving.
 */
export const touchMotionHold = {
  onTouchStart: () => setMotionHeld(TOUCH_HOLD, true),
  onTouchEnd: (event: Touches) => { if (!event.nativeEvent.touches.length) setMotionHeld(TOUCH_HOLD, false, TOUCH_LINGER_MS); },
  onTouchCancel: () => setMotionHeld(TOUCH_HOLD, false, TOUCH_LINGER_MS),
};

/** Scroll props for a list or page: its touch-yielding loops hold still from the drag until the scroll comes to rest. */
export function useScrollMotionHold() {
  const id = useRef({}).current;
  const gliding = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); setMotionHeld(id, false); }, [id]);
  return useMemo(() => {
    const wait = () => { if (settle.current) { clearTimeout(settle.current); settle.current = null; } };
    return {
      onScrollBeginDrag: () => { wait(); gliding.current = false; setMotionHeld(id, true); },
      onMomentumScrollBegin: () => { wait(); gliding.current = true; setMotionHeld(id, true); },
      // A lift with no fling never reports a glide: give one a moment to start, then let go.
      onScrollEndDrag: () => { wait(); settle.current = setTimeout(() => { if (!gliding.current) setMotionHeld(id, false); }, 90); },
      onMomentumScrollEnd: () => { wait(); gliding.current = false; setMotionHeld(id, false); },
    };
  }, [id]);
}

let ambientLoops = 0;
/** How many decorative loops are allowed to run right now (the local frame audit reports it). */
export const ambientLoopCount = () => ambientLoops;
const EmptyNavigation = createContext<null>(null);

/**
 * Decorative loops must not compete with a foreground sheet or an unrelated screen. With `yieldToTouch` they also
 * hold still while a finger scrolls or swipes the screen (see setMotionHeld).
 */
export function useAmbientMotion({ yieldToTouch = false }: { yieldToTouch?: boolean } = {}) {
  const reduced = useReducedMotion();
  const navigation = useContext(NavigationContext ?? EmptyNavigation);
  const active = useSyncExternalStore(subscribe, snapshot, snapshot);
  const focused = useSyncExternalStore(
    useCallback((listener: () => void) => {
      if (!navigation) return () => {};
      const focus = navigation.addListener('focus', listener), blur = navigation.addListener('blur', listener);
      return () => { focus(); blur(); };
    }, [navigation]),
    useCallback(() => navigation?.isFocused() ?? true, [navigation]),
    () => true,
  );
  // Only loops that yield to touch hear about touches: a shelf of bottles is not re-rendered by every tap.
  const free = useSyncExternalStore(subscribe, yieldToTouch ? unheld : always, yieldToTouch ? unheld : always);
  const running = active && focused && !reduced && free;
  useEffect(() => { if (!running) return; ambientLoops++; return () => { ambientLoops--; }; }, [running]);
  return running;
}
