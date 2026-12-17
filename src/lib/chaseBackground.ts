import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { chaseAction } from './chaseApi';
import { metresOutside, OUT_GRACE_SECONDS, zoneAt, type ChaseBoundary, type ZonePath, type ZoneSpeed, type ZoneStyle } from './chase';
import { showChaseAlert } from './notifications';

/**
 * Location for a running chase while the phone is locked or drink2 is behind another app.
 *
 * It runs as a user-started service: begun from the chase screen, with Android's ongoing notification and iOS's
 * location indicator showing, and stopped the moment the chase is over for this player. That needs only the
 * "while using the app" permission, never "always".
 */
const TASK = 'drink2-chase-location', KEY = 'drink2:chase-tracking';
// Loaded with care: a build from before background tracking has no task manager, and must still start.
let TaskManager: typeof import('expo-task-manager') | null = null;
try { TaskManager = require('expo-task-manager') as typeof import('expo-task-manager'); } catch { /* The chase screen still reports while it is open. */ }
export type ChaseTracking = { eventId: string; roomId: string; endsAt: number; boundary: ChaseBoundary | null; robber: boolean; /** Set when the boundary is a closing zone. */ huntAt?: number; zone?: boolean; path?: ZonePath | null; speed?: ZoneSpeed; style?: ZoneStyle };

let tracking: ChaseTracking | null | undefined;
let screenReporting = false, sentAt = 0, warned = false;

async function load() {
  if (tracking !== undefined) return tracking;
  try { const saved = await AsyncStorage.getItem(KEY); tracking = saved ? JSON.parse(saved) as ChaseTracking : null; } catch { tracking = null; }
  return tracking;
}

/** While the open chase screen is reporting and warning for itself, the task only keeps the service alive. */
export function setChaseScreenReporting(on: boolean) { screenReporting = on; }

async function onLocations(locations: Location.LocationObject[]) {
  const current = await load(), newest = locations[locations.length - 1];
  // Fixes can arrive in a batch: of the ones from the last few seconds, the tightest is the one to trust.
  const last = newest ? locations.filter(l => newest.timestamp - l.timestamp <= 5000).reduce((best, l) => (l.coords.accuracy ?? 1e9) < (best.coords.accuracy ?? 1e9) ? l : best, newest) : undefined;
  if (!current || Date.now() > current.endsAt + 30000) { await stopChaseTracking(); return; }
  if (!last) return;
  const fix = { lat: last.coords.latitude, lng: last.coords.longitude, accuracy: last.coords.accuracy ?? null };
  if (screenReporting && AppState.currentState === 'active') return;
  const line = current.boundary && current.zone && current.huntAt ? zoneAt(current.boundary, current.huntAt, current.endsAt, Date.now(), current.path, current.speed, current.style).current : current.boundary;
  const out = current.robber && !!line && metresOutside(line, fix) > 0;
  if (!out) warned = false;
  else if (!warned) { warned = true; void showChaseAlert('Out of bounds', `Get back inside the boundary within ${OUT_GRACE_SECONDS} seconds or you’re caught.`, current.eventId).catch(() => undefined); }
  // Out of bounds, the server is told every few seconds so the 20 seconds are counted from the right moment.
  if (Date.now() - sentAt < (out ? 3000 : 5000)) return;
  sentAt = Date.now();
  try {
    const room = (await chaseAction(current.eventId, 'report', { id: current.roomId, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy })).room;
    if (!room || room.id !== current.roomId || room.phase !== 'live' || (room.role !== 'robber' && room.role !== 'cop')) await stopChaseTracking();
    else if ((room.role === 'robber') !== current.robber) await save({ ...current, robber: room.role === 'robber' });
  } catch { sentAt = 0; }
}

try {
  TaskManager?.defineTask<{ locations?: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
    if (error || !data?.locations) return;
    try { await onLocations(data.locations); } catch { /* The next fix tries again. */ }
  });
} catch { /* No task support on this host (Expo Go, web): the chase screen still reports while it is open. */ }

async function save(next: ChaseTracking) {
  tracking = next;
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

/** Call with the app in the foreground. Resolves false when this build or phone cannot track in the background. */
export async function startChaseTracking(next: ChaseTracking) {
  await save(next);
  if (!TaskManager) return false;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) return true;
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 0, deferredUpdatesInterval: 0, deferredUpdatesDistance: 0,
      pausesUpdatesAutomatically: false, activityType: Location.ActivityType.Fitness, showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: 'Cops & Robbers is running', notificationBody: 'drink2 is sharing your location with this chase until it ends.', notificationColor: '#11110F', killServiceOnDestroy: true },
    });
    return true;
  } catch { return false; }
}

export async function stopChaseTracking() {
  tracking = null; warned = false; sentAt = 0;
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
  try { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); } catch { /* Nothing was running. */ }
}

// A chase that ended while drink2 was closed must not leave anything behind.
void load().then(saved => { if (saved && Date.now() > saved.endsAt + 30000) void stopChaseTracking(); });
