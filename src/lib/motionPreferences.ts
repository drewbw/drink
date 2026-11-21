import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduced = false;
let generation = 0;
let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | null = null;
const listeners = new Set<() => void>();
const update = (next: boolean) => { if (next === reduced) return; reduced = next; listeners.forEach((listener) => listener()); };
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!subscription) {
    const run = ++generation;
    void AccessibilityInfo.isReduceMotionEnabled?.().then((next) => { if (run === generation) update(next); }).catch(() => undefined);
    subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { generation++; subscription?.remove(); subscription = null; }
  };
}
const snapshot = () => reduced;
export const isReducedMotionEnabled = snapshot;
/** A single native listener serves every animated component, including large shelves. */
export function useReducedMotion() { return useSyncExternalStore(subscribe, snapshot, snapshot); }
