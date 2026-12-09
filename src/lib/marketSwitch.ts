import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';
import { withTimeout } from './network';

/**
 * The price market's on/off switch, read from the server (public.market_enabled(), which reports
 * private.price_monitor_config.enabled: the same switch that runs the price monitor). While it is off, every way
 * into the market is hidden. Flipping it on the server takes effect the next time the app opens or comes back to
 * the foreground; no app update needed. Until the server has answered once, the market counts as off.
 */
const CACHE_KEY = 'drink2:market-enabled';
let enabled = false;
let loaded: Promise<void> | null = null;
/** The server has answered this session, so the cached value must not overwrite it. */
let answered = false;
let checking: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === enabled) return;
  enabled = next;
  listeners.forEach((listener) => listener());
}

/** The last answer this device saw (off if it has never seen one), without waiting on the network. */
export async function cachedMarketEnabled() {
  loaded ??= AsyncStorage.getItem(CACHE_KEY).catch(() => null).then((cached) => { if (cached !== null && !answered) set(cached === '1'); });
  await loaded;
  return enabled;
}

export function refreshMarketSwitch() {
  if (checking || !supabase) return checking ?? Promise.resolve();
  const client = supabase;
  checking = (async () => {
    await cachedMarketEnabled();
    const { data, error } = await withTimeout(Promise.resolve(client.rpc('market_enabled')), 8_000).catch(() => ({ data: null, error: true }));
    if (error || typeof data !== 'boolean') return;
    answered = true;
    set(data);
    void AsyncStorage.setItem(CACHE_KEY, data ? '1' : '0').catch(() => undefined);
  })().finally(() => { checking = null; });
  return checking;
}

export function isMarketEnabled() { return enabled; }

/** True while the price market is switched on. */
export function useMarketEnabled() {
  useEffect(() => {
    void refreshMarketSwitch();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void refreshMarketSwitch(); });
    return () => foreground.remove();
  }, []);
  return useSyncExternalStore(subscribe, isMarketEnabled);
}
// Module level: an inline subscribe function makes React resubscribe on every render.
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
