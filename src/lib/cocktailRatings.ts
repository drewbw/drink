import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { supabase, getSessionUser } from './supabase';
import { withTimeout } from './network';

/**
 * Community ratings for Mix cocktails: everyone on drink2 who made a cocktail can rate it, and every card and
 * cocktail page shows the average in stars. One shared copy for the whole app, refreshed at most once a minute.
 */
export type RatingSummary = { average: number; count: number };

let ratings: Record<string, RatingSummary> = {};
let mine: Record<string, number> = {};
let fetchedAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

async function call<T>(operation: string, payload: Record<string, unknown> = {}) {
  if (!supabase) throw new Error('offline');
  const { data, error } = await withTimeout(supabase.rpc('cocktail_ratings_api', { operation, payload }), 12_000);
  if (error) throw new Error(error.message);
  return data as T;
}

function refresh(force = false) {
  if (inflight || (!force && Date.now() - fetchedAt < 60_000)) return inflight ?? Promise.resolve();
  inflight = call<{ ratings: Record<string, RatingSummary>; mine: Record<string, number> }>('summary')
    .then((data) => {
      ratings = data.ratings ?? {};
      mine = data.mine ?? {};
      fetchedAt = Date.now();
      notify();
      void sendEarlierRatings();
    })
    .catch(() => undefined)
    .finally(() => { inflight = null; });
  return inflight;
}

/** Rates a cocktail (your stars count towards its average straight away). Quiet on failure: it's not critical. */
export async function rateCocktail(key: string, rating: number) {
  const stars = Math.min(5, Math.max(1, Math.round(rating)));
  const current = ratings[key] ?? { average: 0, count: 0 };
  const previous = mine[key];
  const total = current.average * current.count - (previous ?? 0) + stars;
  const count = current.count + (previous ? 0 : 1);
  ratings = { ...ratings, [key]: { average: Math.round(total / count * 100) / 100, count } };
  mine = { ...mine, [key]: stars };
  notify();
  try {
    const saved = await call<{ key: string; average: number; count: number; mine: number }>('rate', { key, rating: stars });
    ratings = { ...ratings, [key]: { average: Number(saved.average), count: Number(saved.count) } };
    notify();
  } catch { /* stays local until the next refresh */ }
}

/** Ratings made on this phone before community ratings existed are shared once, so they count too. */
async function sendEarlierRatings() {
  try {
    const id = (await getSessionUser()).data.user?.id;
    if (!id) return;
    const flag = `drink2:cocktail-ratings-sent:${id}`;
    if (await AsyncStorage.getItem(flag)) return;
    await AsyncStorage.setItem(flag, '1');
    const raw = await AsyncStorage.getItem(`drink2:my-bar:${id}`);
    const made = raw ? (JSON.parse(raw) as { made?: { key: string; rating: number }[] }).made ?? [] : [];
    const latest = new Map<string, number>();
    for (const entry of made) if (!latest.has(entry.key)) latest.set(entry.key, entry.rating);
    for (const [key, rating] of [...latest].slice(0, 25)) if (!mine[key]) await rateCocktail(key, rating);
  } catch { /* best effort */ }
}

/** Every cocktail's community rating, and your own. */
export function useCocktailRatings() {
  const [state, setState] = useState(() => ({ ratings, mine }));
  useEffect(() => {
    // Unchanged since the last render (the usual case on mount): keep the same object, so nothing re-renders.
    const listener = () => setState((now) => now.ratings === ratings && now.mine === mine ? now : { ratings, mine });
    listeners.add(listener);
    listener();
    void refresh();
    return () => { listeners.delete(listener); };
  }, []);
  return state;
}
