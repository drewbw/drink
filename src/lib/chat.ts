import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { File } from 'expo-file-system';
import type { ImagePickerAsset } from 'expo-image-picker';
import { supabase } from './supabase';

export const CHAT_PAGE = 40;
export const MEDIA_LIMIT = 20 * 1024 * 1024;
/** How long after sending a message can still be edited (enforced by the server too). */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
const bucket = 'direct-message-media';

export type ChatPerson = { id: string; display_name: string; handle: string; avatar_url: string | null };
/** The moment a message replies to, stored as a small reference (like a WhatsApp status reply). */
export type ReplyMoment = { id: string; author_id: string; author_name: string; kind: 'photo' | 'video'; caption: string; thumbnail_path?: string; thumbnail_url?: string };
export type Message = {
  id: string; sender_id: string; recipient_id: string; body: string;
  media_path: string | null; media_kind: 'photo' | 'video' | null;
  created_at: string; read_at: string | null;
  reply_moment?: ReplyMoment | null;
  /** The earlier message in this chat that this one replies to (swipe to reply). */
  reply_to_message_id?: string | null;
  /** Set when the sender edited the text (allowed within EDIT_WINDOW_MS of sending). */
  edited_at?: string | null;
  /** Set when the sender deleted it for everyone: the row stays as a tombstone with its content cleared. */
  deleted_at?: string | null;
  /** Local only: shown straight away while the message is on its way. */
  pending?: boolean;
};
/** One person's emoji reaction on a message (one per person per message). */
export type Reaction = { message_id: string; profile_id: string; emoji: string; created_at: string };
export type Conversation = Message & { profile_id: string; display_name: string; handle: string; avatar_url: string | null };

export function chatClient() {
  if (!supabase) throw new Error('drink2 is offline.');
  return supabase;
}

type Watch = { table: string; filter?: string };

/**
 * Keeps rows fresh: refreshes once, then on every realtime change. By default it only listens while the
 * screen is focused; `whileBlurred` keeps listening underneath a pushed screen, so the data is already
 * current when you come back (nothing has to update mid pop-transition).
 */
export function useLiveRows(key: string, watches: readonly Watch[], refresh: () => Promise<void>, options?: { whileBlurred?: boolean }) {
  const change = useRef(refresh);
  change.current = refresh;
  const always = Boolean(options?.whileBlurred);
  const listen = useCallback(() => {
    const client = supabase;
    if (!client || !watches.length) return;
    let active = true;
    let stale = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      if (!active || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      clearTimeout(timer);
      timer = setTimeout(() => { void change.current(); }, 100);
    };
    run();
    // A fresh topic per subscription: reusing a name while the old channel is still leaving drops events.
    const channel = client.channel(`${key}:${Math.random().toString(36).slice(2, 10)}`);
    for (const { table, filter } of watches) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, run);
    }
    channel.subscribe((status) => {
      stale = status !== 'SUBSCRIBED';
      if (!stale) run();
    });
    const polling = setInterval(() => { if (stale) run(); }, 8000);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') run(); });
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(polling);
      foreground.remove();
      void client.removeChannel(channel);
    };
  }, [key, watches]);
  useFocusEffect(useCallback(() => (always ? undefined : listen()), [always, listen]));
  useEffect(() => (always ? listen() : undefined), [always, listen]);
}

export async function listConversations(before?: Conversation) {
  const { data, error } = await chatClient().rpc('list_direct_conversations', {
    before_time: before?.created_at ?? null, before_id: before?.id ?? null,
  });
  if (error) throw error;
  return (data ?? []) as Conversation[];
}

