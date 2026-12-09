import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RootStackParamList } from '../navigation/types';
import { PAGER, isSidePage } from './homeSwipe';
import { getActivePanel, getPanelParams } from './pagerStrip';
import { cachedMarketEnabled } from './marketSwitch';

/**
 * Reopening the app where you left it: the pages above Home (Mix, Moments, a recipe, the price market, a profile…)
 * are remembered per account and rebuilt at launch, so a closed app comes back on the same page, not Home.
 * Events keep their own resume (eventResume), which rechecks access first and wins over this.
 */
type Name = keyof RootStackParamList;
export type ResumeRoute = { name: Name; params?: Record<string, string | boolean> };
type Kind = 'string' | 'boolean';

/** The pages that are safe to reopen, and the params worth keeping (one-off triggers such as refresh keys are dropped). */
const PAGES: Partial<Record<Name, { keep?: Record<string, Kind>; required?: string[] }>> = {
  MyBar: {},
  Moments: { keep: { mode: 'string' } },
  Cocktail: { keep: { key: 'string' }, required: ['key'] },
  Recipes: { keep: { craving: 'string', saved: 'boolean', ready: 'boolean', query: 'string', using: 'string', category: 'string' } },
  BarShelf: {},
  Shopping: {},
  PriceMarket: {},
  PriceHistory: { keep: { productId: 'string' }, required: ['productId'] },
  Profile: { keep: { profileId: 'string' } },
  Friends: { keep: { profileId: 'string', displayName: 'string' }, required: ['profileId', 'displayName'] },
  Settings: {},
  Guide: {},
  Platinum: {},
  Leaderboard: {},
  EventHistory: {},
};
const MAX_DEPTH = 8;
const storageKey = (userId: string) => `drink2:page-resume:${userId}`;
const lastSaved = new Map<string, string>();

function clean(route: { name: string; params?: object }): ResumeRoute | null {
  const page = PAGES[route.name as Name];
  if (!page) return null;
  const source = (route.params ?? {}) as Record<string, unknown>;
  const params: Record<string, string | boolean> = {};
  for (const [field, kind] of Object.entries(page.keep ?? {})) {
    const value = source[field];
    if (typeof value === kind && (kind !== 'string' || ((value as string).length > 0 && (value as string).length <= 300))) params[field] = value as string | boolean;
  }
  if (page.required?.some((field) => !(field in params))) return null;
  return Object.keys(params).length ? { name: route.name as Name, params } : { name: route.name as Name };
}

/**
 * The pages above Home in a navigation state, bottom to top. Stops at the first page that isn't worth reopening
 * (a camera, a sheet, an event), so what comes back is always a stack that made sense.
 */
export function resumableRoutes(state: { index: number; routes: readonly { name: string; params?: object }[] }): ResumeRoute[] {
  const home = state.routes.findIndex((route) => route.name === 'Home');
  if (home < 0) return [];
  const routes: ResumeRoute[] = [];
  for (const route of state.routes.slice(home + 1, state.index + 1)) {
    const page = clean(route);
    if (!page) break;
    routes.push(page);
  }
  // Mix and Moments straight on Home: only the top one of the pair is actually showing (the other is off screen).
  while (routes.length > 1 && isSidePage(routes[0].name) && isSidePage(routes[1].name)) routes.shift();
  return routes.slice(0, MAX_DEPTH);
}

export async function savePageResume(userId: string, routes: ResumeRoute[]) {
  const value = routes.length ? JSON.stringify(routes) : '';
  if (lastSaved.get(userId) === value) return;
  lastSaved.set(userId, value);
  try {
    if (value) await AsyncStorage.setItem(storageKey(userId), value);
    else await AsyncStorage.removeItem(storageKey(userId));
  } catch { lastSaved.delete(userId); }
}

/**
 * The pages to reopen at launch. Read once and cleared: the app saves them again as soon as navigation is up, so a
 * page that fails while opening is not reopened on the next launch (no crash loop).
 */
export async function takePageResume(userId: string): Promise<ResumeRoute[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const [, market] = await Promise.all([AsyncStorage.removeItem(storageKey(userId)).catch(() => undefined), cachedMarketEnabled()]);
    lastSaved.delete(userId);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const routes = parsed.flatMap((route) => {
      if (!route || typeof route !== 'object' || typeof (route as { name?: unknown }).name !== 'string') return [];
      const page = clean(route as { name: string; params?: object });
      // A paused price market is never reopened.
      if (page && !market && (page.name === 'PriceMarket' || page.name === 'PriceHistory')) return [];
      return page ? [page] : [];
    });
    return resumableRoutes({ index: routes.length, routes: [{ name: 'Home' }, ...routes] });
  } catch { return []; }
}

/**
 * Android: Mix and Moments are panels of the Home strip, not routes, so the one showing is added in front of the
 * pages above Home (as it would have been the first route above Home before).
 */
export function withStripPanel(routes: ResumeRoute[]): ResumeRoute[] {
  const panel = PAGER ? getActivePanel() : 'Home';
  if (panel === 'Home') return routes;
  const page = clean({ name: panel, params: getPanelParams(panel) });
  return page ? [page, ...routes].slice(0, MAX_DEPTH) : routes;
}
