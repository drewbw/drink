import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSessionUser } from './supabase';

export type OrdersView = 'grid' | 'list';
type OrderMemory = { view: OrdersView; pins: string[] };
const DEFAULT: OrderMemory = { view: 'grid', pins: [] };
const cache = new Map<string, OrderMemory>();
const listeners = new Set<() => void>();
const writes = new Map<string, Promise<void>>();
const reads = new Map<string, Promise<OrderMemory>>();
const storageKey = (userId: string) => `drink2:order-memory:v1:${userId}`;
/** The last account read, so a remounted queue starts in the saved view instead of flipping grid → list after mount. */
let lastUserId: string | null = null;

async function read(userId: string) {
  const cached = cache.get(userId);
  if (cached) return cached;
  const pending = reads.get(userId);
  if (pending) return pending;
  const job = AsyncStorage.getItem(storageKey(userId)).then((value) => {
    let data: Partial<OrderMemory> = {};
    try { data = value ? JSON.parse(value) : {}; } catch { /* Recover corrupted local settings. */ }
    const memory: OrderMemory = {
      view: data.view === 'list' ? 'list' : 'grid',
      pins: Array.isArray(data.pins) ? [...new Set(data.pins.filter((key): key is string => typeof key === 'string'))].slice(0, 64) : [],
    };
    cache.set(userId, memory);
    lastUserId = userId;
    return memory;
  }).catch(() => { const fallback = { ...DEFAULT, pins: [] }; cache.set(userId, fallback); return fallback; }).finally(() => reads.delete(userId));
  reads.set(userId, job);
  return job;
}

async function change(userId: string, update: (current: OrderMemory) => OrderMemory) {
  await read(userId);
  const next = update(cache.get(userId) ?? DEFAULT);
  cache.set(userId, next);
  listeners.forEach((listener) => listener());
  const previous = writes.get(userId) ?? Promise.resolve();
  const write = previous.catch(() => undefined).then(() => AsyncStorage.setItem(storageKey(userId), JSON.stringify(next)));
  writes.set(userId, write);
  try { await write; } finally { if (writes.get(userId) === write) writes.delete(userId); }
}

export function useOrderMemory() {
  const [userId, setUserId] = useState<string | null>(() => lastUserId && cache.has(lastUserId) ? lastUserId : null);
  const [memory, setMemory] = useState<OrderMemory>(() => (lastUserId && cache.get(lastUserId)) || DEFAULT);
  useEffect(() => {
    let active = true;
    void getSessionUser().then(async ({ data }) => {
      if (!data.user) return;
      const next = await read(data.user.id);
      // Skip identical updates so an already-seeded queue does not re-render (or re-lay out) on mount.
      if (active) { setUserId(data.user.id); setMemory((current) => current.view === next.view && current.pins === next.pins ? current : next); }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!userId) return;
    const refresh = () => setMemory(cache.get(userId) ?? DEFAULT);
    listeners.add(refresh);
    refresh();
    return () => { listeners.delete(refresh); };
  }, [userId]);
  const setView = useCallback(async (view: OrdersView) => {
    if (userId) await change(userId, (current) => ({ ...current, view }));
  }, [userId]);
  const togglePin = useCallback(async (key: string) => {
    if (userId) await change(userId, (current) => ({ ...current, pins: current.pins.includes(key)
      ? current.pins.filter((item) => item !== key) : [key, ...current.pins].slice(0, 64) }));
  }, [userId]);
  return { ...memory, setView, togglePin, ready: Boolean(userId) };
}

export const BASE_PRIORITY = ['bourbon', 'scotch', 'whiskey', 'brandy', 'dark-rum', 'white-rum', 'spiced-rum'];
export const MIXER_PRIORITY = ['coke', 'diet-coke', 'ginger-ale', 'lemonade', 'still-water', 'sparkling-water', 'soda-water', 'tonic-water'];

export function sortOrderOptions<T>(items: T[], keyOf: (item: T) => string, pins: string[], priority: string[]) {
  const rank = (key: string) => {
    const pinned = pins.indexOf(key);
    if (pinned >= 0) return pinned - 64;
    const preferred = priority.indexOf(key);
    return preferred >= 0 ? preferred : 1000;
  };
  return items.map((item, index) => ({ item, index })).sort((a, b) => rank(keyOf(a.item)) - rank(keyOf(b.item)) || a.index - b.index).map(({ item }) => item);
}
