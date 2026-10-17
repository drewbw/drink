import { useSyncExternalStore } from 'react';
let paused = false;
const listeners = new Set<() => void>();
export function pauseServiceNotices(value: boolean) { paused = value; for (const listener of listeners) listener(); }
export function useServiceNoticesPaused() { return useSyncExternalStore((callback) => { listeners.add(callback); return () => { listeners.delete(callback); }; }, () => paused, () => false); }
