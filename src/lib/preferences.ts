import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';

export const DEFAULT_PREFERENCES = {
  push_enabled: true, new_orders: true, drink_ready: true, order_nudges: true, price_drops: true,
  friend_requests: true, bartender_invites: true, event_ended: true, important_activity: true, moment_posts: true, moment_reactions: true, notification_sound: true, sound_effects: false,
  runner_mode: false, private_events: false, confirm_orders: false, quiet_entrances: false,
};
export type NotificationPreferences = typeof DEFAULT_PREFERENCES;
let current: NotificationPreferences = { ...DEFAULT_PREFERENCES };
let currentUserId: string | null = null;
let revision = 0;

function parsePreferences(value: Record<string, unknown> | null): NotificationPreferences {
  return Object.fromEntries(Object.entries(DEFAULT_PREFERENCES).map(([key, fallback]) => [key, typeof value?.[key] === 'boolean' ? value[key] : fallback])) as NotificationPreferences;
}

export function resetPreferences(userId: string | null) {
  revision += 1;
  currentUserId = userId;
  current = { ...DEFAULT_PREFERENCES };
}
export function getPreferences() { return current; }

export async function loadPreferences() {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data } = await getSessionUser();
  const userId = data.user?.id;
  if (!userId) throw new Error('Please sign in again.');
  if (currentUserId !== userId) resetPreferences(userId);
  const requestRevision = revision;
  try {
    const cached = await AsyncStorage.getItem(`drink2-preferences:${userId}`);
    if (cached && currentUserId === userId && revision === requestRevision) current = parsePreferences(JSON.parse(cached));
  } catch { /* A corrupt device cache must not block server preferences. */ }
  const { data: row, error } = await withTimeout(supabase.from('notification_preferences').select('*').eq('user_id', userId).maybeSingle());
  if (error) throw error;
  const preferences = parsePreferences(row);
  if (currentUserId === userId && revision === requestRevision) {
    current = preferences;
    void AsyncStorage.setItem(`drink2-preferences:${userId}`, JSON.stringify(preferences)).catch(() => undefined);
  }
  return currentUserId === userId ? current : preferences;
}

export async function savePreferences(preferences: NotificationPreferences) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data } = await getSessionUser();
  if (!data.user) throw new Error('Please sign in again.');
  const clean = parsePreferences(preferences);
  const { error } = await withTimeout(supabase.from('notification_preferences').upsert({ user_id: data.user.id, ...clean, updated_at: new Date().toISOString() }));
  if (error) throw error;
  if (currentUserId === data.user.id) { revision += 1; current = clean; }
  void AsyncStorage.setItem(`drink2-preferences:${data.user.id}`, JSON.stringify(clean)).catch(() => undefined);
}

export function notificationEnabled(kind: unknown) {
  if (!current.push_enabled) return false;
  switch (kind) {
    case 'app-update': return true;
    case 'chase-alert': return true;
    case 'referral': return true;
    case 'price-drop': return current.price_drops;
    case 'moment-post': return current.moment_posts;
    case 'moment-reaction': return current.moment_reactions;
    case 'moment-comment': return current.moment_reactions;
    case 'new-order': return current.new_orders;
    case 'drink-ready': return current.drink_ready;
    case 'nudge': return current.order_nudges;
    // Keep the existing invitation preference so older installs retain their opt-out.
    case 'event-invite':
    case 'bartender-invite': return current.bartender_invites;
    case 'event-ended': return current.event_ended;
    case 'event-access':
    case 'event-update':
    case 'order-cancelled':
    case 'stay-room':
    case 'stay-announcement':
    case 'stay-amenity-request':
    case 'stay-amenity-on-the-way':
    case 'stay-amenity-delivered': return current.important_activity;
    case 'stock-empty':
    case 'limited-drink':
    case 'bartender-round':
    case 'pace-warning':
    case 'safe-ride': return current.important_activity;
    default: return false;
  }
}
