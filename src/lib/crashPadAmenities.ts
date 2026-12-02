import { useCallback, useMemo, useRef, useState } from 'react';
import type { Ionicons } from '@expo/vector-icons';

import { useLiveRows } from './liveRows';
import { withTimeout } from './network';
import { supabase } from './supabase';

/** A guest asking the host for something (public.crash_pad_amenity_requests). */
export type AmenityStatus = 'requested' | 'on_the_way' | 'delivered' | 'cancelled';
export type AmenityRequest = {
  id: string;
  event_id: string;
  guest_id: string;
  items: string[];
  note: string | null;
  status: AmenityStatus;
  created_at: string;
  updated_at: string;
  on_the_way_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
};

type IconName = keyof typeof Ionicons.glyphMap;
export type AmenityChoice = { label: string; icon: IconName; provided: boolean };

/**
 * The menu guests pick from. `essential` links a choice to the host's "Provided" checklist
 * (lib/crashPad ESSENTIALS) so the things the host has on hand come first. Choices marked
 * `onlyIfProvided` appear only when the host listed them.
 */
const MENU: Array<{ label: string; icon: IconName; essential?: string; onlyIfProvided?: boolean }> = [
  { label: 'Towel', icon: 'water-outline', essential: 'towels' },
  { label: 'Toothbrush', icon: 'brush-outline', essential: 'toothbrush' },
  { label: 'Phone charger', icon: 'battery-charging-outline', essential: 'charger' },
  { label: 'Extra blanket', icon: 'bed-outline', essential: 'blankets' },
  { label: 'Pillow', icon: 'cloud-outline', essential: 'blankets' },
  { label: 'Water', icon: 'beaker-outline', essential: 'water' },
  { label: 'Toiletries', icon: 'sparkles-outline', essential: 'shower' },
  // Always on the menu; marked as provided when the host ticked "Painkillers".
  { label: 'Panadol', icon: 'medkit-outline', essential: 'painkillers' },
  { label: 'Hair dryer', icon: 'flash-outline', essential: 'hairdryer', onlyIfProvided: true },
  { label: 'Something to sleep in', icon: 'shirt-outline', essential: 'pjs', onlyIfProvided: true },
  { label: 'Earplugs', icon: 'moon-outline', essential: 'earplugs', onlyIfProvided: true },
];

/** Host-provided things first, then the rest; the host's own custom essentials are offered too. */
export function amenityChoices(essentials: readonly string[], knownKeys: readonly string[]): AmenityChoice[] {
  const has = new Set(essentials);
  const menu = MENU.filter((item) => !item.onlyIfProvided || (item.essential && has.has(item.essential)))
    .map((item) => ({ label: item.label, icon: item.icon, provided: Boolean(item.essential && has.has(item.essential)) }));
  const custom = essentials.filter((key) => !knownKeys.includes(key) && key.trim().length > 0 && key.trim().length <= 60)
    .filter((key) => !menu.some((item) => item.label.toLowerCase() === key.trim().toLowerCase()))
    .map((key) => ({ label: key.trim(), icon: 'checkmark-outline' as IconName, provided: true }));
  return [...menu.filter((item) => item.provided), ...custom, ...menu.filter((item) => !item.provided)];
}

export function amenityIcon(label: string): IconName {
  if (label.toLowerCase() === 'painkillers') return 'medkit-outline'; // Requests sent before Panadol replaced it.
  return MENU.find((item) => item.label.toLowerCase() === label.toLowerCase())?.icon ?? 'gift-outline';
}

export const AMENITY_STEPS: Array<{ status: Exclude<AmenityStatus, 'cancelled'>; label: string }> = [
  { status: 'requested', label: 'Requested' },
  { status: 'on_the_way', label: 'On the way' },
  { status: 'delivered', label: 'Delivered' },
];

export const isOpenRequest = (request: AmenityRequest) => request.status === 'requested' || request.status === 'on_the_way';

/** "Towel, Pillow" / "Towel, Pillow +2" / the note when nothing was picked. */
export function amenitySummary(request: Pick<AmenityRequest, 'items' | 'note'>) {
  if (!request.items.length) return request.note?.trim() || 'Something';
  if (request.items.length <= 3) return request.items.join(', ');
  return `${request.items.slice(0, 2).join(', ')} +${request.items.length - 2}`;
}

export function shortAgo(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const COLUMNS = 'id,event_id,guest_id,items,note,status,created_at,updated_at,on_the_way_at,delivered_at,cancelled_at';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

/** RLS returns a guest's own requests, or every request for the host. Newest first. */
export async function listAmenityRequests(eventId: string) {
  const { data, error } = await withTimeout(requireClient().from('crash_pad_amenity_requests').select(COLUMNS).eq('event_id', eventId).order('created_at', { ascending: false }).limit(100));
  if (error) throw error;
  return (data ?? []) as AmenityRequest[];
}

/** `id` is generated by the caller so a retried send never creates a duplicate request. */
export async function requestAmenities(input: { id: string; eventId: string; guestId: string; items: string[]; note: string }) {
  const items = [...new Set(input.items.map((item) => item.trim()).filter(Boolean))].slice(0, 12).map((item) => item.slice(0, 60));
  const note = input.note.trim().slice(0, 280) || null;
  if (!items.length && !note) throw new Error('Pick something or add a note.');
  const { data, error } = await withTimeout(requireClient().from('crash_pad_amenity_requests')
    .upsert({ id: input.id, event_id: input.eventId, guest_id: input.guestId, items, note }, { onConflict: 'id', ignoreDuplicates: true })
    .select(COLUMNS));
  if (error) throw error;
  return ((data ?? []) as AmenityRequest[])[0] ?? null;
}

export async function setAmenityStatus(requestId: string, status: Exclude<AmenityStatus, 'requested'>) {
  const { data, error } = await withTimeout(requireClient().rpc('set_crash_pad_amenity_status', { target_request: requestId, next_status: status }));
  if (error) throw error;
  return data as AmenityRequest;
}

/** Live list of amenity requests for one Crash Pad, with optimistic local patches. */
export function useAmenityRequests(eventId: string, enabled: boolean) {
  const [requests, setRequests] = useState<AmenityRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const serial = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++serial.current;
    try {
      const next = await listAmenityRequests(eventId);
      if (request === serial.current) { setRequests(next); setFailed(false); }
    } catch { if (request === serial.current) { setFailed(true); setRequests((current) => current ?? []); } }
  }, [eventId]);
  const watches = useMemo(() => enabled ? [{ table: 'crash_pad_amenity_requests', filter: `event_id=eq.${eventId}` }] : [], [enabled, eventId]);
  useLiveRows(`crash-pad-amenities-${eventId}`, watches, refresh);
  const patch = useCallback((id: string, change: Partial<AmenityRequest>) => {
    serial.current++; // A slower in-flight fetch must not overwrite the optimistic row.
    setRequests((current) => current?.map((row) => row.id === id ? { ...row, ...change } : row) ?? current);
  }, []);
  const upsert = useCallback((row: AmenityRequest) => {
    serial.current++;
    setRequests((current) => [row, ...(current ?? []).filter((item) => item.id !== row.id)]);
  }, []);
  return { requests, failed, refresh, patch, upsert };
}
