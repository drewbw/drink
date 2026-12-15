import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { FadeIn } from 'react-native-reanimated';

/**
 * Screen-level entrance timing, so content never does a big "arrival" animation after the page has
 * already landed.
 *
 * - Content that mounts while the screen is arriving (the first ENTRANCE_WINDOW ms after it gains
 *   focus) gets the full rise. It plays alongside the stack transition, so it reads as one motion.
 * - Content that mounts later (data that arrived after the page was on screen, a refresh, a remount)
 *   gets only a short, still crossfade: no travel, no scale, nothing that looks like a second load.
 * - Content that mounts while the screen is preloaded or in the background shows settled, so a
 *   preloaded screen never plays (or replays) its entrance offscreen.
 */
export type EntranceMode = 'full' | 'soft' | 'none';

/** How long after a screen gains focus its content may still play the full entrance. */
export const ENTRANCE_WINDOW = 650;
/** The still crossfade used for content that arrives after the screen has landed. */
export const SOFT_FADE = 180;

type Scope = { focusedAt: number | null; focused: boolean };
const ScreenMotionContext = createContext<Scope | null>(null);

type FocusSource = { isFocused: () => boolean; addListener: (event: 'focus' | 'blur', callback: () => void) => () => void };

/** Wrap each stack screen (via the navigator's screenLayout) so its entrances know where they stand. */
export function ScreenMotionScope({ navigation, children }: { navigation: FocusSource; children: ReactNode }) {
  const scope = useRef<Scope | null>(null);
  if (!scope.current) {
    const focused = safeFocused(navigation);
    scope.current = { focusedAt: focused ? Date.now() : null, focused };
  }
  useEffect(() => {
    const current = scope.current!;
    const offFocus = navigation.addListener('focus', () => { current.focused = true; if (current.focusedAt == null) current.focusedAt = Date.now(); });
    const offBlur = navigation.addListener('blur', () => { current.focused = false; });
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  return <ScreenMotionContext.Provider value={scope.current}>{children}</ScreenMotionContext.Provider>;
}

/** A fresh window for surfaces that arrive on their own (sheets, popups): their content plays in full as they open. */
export function MotionWindow({ children }: { children: ReactNode }) {
  const scope = useRef<Scope>({ focusedAt: Date.now(), focused: true });
  return <ScreenMotionContext.Provider value={scope.current}>{children}</ScreenMotionContext.Provider>;
}

function safeFocused(navigation: FocusSource) {
  try { return navigation.isFocused(); } catch { return true; }
}

function modeFor(scope: Scope | null): EntranceMode {
  if (!scope) return 'full';
  if (!scope.focused || scope.focusedAt == null) return 'none';
  return Date.now() - scope.focusedAt <= ENTRANCE_WINDOW ? 'full' : 'soft';
}

/** The entrance this piece of content should play, decided once when it mounts. */
export function useEntranceMode(): EntranceMode {
  const scope = useContext(ScreenMotionContext);
  const mode = useRef<EntranceMode | null>(null);
  if (mode.current == null) mode.current = modeFor(scope);
  return mode.current;
}

/** True once the screen has been on screen past its entrance window (for one-off checks at mount). */
export function useArrivedLate() {
  return useEntranceMode() !== 'full';
}

/**
 * Picks a Reanimated `entering` animation for content in a screen: the given one while the screen
 * arrives, a still crossfade once it has landed, and nothing when it is offscreen or reduced.
 */
export function useScreenEntering<T>(full: T | undefined, reduced = false): T | ReturnType<typeof FadeIn.duration> | undefined {
  const mode = useEntranceMode();
  if (mode === 'none') return undefined;
  if (mode === 'soft') return reduced ? undefined : FadeIn.duration(SOFT_FADE);
  return full;
}

/** The same choice as useScreenEntering, as a picker for items rendered inside a map. */
export function useEnteringPicker() {
  const mode = useEntranceMode();
  return <T,>(full: T | undefined, reduced = false): T | ReturnType<typeof FadeIn.duration> | undefined => {
    if (mode === 'none') return undefined;
    if (mode === 'soft') return reduced ? undefined : FadeIn.duration(SOFT_FADE);
    return full;
  };
}

/**
 * How tightly a surface's content entrances are played: delays scaled by `delay`, durations and travel capped.
 * A sheet that lands in a quarter of a second brings its content up with it (a quick, close ripple down the page)
 * instead of letting sections keep arriving long after it has stopped.
 */
export type EntranceTempo = { delay: number; duration: number; distance: number; /** Pieces rise straight to rest and stop there, with no overshoot to settle back from. */ exact: boolean };
const NORMAL_TEMPO: EntranceTempo = { delay: 1, duration: Number.POSITIVE_INFINITY, distance: Number.POSITIVE_INFINITY, exact: false };
/** Inside a sheet: sections only fade in (no rise), so nothing moves on its own once the sheet has landed. */
export const SHEET_TEMPO: EntranceTempo = { delay: .35, duration: 240, distance: 0, exact: true };
/** Home: its own timings, landing exactly. */
export const HOME_TEMPO: EntranceTempo = { ...NORMAL_TEMPO, exact: true };
const TempoContext = createContext<EntranceTempo>(NORMAL_TEMPO);
export function EntranceTempoScope({ tempo, children }: { tempo: EntranceTempo; children: ReactNode }) {
  return <TempoContext.Provider value={tempo}>{children}</TempoContext.Provider>;
}
export function useEntranceTempo() { return useContext(TempoContext); }
