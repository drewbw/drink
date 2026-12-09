import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMyEventAccess } from './eventAccess';
import { getEvent } from './events';
import { isKnownCrashPad, rememberCrashPad } from './crashPadIds';
import type { RootStackParamList } from '../navigation/types';

type Resume = RootStackParamList['EventDetails'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tabs = new Set(['overview', 'orders', 'gallery', 'top', 'stock']);
const writes = new Map<string, Promise<void>>();
// What storage already holds, so staying on the same event (or on Home) writes nothing on each route change.
const lastSaved = new Map<string, string>();
const key = (userId: string) => `drink2:open-event:${userId}`;

/**
 * Serialize writes so a slow event save cannot overwrite a later Home/leave action. A Stayover is
 * never "the event you were in": it has its own Home card, so the party stays the resume target.
 */
export function saveEventResume(userId: string, value: { eventId: string; openTab?: unknown } | null) {
  if (value && isKnownCrashPad(value.eventId)) return writes.get(userId) ?? Promise.resolve();
  const clean = value ? { eventId: value.eventId, ...(typeof value.openTab === 'string' && tabs.has(value.openTab) ? { openTab: value.openTab } : {}) } : null;
  const next = clean ? JSON.stringify(clean) : '';
  if (lastSaved.get(userId) === next) return writes.get(userId) ?? Promise.resolve();
  lastSaved.set(userId, next);
  const previous = writes.get(userId) ?? Promise.resolve();
  const write = previous.catch(() => undefined).then(() => clean
    ? AsyncStorage.setItem(key(userId), next)
    : AsyncStorage.removeItem(key(userId)));
  // A failed write is not remembered, so the same value is tried again next time.
  void write.catch(() => { if (lastSaved.get(userId) === next) lastSaved.delete(userId); });
  writes.set(userId, write);
  void write.finally(() => { if (writes.get(userId) === write) writes.delete(userId); }).catch(() => undefined);
  return write;
}

export async function readEventResume(userId: string): Promise<Resume | null> {
  await writes.get(userId)?.catch(() => undefined);
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const value = raw ? JSON.parse(raw) : null;
    if (!value || typeof value.eventId !== 'string' || !uuid.test(value.eventId)) return null;
    return { eventId: value.eventId, ...(tabs.has(value.openTab) ? { openTab: value.openTab as Resume['openTab'] } : {}) };
  } catch { return null; }
}

/** Access is rechecked; a stale device record never grants membership. */
export async function eventResumeDestination(value: Resume) {
  const access = await getMyEventAccess(value.eventId);
  if (!access.role || access.removed) return null;
  const { event } = await getEvent(value.eventId);
  if (event.status === 'cancelled') return null;
  if (event.event_type === 'crash_pad') { rememberCrashPad(value.eventId); return null; }
  return event.status === 'completed'
    ? { name: 'EventWrapped' as const, params: { eventId: value.eventId } }
    : { name: 'EventDetails' as const, params: { ...value, ...(access.role === 'guest' && value.openTab === 'stock' ? { openTab: 'overview' as const } : {}) } };
}
