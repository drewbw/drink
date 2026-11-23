import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
export type AvailableUpdate = {
  key: string; kind: 'ota' | 'store'; critical: boolean; message: string; version?: string; url?: string;
  /** Published release notes for this store build (from app_release_policy). Absent means the generic prompt. */
  title?: string; notes?: string[];
  /** __DEV__ preview only: never opens the store and never writes snooze state. */
  preview?: boolean;
};
let current: AvailableUpdate | null = null;
const subscribers = new Set<() => void>();
export function publishAvailableUpdate(next: AvailableUpdate | null) { current = next; for (const subscriber of subscribers) subscriber(); }
const subscribe = (callback: () => void) => { subscribers.add(callback); return () => { subscribers.delete(callback); }; };
export function useAvailableUpdate() { return useSyncExternalStore(subscribe, () => current, () => null); }

// Some phones (TLS-intercepting device policies) can never reach the OTA CDN. After an over-the-air
// update has failed to download this many times on this phone, stop offering that update id here.
// A newer update id gets a fresh count, and Play Store updates are never suppressed.
export const OTA_FAILURE_LIMIT = 2;
const failureKey = (key: string) => `drink2:update-failed:${key}`;
async function failureCount(key: string) {
  const value = Number(await AsyncStorage.getItem(failureKey(key)).catch(() => '0'));
  return Number.isFinite(value) ? value : 0;
}
export async function isOtaUpdateSuppressed(update: Pick<AvailableUpdate, 'key' | 'kind'>) {
  return update.kind === 'ota' && (await failureCount(update.key)) >= OTA_FAILURE_LIMIT;
}
/** Records a failed OTA download; returns true once this update should no longer be offered. */
export async function recordOtaUpdateFailure(key: string) {
  const count = (await failureCount(key)) + 1;
  await AsyncStorage.setItem(failureKey(key), String(count)).catch(() => undefined);
  const suppressed = count >= OTA_FAILURE_LIMIT;
  if (suppressed && current?.key === key) publishAvailableUpdate(null);
  return suppressed;
}
