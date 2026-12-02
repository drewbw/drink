import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { liveClient, useLiveRows, type PersonRow } from './liveRows';

/** One person's emoji on an announcement (public.event_post_reactions). A null emoji = cleared. */
export type PostReaction = { post_id: string; profile_id: string; emoji: string | null; updated_at?: string };
/** When a member first saw an announcement (public.event_post_reads). */
export type PostRead = { post_id: string; profile_id: string; read_at: string; profile: PersonRow | null };

export type PostSocial = {
  reactionsFor: (postId: string) => PostReaction[];
  readsFor: (postId: string) => PostRead[];
  react: (postId: string, emoji: string | null) => void;
};

const PERSON = 'profile:profiles!event_post_reads_profile_id_fkey(id,display_name,handle,avatar_url)';

async function fetchSocial(postIds: string[]) {
  if (!postIds.length) return { reactions: [] as PostReaction[], reads: [] as PostRead[] };
  const client = liveClient();
  const [reactions, reads] = await Promise.all([
    client.from('event_post_reactions').select('post_id,profile_id,emoji,updated_at').in('post_id', postIds).not('emoji', 'is', null),
    client.from('event_post_reads').select(`post_id,profile_id,read_at,${PERSON}`).in('post_id', postIds).order('read_at', { ascending: false }),
  ]);
  if (reactions.error) throw reactions.error;
  if (reads.error) throw reads.error;
  return { reactions: (reactions.data ?? []) as PostReaction[], reads: (reads.data ?? []) as unknown as PostRead[] };
}

/**
 * Reactions and read receipts for the announcements on screen, live for the whole event.
 * Records the viewer's own reads for posts they didn't write as soon as the feed shows them, and
 * applies reactions optimistically (rolled back if the write fails).
 */
export function usePostSocial(eventId: string, posts: Array<{ id: string; author: { id: string } | null }>, viewerId: string | null, onError?: (error: unknown) => void): PostSocial {
  const [reactions, setReactions] = useState<PostReaction[]>([]);
  const [reads, setReads] = useState<PostRead[]>([]);
  // Optimistic reactions win over server rows until the write settles.
  const local = useRef(new Map<string, string | null>());
  const marked = useRef(new Set<string>());
  const serial = useRef(0);
  const failed = useRef(onError);
  failed.current = onError;
  const ids = useMemo(() => posts.map((post) => post.id), [posts]);
  const key = ids.join(',');

  const refresh = useCallback(async () => {
    const request = ++serial.current;
    try {
      const next = await fetchSocial(ids);
      if (request !== serial.current) return;
      setReactions(next.reactions);
      setReads(next.reads);
    } catch { /* Keep what's on screen; realtime or the next focus retries. */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const watches = useMemo(() => [
    { table: 'event_post_reactions', filter: `event_id=eq.${eventId}` },
    { table: 'event_post_reads', filter: `event_id=eq.${eventId}` },
  ], [eventId]);
  useLiveRows(`post-social-${eventId}`, watches, refresh);
  useEffect(() => { void refresh(); }, [refresh]);

  // "Seen": anything rendered in the feed that someone else wrote.
  useEffect(() => {
    if (!viewerId || !posts.length) return;
    const unseen = posts.filter((post) => post.author?.id !== viewerId && !marked.current.has(post.id));
    if (!unseen.length) return;
    unseen.forEach((post) => marked.current.add(post.id));
    void (async () => {
      const { error } = await liveClient().from('event_post_reads')
        .upsert(unseen.map((post) => ({ post_id: post.id, profile_id: viewerId })), { onConflict: 'post_id,profile_id', ignoreDuplicates: true });
      if (error) unseen.forEach((post) => marked.current.delete(post.id));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, viewerId]);

  const react = useCallback((postId: string, emoji: string | null) => {
    if (!viewerId) return;
    local.current.set(postId, emoji);
    setReactions((current) => [...current]);
    void (async () => {
      const { error } = await liveClient().from('event_post_reactions')
        .upsert({ post_id: postId, profile_id: viewerId, emoji }, { onConflict: 'post_id,profile_id' });
      // Hold the optimistic value until fresh rows land, so the pill never flickers back.
      await refresh();
      if (local.current.get(postId) === emoji) local.current.delete(postId);
      setReactions((current) => [...current]);
      if (error) failed.current?.(error);
    })();
  }, [refresh, viewerId]);

  const reactionsFor = useCallback((postId: string) => {
    const rows = reactions.filter((row) => row.post_id === postId && row.emoji);
    if (!viewerId || !local.current.has(postId)) return rows;
    const mine = local.current.get(postId) ?? null;
    const others = rows.filter((row) => row.profile_id !== viewerId);
    return mine ? [...others, { post_id: postId, profile_id: viewerId, emoji: mine }] : others;
  }, [reactions, viewerId]);
  const readsFor = useCallback((postId: string) => reads.filter((row) => row.post_id === postId), [reads]);

  return { reactionsFor, readsFor, react };
}

/** Distinct emoji in first-reacted order, with counts and whether I'm one of them. */
export function groupReactions(rows: PostReaction[], me: string | null) {
  const groups: Array<{ emoji: string; count: number; mine: boolean }> = [];
  for (const row of rows) {
    if (!row.emoji) continue;
    const group = groups.find((item) => item.emoji === row.emoji);
    if (group) { group.count += 1; group.mine ||= row.profile_id === me; }
    else groups.push({ emoji: row.emoji, count: 1, mine: row.profile_id === me });
  }
  return groups;
}