export async function listMessages(me: string, peer: string, before?: Message) {
  let query = chatClient().from('direct_messages').select('*')
    .or(`and(sender_id.eq.${me},recipient_id.eq.${peer}),and(sender_id.eq.${peer},recipient_id.eq.${me})`);
  if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`);
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(CHAT_PAGE);
  if (error) throw error;
  return (data ?? []) as Message[];
}

/** Unread messages sent to me, counted per sender. */
export async function getUnreadCounts(me: string) {
  const { data, error } = await chatClient().from('direct_messages').select('sender_id').eq('recipient_id', me).is('read_at', null).is('deleted_at', null).limit(999);
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const row of data ?? []) counts.set(row.sender_id, (counts.get(row.sender_id) ?? 0) + 1);
  return counts;
}

/** Live unread counts (per person and total), kept fresh by realtime while the screen is in view. */
export function useUnreadCounts(me: string | null, options?: { whileBlurred?: boolean }) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  // Once a count has arrived it is the truth (an absent person means 0 unread); before that callers may guess.
  const [loaded, setLoaded] = useState(false);
  const watches = useMemo(() => me ? [{ table: 'direct_messages', filter: `recipient_id=eq.${me}` }] : [], [me]);
  useLiveRows(`unread-${me ?? 'none'}`, watches, async () => {
    if (!me) return;
    try { setCounts(await getUnreadCounts(me)); setLoaded(true); } catch { /* Keep the last known counts offline. */ }
  }, options);
  let total = 0;
  for (const value of counts.values()) total += value;
  return { counts, total, loaded };
}

export async function readMessages(ids: string[]) {
  const { error } = await chatClient().from('direct_messages').update({ read_at: new Date().toISOString() })
    .in('id', ids).is('read_at', null);
  if (error) throw error;
}

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp',
};

export function describeAttachment(asset: ImagePickerAsset) {
  const file = new File(asset.uri);
  const suffix = (asset.fileName ?? asset.uri.split('?')[0]).split('.').pop()?.toLowerCase();
  const extensionMime = Object.keys(extensions).find((mime) => extensions[mime] === (suffix === 'jpeg' ? 'jpg' : suffix));
  const mime = (asset.mimeType && extensions[asset.mimeType] ? asset.mimeType : extensionMime) ??
    (asset.type === 'video' ? 'video/mp4' : 'image/jpeg');
  if (!file.size || file.size > MEDIA_LIMIT) throw new Error('Choose a photo or video under 20 MB.');
  return { file, mime, extension: extensions[mime], kind: mime.startsWith('video/') ? 'video' as const : 'photo' as const };
}

export async function sendMessage(id: string, me: string, peer: string, body: string, asset?: ImagePickerAsset, reply?: ReplyMoment | null, replyToMessageId?: string | null) {
  const client = chatClient();
  let media_path: string | null = null;
  let media_kind: Message['media_kind'] = null;
  if (asset) {
    const { file, mime, extension, kind } = describeAttachment(asset);
    media_path = `${me}/${peer}/${id}.${extension}`;
    media_kind = kind;
    const storage = client.storage.from(bucket);
    const { error } = await storage.upload(media_path, await file.arrayBuffer(), { contentType: mime });
    if (error) {
      const existing = await storage.info(media_path);
      if (existing.error || !existing.data) throw error;
    }
  }
  // Signed URLs expire, so only the stable reference is stored.
  const reply_moment = reply ? { id: reply.id, author_id: reply.author_id, author_name: reply.author_name, kind: reply.kind, caption: reply.caption.slice(0, 120), thumbnail_path: reply.thumbnail_path } : undefined;
  const row = { id, sender_id: me, recipient_id: peer, body, media_path, media_kind, ...(reply_moment ? { reply_moment } : {}), ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}) };
  const { data, error } = await client.from('direct_messages').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select().maybeSingle();
  if (error) throw error;
  if (data) return data as Message;
  const existing = await client.from('direct_messages').select('*').eq('id', id).single();
  if (existing.error) throw existing.error;
  return existing.data as Message;
}

export async function signMessageMedia(path: string) {
  const { data, error } = await chatClient().storage.from(bucket).createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

/** Reactions in my chat with one person, on messages since the oldest one loaded. */
export async function listReactions(peer: string, since?: string | null) {
  const { data, error } = await chatClient().rpc('list_direct_message_reactions', { peer, since: since ?? null });
  if (error) throw error;
  return (data ?? []) as Reaction[];
}

/** Set my reaction on a message, or clear it with null. */
export async function setReaction(messageId: string, emoji: string | null) {
  const { error } = await chatClient().rpc('set_direct_message_reaction', { target_message: messageId, reaction: emoji });
  if (error) throw error;
}

/** Whether I can still edit this message: my own sent text message, not deleted, within the edit window. */
export function canEditMessage(message: Message, me: string | null, now = Date.now()) {
  return Boolean(me && message.sender_id === me && !message.pending && !message.deleted_at && !message.media_path && message.body
    && now - new Date(message.created_at).getTime() < EDIT_WINDOW_MS);
}

/** Thrown when an edit is saved after the edit window closed. */
export class EditWindowClosed extends Error {
  constructor() { super('edit_window_closed'); }
}

/** Saves an edit of my own message (server checks sender, window and length). */
export async function editMessage(messageId: string, body: string) {
  const { data, error } = await chatClient().rpc('edit_direct_message', { message_id: messageId, new_body: body });
  if (error) {
    if (error.message?.includes('edit_window_closed')) throw new EditWindowClosed();
    throw error;
  }
  return data as Message;
}

/**
 * Deletes my own message for everyone: the server clears its content (leaving a tombstone) and its reactions.
 * Its media file is then removed too (best effort: nothing points at it any more either way).
 */
export async function deleteMessage(message: Message) {
  const client = chatClient();
  const { data, error } = await client.rpc('delete_direct_message', { message_id: message.id });
  if (error) throw error;
  if (message.media_path) void client.storage.from(bucket).remove([message.media_path]).catch(() => undefined);
  return data as Message;
}

/** The tombstone a deleted message turns into (also used optimistically). */
export function tombstone(message: Message, at = new Date().toISOString()): Message {
  return { ...message, body: '', media_path: null, media_kind: null, reply_moment: null, reply_to_message_id: null, edited_at: null, deleted_at: message.deleted_at ?? at, pending: false };
}

/**
 * Which copy of a message to keep when two arrive (a refresh racing a local change): deletion is final, a
 * newer edit wins, and a read receipt is never lost.
 */
export function newerMessage(old: Message | undefined, next: Message) {
  if (!old) return next;
  if (old.deleted_at && !next.deleted_at) return old;
  if (!next.deleted_at && old.edited_at && (!next.edited_at || next.edited_at < old.edited_at)) return { ...next, body: old.body, edited_at: old.edited_at, read_at: next.read_at ?? old.read_at };
  if (old.read_at && !next.read_at) return { ...next, read_at: old.read_at };
  return next;
}
