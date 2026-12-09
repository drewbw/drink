import { useSyncExternalStore } from 'react';
let paused = false;
const listeners = new Set<() => void>();
export function pauseServiceNotices(value: boolean) { paused = value; for (const listener of listeners) listener(); }
// Module level: an inline subscribe function makes React resubscribe on every render.
function subscribe(callback: () => void) { listeners.add(callback); return () => { listeners.delete(callback); }; }
const isPaused = () => paused;
const neverPaused = () => false;
export function useServiceNoticesPaused() { return useSyncExternalStore(subscribe, isPaused, neverPaused); }
