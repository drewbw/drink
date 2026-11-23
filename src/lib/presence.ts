import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSessionUser, supabase } from './supabase';

/**
 * Presence ("Online" / "Last seen") for direct chats.
 *
 * - Live "Online": Supabase Realtime Presence on a private channel per person, `presence:<profileId>`.
 *   Only the owner may track on it, and only people allowed by private.can_view_presence may join it
 *   (realtime.messages policies), so strangers never see it.
 * - "Last seen": private.presence.last_seen_at, written by the touch_presence() heartbeat (every 60 s
 *   while foregrounded, plus once on background), read through get_presence(target).
 * - Privacy is reciprocal (WhatsApp-style): with profiles.show_presence off, nobody sees you, and you
 *   see nobody's presence either. The server enforces both halves; the client just mirrors it.
 */

const HEARTBEAT_MS = 60_000;
const TICK_MS = 60_000;

// ---- show_presence (own setting), shared between the heartbeat, chat headers and Settings ----
let showPresence: boolean | null = null;
let showPresenceOwner: string | null = null;
const showListeners = new Set<() => void>();
const emitShow = () => showListeners.forEach((listener) => listener());

async function loadShowPresence(userId: string) {
  if (!supabase) return true;
  if (showPresenceOwner === userId && showPresence !== null) return showPresence;
  const { data, error } = await supabase.from('profiles').select('show_presence').eq('id', userId).maybeSingle();
  // A failed read is not "shown": caching true here would track someone who hid their presence for the whole session.
  if (error) throw error;
  const value = (data as { show_presence?: boolean } | null)?.show_presence !== false;
  showPresence = value; showPresenceOwner = userId; emitShow();
  return value;
}

/** Read the signed-in person's "Show when I'm online" setting. */
export async function getShowPresence() {
  const { data } = await getSessionUser();
  return data.user ? loadShowPresence(data.user.id) : true;
}

/** Save "Show when I'm online"; the heartbeat starts/stops tracking immediately. */
export async function setShowPresence(value: boolean) {
  if (!supabase) return;
  const { data, error: userError } = await getSessionUser();
  if (userError || !data.user) throw userError ?? new Error('Authentication required.');
  const { error } = await supabase.from('profiles').update({ show_presence: value }).eq('id', data.user.id);
  if (error) throw error;
  showPresence = value; showPresenceOwner = data.user.id; emitShow();
}

function useOwnShowPresence(userId: string | null) {
  const [value, setValue] = useState<boolean | null>(showPresenceOwner === userId ? showPresence : null);
  useEffect(() => {
    if (!userId) { setValue(null); return; }
    let active = true;
    const sync = () => { if (active && showPresenceOwner === userId) setValue(showPresence); };
    showListeners.add(sync);
    const load = () => { void loadShowPresence(userId).then(sync).catch(() => undefined); };
    load();
    // A read that failed offline is retried when the app comes back, instead of leaving presence off all session.
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active' && !(showPresenceOwner === userId && showPresence !== null)) load(); });
    return () => { active = false; showListeners.delete(sync); foreground.remove(); };
  }, [userId]);
  return value;
}

// ---- Shared, ref-counted presence channels (two screens on the same peer share one socket topic) ----
type Shared = { channel: RealtimeChannel | null; closed: boolean; count: number; listeners: Set<(online: boolean | null) => void>; online: boolean | null };
const channels = new Map<string, Shared>();
/**
 * Presence topics still leaving. realtime-js returns the still-closing channel for a reused topic and its
 * subscribe() is then a no-op, so a quick foreground flip or chat reopen would leave presence deaf (or untracked).
 * A new channel on the same topic waits for the previous one's removal.
 */
const closingTopics = new Map<string, Promise<unknown>>();
function markClosing(topic: string, work: Promise<unknown>) {
  const removal: Promise<unknown> = work.catch(() => undefined).finally(() => { if (closingTopics.get(topic) === removal) closingTopics.delete(topic); });
  closingTopics.set(topic, removal);
}

