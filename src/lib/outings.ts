import { supabase } from "./supabase";
import { withTimeout } from "./network";
import type { DrinkEvent } from "./events";
export type OutingTab = "overview" | "location" | "chat" | "photos";
export type OutingPerson = {
  id: string;
  user_id: string | null;
  name: string;
  avatar_url: string | null;
  role: string;
  response: "yes" | "maybe" | "no";
};
export type OutingDetails = {
  event_id: string;
  description: string;
  place_name: string;
  latitude: number | null;
  longitude: number | null;
  updated_at: string;
};
export type OutingItem = {
  id: string;
  kind: "bring" | "shopping";
  name: string;
  quantity: string;
  cost: number | null;
  done: boolean;
  claimed_by: string | null;
  created_by: string;
};
export type OutingMessage = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  client_key: string;
  photo_id?: string | null;
  photo_width?: number | null;
  photo_height?: number | null;
  photo_url?: string;
  local_status?: "sending" | "failed";
};
export type OutingChatState = {
  reactions: {
    message_id: string;
    emoji: string;
    count: number;
    mine: boolean;
  }[];
  receipts: { message_id: string; user_ids: string[] }[];
};
const photoUrls = new Map<string, { url: string; expires: number }>();
export type OutingLocation = {
  user_id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  recorded_at: string;
  expires_at: string;
  eta_seconds: number | null;
  eta_recorded_at: string | null;
  travel_mode: TravelMode;
  meeting_version: string | null;
};
export type TravelMode = "driving" | "walking" | "cycling";
export type OutingSnapshot = {
  event: DrinkEvent;
  details: OutingDetails;
  user_id: string;
  can_manage: boolean;
  people: OutingPerson[];
  items: OutingItem[];
  stats: {
    messages: number;
    unread_messages?: number;
    photos: number;
    items_done: number;
    items_total: number;
    shopping_total: number;
  };
};
function client() {
  if (!supabase) throw new Error("Outings are unavailable.");
  return supabase;
}
export async function getEventDivision(eventId: string) {
  const { data, error } = await withTimeout(
    client().from("events").select("event_type").eq("id", eventId).single(),
  );
  if (error) throw error;
  return data.event_type === "outings"
    ? ("outings" as const)
    : ("drinks" as const);
}
export async function getOuting(eventId: string): Promise<OutingSnapshot> {
  const { data, error } = await withTimeout(
    client().rpc("outing_snapshot", { target_event_id: eventId }),
  );
  if (error) throw error;
  if (!data?.event || !Array.isArray(data.people))
    throw new Error("Outing could not be loaded.");
  return data;
}
export async function updateOuting(
  eventId: string,
  operation: string,
  payload: Record<string, unknown> = {},
  key?: string,
): Promise<{ id?: string }> {
  const { data, error } = await withTimeout(
    client().rpc("update_outing", {
      target_event_id: eventId,
      operation,
      payload,
      action_key: key ?? null,
    }),
  );
  if (error) throw error;
  return data ?? {};
}
export async function getOutingMessages(
  eventId: string,
  before?: { created_at: string; id: string },
): Promise<OutingMessage[]> {
  let query = client()
    .from("outing_messages")
    .select(
      "id,sender_id,body,created_at,client_key,photo_id,photo_width,photo_height,photo:event_photos!outing_messages_photo_id_fkey(storage_path)",
    )
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(50);
  if (before) {
    if (
      !/^[a-f0-9-]{36}$/i.test(before.id) ||
      !/^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(before.created_at) ||
      !Number.isFinite(Date.parse(before.created_at))
    )
      throw new Error("Invalid chat cursor.");
    query = query.or(
      `created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`,
    );
  }
  const { data, error } = await withTimeout(query);
  if (error) throw error;
  const rows = (data ?? []) as unknown as (OutingMessage & {
    photo: { storage_path: string } | null;
  })[];
  const paths = [
    ...new Set(
      rows
        .map((row) => row.photo?.storage_path)
        .filter((path): path is string => !!path),
    ),
  ];
  const missing = paths.filter(
    (path) => (photoUrls.get(path)?.expires ?? 0) < Date.now(),
  );
  if (missing.length) {
    const { data: signed } = await withTimeout(
      client().storage.from("event-photos").createSignedUrls(missing, 900),
    ).catch(() => ({ data: null }));
    for (const photo of signed ?? [])
      if (photo.path && photo.signedUrl) {
        photoUrls.set(photo.path, {
          url: photo.signedUrl,
          expires: Date.now() + 720_000,
        });
      }
    while (photoUrls.size > 500)
      photoUrls.delete(photoUrls.keys().next().value!);
  }
  return rows.map(({ photo, ...row }) => ({
    ...row,
    photo_url: photo ? photoUrls.get(photo.storage_path)?.url : undefined,
  }));
}
export async function getOutingChatState(
  eventId: string,
  messageIds: string[],
): Promise<OutingChatState> {
  if (!messageIds.length) return { reactions: [], receipts: [] };
  const { data, error } = await withTimeout(
    client().rpc("outing_chat_state", {
      target_event_id: eventId,
      message_ids: [...new Set(messageIds)].slice(0, 100),
    }),
  );
  if (error) throw error;
  return { reactions: data?.reactions ?? [], receipts: data?.receipts ?? [] };
}
export async function getOutingLocations(
  eventId: string,
): Promise<OutingLocation[]> {
  const { data, error } = await withTimeout(
    client()
      .from("outing_locations")
      .select(
        "user_id,latitude,longitude,accuracy,recorded_at,expires_at,eta_seconds,eta_recorded_at,travel_mode,meeting_version",
      )
      .eq("event_id", eventId)
      .gt("expires_at", new Date().toISOString()),
  );
  if (error) throw error;
  return data ?? [];
}
export function locationIsFresh(location: OutingLocation, now = Date.now()) {
  return (
    Date.parse(location.expires_at) > now &&
    now - Date.parse(location.recorded_at) <= 180_000
  );
}
export function outingArrival(
  location: OutingLocation | undefined,
  meetingVersion: string,
  now = Date.now(),
): Date | null {
  if (
    !location ||
    !locationIsFresh(location, now) ||
    location.meeting_version !== meetingVersion ||
    location.eta_seconds === null ||
    !location.eta_recorded_at
  )
    return null;
  const measured = Date.parse(location.eta_recorded_at);
  return Number.isFinite(measured) &&
    now - measured <= 180_000 &&
    measured <= now + 60_000
    ? new Date(measured + location.eta_seconds * 1000)
    : null;
}
export function coordinatesValid(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}
export function distanceMetres(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const rad = Math.PI / 180;
  const x =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return (
    6371000 *
    2 *
    Math.atan2(Math.sqrt(Math.min(1, x)), Math.sqrt(Math.max(0, 1 - x)))
  );
}
