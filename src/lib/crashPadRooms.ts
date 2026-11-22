import type { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { withTimeout } from './network';
import { getSessionUser, supabase } from './supabase';

/** Rooms live on the host's account and are reused across Stayovers (public.host_rooms). */
export type BedKind = 'king' | 'queen' | 'double' | 'single' | 'bunk' | 'sofa' | 'air' | 'cot' | 'floor';
export type Bed = { kind: BedKind; count: number };

export type HostRoom = {
  id: string;
  owner_id: string;
  name: string;
  photo_path: string | null;
  beds: Bed[];
  sleeps: number;
  location: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  /** Short-lived signed URL; null when there's no photo or the viewer can't open it. */
  photo_url?: string | null;
};

export type RoomDraft = { name: string; beds: Bed[]; sleeps: number; location: string; notes: string };

export type Household = { id: string; event_id: string; name: string; extra_people: number; room_id: string | null; created_by: string | null; created_at: string };
export type StayGuest = { event_id: string; profile_id: string; household_id: string | null; room_id: string | null };

/** Everything about who sleeps where in one Stayover. `rooms` are the offered rooms, in order. */
export type CrashPadStay = { rooms: HostRoom[]; households: Household[]; guests: StayGuest[] };
export const EMPTY_STAY: CrashPadStay = { rooms: [], households: [], guests: [] };

export const BED_TYPES: Array<{ kind: BedKind; label: string; plural: string; sleeps: number; icon: keyof typeof Ionicons.glyphMap }> = [
  { kind: 'king', label: 'King', plural: 'Kings', sleeps: 2, icon: 'bed' },
  { kind: 'queen', label: 'Queen', plural: 'Queens', sleeps: 2, icon: 'bed' },
  { kind: 'double', label: 'Double', plural: 'Doubles', sleeps: 2, icon: 'bed-outline' },
  { kind: 'single', label: 'Single', plural: 'Singles', sleeps: 1, icon: 'bed-outline' },
  { kind: 'bunk', label: 'Bunk bed', plural: 'Bunk beds', sleeps: 2, icon: 'layers-outline' },
  { kind: 'sofa', label: 'Sofa bed', plural: 'Sofa beds', sleeps: 2, icon: 'tv-outline' },
  { kind: 'air', label: 'Air mattress', plural: 'Air mattresses', sleeps: 2, icon: 'cloud-outline' },
  { kind: 'cot', label: 'Cot', plural: 'Cots', sleeps: 1, icon: 'happy-outline' },
  { kind: 'floor', label: 'Floor mattress', plural: 'Floor mattresses', sleeps: 1, icon: 'square-outline' },
];

const BUCKET = 'stay-rooms';
const ROOM_COLUMNS = 'id,owner_id,name,photo_path,beds,sleeps,location,notes,created_at,updated_at';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

/** "1 queen · 2 singles". */
export function bedSummary(beds: Bed[]) {
  if (!beds.length) return null;
  return beds.map((bed) => {
    const type = BED_TYPES.find((item) => item.kind === bed.kind);
    if (!type) return null;
    return `${bed.count} ${(bed.count === 1 ? type.label : type.plural).toLowerCase()}`;
  }).filter(Boolean).join(' · ');
}

/** How many people the beds hold: the default for "Sleeps". */
export function bedCapacity(beds: Bed[]) {
  return beds.reduce((total, bed) => total + bed.count * (BED_TYPES.find((item) => item.kind === bed.kind)?.sleeps ?? 1), 0);
}

export const emptyRoomDraft = (): RoomDraft => ({ name: '', beds: [{ kind: 'queen', count: 1 }], sleeps: 2, location: '', notes: '' });
export const roomDraftFrom = (room: HostRoom): RoomDraft => ({ name: room.name, beds: room.beds ?? [], sleeps: room.sleeps, location: room.location ?? '', notes: room.notes ?? '' });

// Signed URLs are cached so expo-image keeps a stable key (no flicker on every refocus).
const signed = new Map<string, { url: string; until: number }>();
const SIGN_SECONDS = 60 * 60;

async function signPhotos(rooms: HostRoom[]) {
  const client = requireClient();
  const now = Date.now();
  const missing = [...new Set(rooms.flatMap((room) => {
    if (!room.photo_path) return [];
    const hit = signed.get(room.photo_path);
    return hit && hit.until > now ? [] : [room.photo_path];
  }))];
  if (missing.length) {
    try {
      const { data, error } = await withTimeout(client.storage.from(BUCKET).createSignedUrls(missing, SIGN_SECONDS));
      if (error) throw error;
      for (const item of data ?? []) if (item.path && item.signedUrl) signed.set(item.path, { url: item.signedUrl, until: now + (SIGN_SECONDS - 300) * 1000 });
    } catch {
      // A guest can only open allocated rooms' photos; sign one by one so one refusal can't hide the rest.
      await Promise.allSettled(missing.map(async (path) => {
        const { data } = await client.storage.from(BUCKET).createSignedUrl(path, SIGN_SECONDS);
        if (data?.signedUrl) signed.set(path, { url: data.signedUrl, until: now + (SIGN_SECONDS - 300) * 1000 });
      }));
    }
  }
  return rooms.map((room) => ({ ...room, beds: Array.isArray(room.beds) ? room.beds : [], photo_url: room.photo_path ? signed.get(room.photo_path)?.url ?? null : null }));
}

/** The signed-in host's room library, oldest first. */
export async function listMyRooms() {
  const client = requireClient();
  const { data: auth } = await getSessionUser();
  if (!auth.user) throw new Error('Please sign in again.');
  const { data, error } = await withTimeout(client.from('host_rooms').select(ROOM_COLUMNS).eq('owner_id', auth.user.id).order('created_at', { ascending: true }));
  if (error) throw error;
  return signPhotos((data ?? []) as HostRoom[]);
}

const clean = (value: string) => { const next = value.trim(); return next ? next : null; };

async function preparePhoto(uri: string, width?: number, height?: number) {
  const edge = 1600;
  const context = ImageManipulator.manipulate(uri);
  try {
    const longest = Math.max(width ?? 0, height ?? 0);
    if (longest > edge && width && height) context.resize(width >= height ? { width: edge } : { height: edge });
    const image = await withTimeout(context.renderAsync(), 20_000, 'Preparing this photo took too long. Try another one.');
    try { return (await image.saveAsync({ format: SaveFormat.JPEG, compress: .82 })).uri; }
    finally { image.release(); }
  } finally { context.release(); }
}

export type RoomPhotoChange = { uri: string; width?: number; height?: number } | null | undefined;

/**
 * Creates or updates a room. `photo`: undefined keeps it, null removes it, an asset replaces it.
 * The row is written first so the photo can live at <owner>/<room>/<file>, as storage RLS requires.
 */
export async function saveRoom(roomId: string | null, draft: RoomDraft, photo: RoomPhotoChange) {
  const client = requireClient();
  const { data: auth } = await getSessionUser();
  if (!auth.user) throw new Error('Please sign in again.');
  const name = draft.name.trim();
  if (!name) throw new Error('Give the room a name, like “Guest room”.');
  const row = { name, beds: draft.beds.filter((bed) => bed.count > 0), sleeps: Math.min(30, Math.max(1, Math.round(draft.sleeps || 1))), location: clean(draft.location), notes: clean(draft.notes) };
  const query = roomId
    ? client.from('host_rooms').update(row).eq('id', roomId).select(ROOM_COLUMNS).single()
    : client.from('host_rooms').insert(row).select(ROOM_COLUMNS).single();
  const { data, error } = await withTimeout(query);
  if (error) throw error;
  let room = data as HostRoom;
  const previous = room.photo_path;

  if (photo === null && previous) {
    const { data: next, error: clearError } = await client.from('host_rooms').update({ photo_path: null }).eq('id', room.id).select(ROOM_COLUMNS).single();
    if (clearError) throw clearError;
    room = next as HostRoom;
    void client.storage.from(BUCKET).remove([previous]).catch(() => undefined);
  } else if (photo) {
    const prepared = await preparePhoto(photo.uri, photo.width, photo.height);
    const body = await new File(prepared).arrayBuffer();
    if (!body.byteLength) throw new Error('That photo is empty. Choose another one.');
    const path = `${auth.user.id}/${room.id}/${Date.now().toString(36)}.jpg`;
    const { error: uploadError } = await withTimeout(client.storage.from(BUCKET).upload(path, body, { contentType: 'image/jpeg', upsert: false }), 45_000);
    if (uploadError) throw uploadError;
    const { data: next, error: linkError } = await client.from('host_rooms').update({ photo_path: path }).eq('id', room.id).select(ROOM_COLUMNS).single();
    if (linkError) { void client.storage.from(BUCKET).remove([path]).catch(() => undefined); throw linkError; }
    room = next as HostRoom;
    if (previous) void client.storage.from(BUCKET).remove([previous]).catch(() => undefined);
  }
  return (await signPhotos([room]))[0];
}

export async function deleteRoom(room: HostRoom) {
  const client = requireClient();
  const { error } = await withTimeout(client.from('host_rooms').delete().eq('id', room.id));
  if (error) throw error;
  // Best effort: anything left in the room's folder.
  try {
    const folder = `${room.owner_id}/${room.id}`;
    const { data } = await client.storage.from(BUCKET).list(folder);
    const paths = (data ?? []).map((item) => `${folder}/${item.name}`);
    if (room.photo_path && !paths.includes(room.photo_path)) paths.push(room.photo_path);
    if (paths.length) await client.storage.from(BUCKET).remove(paths);
  } catch { /* The row is gone; a stray file is harmless and unreadable to anyone else. */ }
}

/** Offered rooms, households and allocations for one Stayover (RLS: host and members). */
export async function getCrashPadStay(eventId: string): Promise<CrashPadStay> {
  const client = requireClient();
  const [rooms, households, guests] = await withTimeout(Promise.all([
    client.from('crash_pad_rooms').select(`position,room:host_rooms(${ROOM_COLUMNS})`).eq('event_id', eventId).order('position', { ascending: true }),
    client.from('crash_pad_households').select('id,event_id,name,extra_people,room_id,created_by,created_at').eq('event_id', eventId).order('created_at', { ascending: true }),
    client.from('crash_pad_guests').select('event_id,profile_id,household_id,room_id').eq('event_id', eventId),
  ]));
  if (rooms.error) throw rooms.error;
  if (households.error) throw households.error;
  if (guests.error) throw guests.error;
  const offered = ((rooms.data ?? []) as unknown as Array<{ room: HostRoom | HostRoom[] | null }>)
    .map((row) => (Array.isArray(row.room) ? row.room[0] : row.room))
    .filter((room): room is HostRoom => Boolean(room));
  return { rooms: await signPhotos(offered), households: (households.data ?? []) as Household[], guests: (guests.data ?? []) as StayGuest[] };
}

export async function setCrashPadRooms(eventId: string, roomIds: string[]) {
  const { error } = await withTimeout(requireClient().rpc('set_crash_pad_rooms', { target_event: eventId, room_ids: roomIds }));
  if (error) throw error;
}

/** Creates (null id) or renames a household. A guest who creates one joins it. */
export async function saveHousehold(eventId: string, householdId: string | null, name: string, extraPeople: number) {
  const { data, error } = await withTimeout(requireClient().rpc('save_crash_pad_household', { target_event: eventId, target_household: householdId, household_name: name, extra_people: extraPeople }));
  if (error) throw error;
  return data as string;
}

/** Moves a guest (yourself when profileId is omitted) into a household, or out with null. */
export async function setHousehold(eventId: string, householdId: string | null, profileId?: string) {
  const { error } = await withTimeout(requireClient().rpc('set_crash_pad_household', { target_event: eventId, target_household: householdId, target_profile: profileId ?? null }));
  if (error) throw error;
}

export async function deleteHousehold(householdId: string) {
  const { error } = await withTimeout(requireClient().rpc('delete_crash_pad_household', { target_household: householdId }));
  if (error) throw error;
}

export type AllocationTarget = { householdId: string; profileId?: never } | { profileId: string; householdId?: never };

/** Host only. A null room unallocates. Allocating a household moves everyone in it. */
export async function allocateRoom(eventId: string, target: AllocationTarget, roomId: string | null) {
  const { error } = await withTimeout(requireClient().rpc('allocate_crash_pad_room', {
    target_event: eventId, target_household: target.householdId ?? null, target_profile: target.profileId ?? null, target_room: roomId,
  }));
  if (error) throw error;
}

/** People in a room: app guests allocated to it, plus the extra headcount of households sleeping there. */
export function roomOccupancy(stay: CrashPadStay, roomId: string) {
  const guests = stay.guests.filter((guest) => guest.room_id === roomId).length;
  const extras = stay.households.filter((house) => house.room_id === roomId).reduce((total, house) => total + house.extra_people, 0);
  return guests + extras;
}

/** Headcount for a household: app members plus people without the app. */
export function householdSize(stay: CrashPadStay, household: Household) {
  return stay.guests.filter((guest) => guest.household_id === household.id).length + household.extra_people;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The viewer's allocated room in each of these Stayovers (for the Home card). */
export async function getMyStayRooms(eventIds: string[], userId: string): Promise<Record<string, HostRoom>> {
  if (!eventIds.length) return {};
  const client = requireClient();
  const { data, error } = await withTimeout(client.from('crash_pad_guests').select('event_id,room_id').eq('profile_id', userId).in('event_id', eventIds).not('room_id', 'is', null));
  if (error) throw error;
  const rows = (data ?? []) as Array<{ event_id: string; room_id: string }>;
  if (!rows.length) return {};
  const { data: rooms, error: roomError } = await withTimeout(client.from('host_rooms').select(ROOM_COLUMNS).in('id', [...new Set(rows.map((row) => row.room_id))]));
  if (roomError) throw roomError;
  const signedRooms = await signPhotos((rooms ?? []) as HostRoom[]);
  return Object.fromEntries(rows.flatMap((row) => {
    const room = signedRooms.find((item) => item.id === row.room_id);
    return room ? [[row.event_id, room]] : [];
  }));
}
