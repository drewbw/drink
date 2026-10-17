import { supabase } from './supabase';
import { withTimeout } from './network';

export type EventFunStats = {
  total_served: number; sugar_grams: number | null; sugar_unknown: number;
  volume_ml: number; cup_stack_metres: number; bathtub_count: number;
};
export async function getEventFunStats(eventId: string): Promise<EventFunStats> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_event_fun_stats', { target_event_id: eventId }));
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Event statistics are unavailable.');
  const number = (key: string) => {
    const value = Number(row[key]);
    if (row[key] == null || !Number.isFinite(value) || value < 0) throw new Error('Event statistics could not be read.');
    return value;
  };
  return {
    total_served: number('total_served'), sugar_grams: row.sugar_grams == null ? null : number('sugar_grams'),
    sugar_unknown: number('sugar_unknown'), volume_ml: number('volume_ml'),
    cup_stack_metres: number('cup_stack_metres'), bathtub_count: number('bathtub_count'),
  };
}

export function statNumber(value: number, decimals = 1) {
  return value.toLocaleString(undefined, { maximumFractionDigits: decimals });
}
