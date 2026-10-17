import { supabase } from './supabase';
import { withTimeout } from './network';

export function localTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}
function zonedParts(epoch: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(epoch));
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
}
export function newYearMidnight(year: number, timeZone: string) {
  const target = Date.UTC(year, 0, 1);
  let guess = target;
  // Resolve the event's offset at the target date, including summer time and fractional offsets.
  for (let step = 0; step < 4; step++) {
    const p = zonedParts(guess, timeZone);
    const delta = target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    guess += delta;
    if (!delta) break;
  }
  return guess;
}
export function newYearMoment(now: number, timeZone: string) {
  const p = zonedParts(now, timeZone);
  const year = p.month === 1 && p.day === 1 ? p.year : p.year + 1;
  const midnight = newYearMidnight(year, timeZone);
  const elapsed = now - midnight;
  return { year, midnight, celebrate: elapsed >= 0 && elapsed < 15 * 60_000, nextCheckMs: elapsed < 0 ? Math.min(60_000, Math.max(1, -elapsed)) : 60_000 };
}
export type EventClock = { event_id: string; event_title: string; time_zone: string; starts_at: string; server_time: string; celebration_at: string; celebration_year: number };
export function eventNewYearMoment(clock: EventClock, now: number) {
  const midnight = Date.parse(clock.celebration_at);
  const elapsed = now - midnight;
  return { year: clock.celebration_year, midnight, celebrate: elapsed >= 0 && elapsed < 15 * 60_000, nextCheckMs: elapsed < 0 ? Math.min(60_000, Math.max(1, -elapsed)) : 60_000 };
}
export async function getEventClock(eventId: string | null): Promise<EventClock | null> {
  if (!supabase) return null;
  const { data, error } = await withTimeout(supabase.rpc('get_event_clock', { target_event_id: eventId }), 7_000);
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  if (typeof row.event_id !== 'string' || typeof row.time_zone !== 'string' || !Number.isFinite(Date.parse(row.server_time)) || !Number.isFinite(Date.parse(row.starts_at))) throw new Error('Event clock unavailable.');
  if (!Number.isFinite(Date.parse(row.celebration_at)) || !Number.isInteger(row.celebration_year)) throw new Error('Event midnight unavailable.');
  return row as EventClock;
}
