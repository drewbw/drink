import { useSyncExternalStore } from 'react';
export type AvailableUpdate = { key: string; kind: 'ota' | 'store'; critical: boolean; message: string; version?: string; url?: string };
let current: AvailableUpdate | null = null;
const subscribers = new Set<() => void>();
export function publishAvailableUpdate(next: AvailableUpdate | null) { current = next; for (const subscriber of subscribers) subscriber(); }
const subscribe = (callback: () => void) => { subscribers.add(callback); return () => { subscribers.delete(callback); }; };
export function useAvailableUpdate() { return useSyncExternalStore(subscribe, () => current, () => null); }
