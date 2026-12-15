import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';

/**
 * Foreground time each account has spent in the app on this device, in milliseconds. Only time with the app active
 * counts; it is saved every 30 seconds and whenever the app leaves the foreground, so at most that much is lost.
 */
const KEY = 'drink2:screen-time:';
const SAVE_MS = 30_000;

let userId: string | null = null;
let savedMs = 0;
let activeSince: number | null = null;
let ready: Promise<void> | null = null;
let subscription: NativeEventSubscription | null = null;
let saver: ReturnType<typeof setInterval> | null = null;

const now = () => Date.now();

const bank = () => {
  if (activeSince === null) return;
  const t = now();
  savedMs += t - activeSince;
  activeSince = t;
};

const save = () => {
  if (!userId) return;
  bank();
  void AsyncStorage.setItem(KEY + userId, String(Math.round(savedMs))).catch(() => undefined);
};

const onAppState = (state: AppStateStatus) => {
  if (state === 'active') {
    if (activeSince === null) activeSince = now();
    return;
  }
  save();
  activeSince = null;
};

/** Start counting for this account. Safe to call repeatedly; switching accounts saves the old one first. */
export function trackScreenTime(id: string): Promise<void> {
  if (userId === id && ready) return ready;
  if (userId) save();
  userId = id;
  savedMs = 0;
  activeSince = AppState.currentState === 'active' ? now() : null;
  ready = AsyncStorage.getItem(KEY + id)
    .then(value => { if (userId === id) savedMs += Number(value) || 0; })
    .catch(() => undefined);
  subscription ??= AppState.addEventListener('change', onAppState);
  saver ??= setInterval(save, SAVE_MS);
  return ready;
}

/** Total foreground time for the tracked account, including the current session. */
export function screenTimeMs(id: string): number {
  if (userId !== id) return 0;
  return savedMs + (activeSince === null ? 0 : now() - activeSince);
}
