import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';

/** A person as shown beside an event post or reaction. */
export type PersonRow = { id: string; display_name: string; handle: string; avatar_url: string | null };

export function liveClient() {
  if (!supabase) throw new Error('drink2 is offline.');
  return supabase;
}

type Watch = { table: string; filter?: string };

/**
 * Keeps rows fresh: refreshes once, then on every realtime change. By default it only listens while the
 * screen is focused; `whileBlurred` keeps listening underneath a pushed screen, so the data is already
 * current when you come back (nothing has to update mid pop-transition).
 */
export function useLiveRows(key: string, watches: readonly Watch[], refresh: () => Promise<void>, options?: { whileBlurred?: boolean }) {
  const change = useRef(refresh);
  change.current = refresh;
  const always = Boolean(options?.whileBlurred);
  const listen = useCallback(() => {
    const client = supabase;
    if (!client || !watches.length) return;
    let active = true;
    let stale = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      if (!active || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      clearTimeout(timer);
      timer = setTimeout(() => { void change.current(); }, 100);
    };
    run();
    // A fresh topic per subscription: reusing a name while the old channel is still leaving drops events.
    const channel = client.channel(`${key}:${Math.random().toString(36).slice(2, 10)}`);
    for (const { table, filter } of watches) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, run);
    }
    channel.subscribe((status) => {
      stale = status !== 'SUBSCRIBED';
      if (!stale) run();
    });
    const polling = setInterval(() => { if (stale) run(); }, 8000);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') run(); });
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(polling);
      foreground.remove();
      void client.removeChannel(channel);
    };
  }, [key, watches]);
  useFocusEffect(useCallback(() => (always ? undefined : listen()), [always, listen]));
  useEffect(() => (always ? listen() : undefined), [always, listen]);
}