function subscribePeerChannel(peerId: string, listener: (online: boolean | null) => void) {
  if (!supabase) return () => undefined;
  const client = supabase;
  const topic = `presence:${peerId}`;
  let shared = channels.get(topic);
  if (!shared) {
    const entry: Shared = { channel: null, closed: false, count: 0, listeners: new Set(), online: null };
    const publish = (online: boolean | null) => { entry.online = online; entry.listeners.forEach((fn) => fn(online)); };
    const open = () => {
      if (entry.closed) return;
      const channel = client.channel(topic, { config: { private: true } });
      entry.channel = channel;
      channel
        .on('presence', { event: 'sync' }, () => publish(Object.keys(channel.presenceState()).length > 0))
        .subscribe((status) => {
          // Not allowed (hidden / not connected) or dropped: we no longer know; fall back to last seen.
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') publish(null);
        });
    };
    const closing = closingTopics.get(topic);
    if (closing) void closing.then(open); else open();
    channels.set(topic, entry);
    shared = entry;
  }
  const entry = shared;
  entry.count++;
  entry.listeners.add(listener);
  if (entry.online !== null) listener(entry.online);
  return () => {
    entry.listeners.delete(listener);
    entry.count--;
    if (entry.count <= 0) {
      channels.delete(topic);
      entry.closed = true;
      if (entry.channel) markClosing(topic, client.removeChannel(entry.channel));
    }
  };
}

function touch() {
  if (!supabase) return;
  void Promise.resolve(supabase.rpc('touch_presence')).catch(() => undefined);
}

const deviceKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Mounted once at the app root: heartbeat + track own presence while foregrounded and signed in. */
export function usePresenceHeartbeat(userId: string | null) {
  const show = useOwnShowPresence(userId);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      // iOS 'inactive' (Control Centre, app switcher peek) is transient; only background means away.
      if (state === 'active') setForeground(true);
      else if (state === 'background') setForeground(false);
    });
    return () => subscription.remove();
  }, []);

  // Heartbeat: now, every 60 s while foregrounded, and once more when leaving the foreground.
  useEffect(() => {
    if (!userId || !foreground) return;
    touch();
    const timer = setInterval(touch, HEARTBEAT_MS);
    return () => { clearInterval(timer); touch(); };
  }, [userId, foreground]);

  // Live presence: track on our own private channel only while visible and allowed.
  useEffect(() => {
    if (!supabase || !userId || !foreground || show !== true) return;
    const client = supabase;
    const topic = `presence:${userId}`;
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    void Promise.resolve(closingTopics.get(topic)).then(() => {
      if (cancelled) return;
      const own = client.channel(topic, { config: { private: true, presence: { key: deviceKey } } });
      channel = own;
      own.subscribe((status) => {
        if (status === 'SUBSCRIBED') void own.track({ at: new Date().toISOString() }).catch(() => undefined);
      });
    });
    return () => {
      cancelled = true;
      const own = channel;
      if (own) markClosing(topic, own.untrack().catch(() => undefined).then(() => client.removeChannel(own)));
    };
  }, [userId, foreground, show]);
}

/** Render-nothing root component wrapper, for mounting next to other root sync components. */
export function PresenceHeartbeat({ userId }: { userId: string | null }) {
  usePresenceHeartbeat(userId);
  return null;
}

export type PeerPresence = { online: boolean; lastSeenAt: Date | null; hidden: boolean };

