import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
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
const EmptyNavigation = createContext<null>(null);

/** Decorative loops must not compete with a foreground sheet or an unrelated screen. */
export function useAmbientMotion() {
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
  return active && focused && !reduced;
}