/** Presence of a chat peer: live "Online" from Realtime, otherwise last seen from get_presence. */
export function usePeerPresence(peerId: string | null | undefined): PeerPresence {
  const [me, setMe] = useState<string | null>(null);
  const show = useOwnShowPresence(me);
  const [live, setLive] = useState<boolean | null>(null);
  const [row, setRow] = useState<{ hint: boolean; lastSeenAt: Date } | null | undefined>(undefined);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const wasLive = useRef(false);

  useEffect(() => {
    let active = true;
    void getSessionUser().then(({ data }) => { if (active) setMe(data.user?.id ?? null); }).catch(() => undefined);
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => { active = false; subscription.remove(); };
  }, []);

  const allowed = Boolean(peerId && me && peerId !== me && show === true && supabase);
  const [refetch, setRefetch] = useState(0);

  // Last seen: on open, on returning to the foreground, after the peer leaves, and every 60 s at most.
  useEffect(() => {
    if (!allowed || !foreground || !supabase || !peerId) return;
    const client = supabase;
    let active = true;
    const load = () => {
      void Promise.resolve(client.rpc('get_presence', { target: peerId })).then(({ data, error }) => {
        if (!active || error) return;
        const first = Array.isArray(data) ? data[0] : data;
        setRow(first?.last_seen_at ? { hint: Boolean(first.online_hint), lastSeenAt: new Date(first.last_seen_at) } : null);
      }).catch(() => undefined);
    };
    load();
    const timer = setInterval(load, HEARTBEAT_MS);
    return () => { active = false; clearInterval(timer); };
  }, [allowed, foreground, peerId, refetch]);

  // Live online state.
  useEffect(() => {
    if (!allowed || !foreground || !peerId) { setLive(null); return; }
    return subscribePeerChannel(peerId, setLive);
  }, [allowed, foreground, peerId]);

  // When the peer goes offline, they were last seen just now; confirm with the server shortly after
  // their background heartbeat lands.
  useEffect(() => {
    // Unknown (backgrounded, not subscribed) breaks the online streak: a later `false` is not a fresh departure.
    if (live === null) { wasLive.current = false; return; }
    if (live === true) { wasLive.current = true; return; }
    if (live === false && wasLive.current) {
      wasLive.current = false;
      setRow((previous) => ({ hint: false, lastSeenAt: new Date(Math.max(Date.now(), previous?.lastSeenAt.getTime() ?? 0)) }));
      const timer = setTimeout(() => setRefetch((value) => value + 1), 4_000);
      return () => clearTimeout(timer);
    }
  }, [live]);

  if (!allowed) return { online: false, lastSeenAt: null, hidden: show === false || (me !== null && peerId === me) };
  // Before Realtime has synced, trust the recent-heartbeat hint; after, Realtime is authoritative.
  const online = live ?? Boolean(row?.hint);
  if (online) return { online: true, lastSeenAt: row?.lastSeenAt ?? null, hidden: false };
  return { online: false, lastSeenAt: row?.lastSeenAt ?? null, hidden: row === null };
}

// ---- Formatting ----
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** NZ style clock time: "9:41 pm". */
function clock(date: Date) {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
}

/** "Last seen just now" / "5m ago" / "today at 9:41 pm" / "yesterday at 11:02 pm" / "12 Nov" / "12 Nov 2025". */
export function formatLastSeen(lastSeenAt: Date, now: Date = new Date()) {
  const seconds = Math.max(0, (now.getTime() - lastSeenAt.getTime()) / 1000);
  if (seconds < 60) return 'Last seen just now';
  if (seconds < 3600) return `Last seen ${Math.floor(seconds / 60)}m ago`;
  const days = Math.round((startOfDay(now) - startOfDay(lastSeenAt)) / 86_400_000);
  if (days <= 0) return `Last seen today at ${clock(lastSeenAt)}`;
  if (days === 1) return `Last seen yesterday at ${clock(lastSeenAt)}`;
  const date = `${lastSeenAt.getDate()} ${MONTHS[lastSeenAt.getMonth()]}`;
  return `Last seen ${lastSeenAt.getFullYear() === now.getFullYear() ? date : `${date} ${lastSeenAt.getFullYear()}`}`;
}

/** Re-render every minute while `enabled`, so relative times stay current. */
export function useMinuteTick(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

export type PresenceLabel = { kind: 'online' | 'last-seen' | 'handle'; text: string };

/** The chat header subtitle: Online, Last seen …, or the @handle when presence is unknown/hidden. */
export function usePresenceLabel(peerId: string | null | undefined, handle: string): PresenceLabel {
  const { online, lastSeenAt, hidden } = usePeerPresence(peerId);
  const now = useMinuteTick(!online && !hidden && lastSeenAt !== null);
  if (online) return { kind: 'online', text: 'Online' };
  if (!hidden && lastSeenAt) return { kind: 'last-seen', text: formatLastSeen(lastSeenAt, new Date(now)) };
  return { kind: 'handle', text: `@${handle}` };
}
