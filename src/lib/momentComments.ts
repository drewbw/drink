import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { withTimeout } from './network';

/**
 * Comments on a moment. Everyone who can see the moment (its author and its audience) sees the same comments;
 * the server enforces who that is, plus blocks. One level of replies: a reply to a reply sits in the same thread
 * and names the person (`reply_to_name`).
 */
export type MomentComment = {
  id: string;
  post_id: string;
  /** The top-level comment this reply sits under; null for a top-level comment. */
  parent_id: string | null;
  /** Set when replying to someone's reply: shown as "@name". */
  reply_to_name: string | null;
  author_id: string;
  author_name: string;
  avatar_url: string | null;
  body: string;
  created_at: string;
  /** Deleted, kept only as a placeholder while it still has replies. */
  deleted: boolean;
  mine: boolean;
  /** Written by the moment's own author. */
  by_author: boolean;
  can_delete: boolean;
  reactions: Record<string, number>;
  reaction_count: number;
  my_reaction: string | null;
  /** Local only: on its way to the server. */
  pending?: boolean;
};

export type MomentCommentList = { comments: MomentComment[]; post_author: string; can_comment: boolean };

export const COMMENT_MAX = 500;
export const COMMENT_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];
/** Tapped into the text box, like the emoji row above Instagram's comment box. */
export const COMMENT_QUICK_EMOJI = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];
export const COMMENT_REPORT_REASONS = ['Harassment or bullying', 'Hate or abuse', 'Spam', 'Something else'];

async function commentAction<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Moments is unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('moment_comment_api', { operation, payload }), 15_000);
  if (error) {
    // The server doesn't have comments yet (its update hasn't gone live): say so plainly, never a database error.
    if (error.code === 'PGRST202' || /schema cache|could not find the function/i.test(error.message ?? '')) throw new Error('Comments aren’t available yet. Try again soon.');
    throw new Error(error.message || 'Something went wrong. Please try again.');
  }
  return data as T;
}

export const listMomentComments = (id: string) => commentAction<MomentCommentList>('list', { id });
export const addMomentComment = (id: string, body: string, parent?: string | null) =>
  commentAction<MomentComment>('add', { id, body, ...(parent ? { parent } : {}) });
export const deleteMomentComment = (comment: string) => commentAction<{ ok: true }>('delete', { comment });
export const reactToMomentComment = (comment: string, emoji: string | null) => commentAction<MomentComment>('react', { comment, emoji });
export const reportMomentComment = (comment: string, reason: string) => commentAction<{ ok: true }>('report', { comment, reason });

/** Comment counts for these moments, by moment id (only moments you can see come back). */
export async function getMomentCommentCounts(ids: string[]) {
  const unique = [...new Set(ids)].slice(0, 60);
  if (!unique.length) return {} as Record<string, number>;
  return commentAction<Record<string, number>>('counts', { ids: unique });
}

/** "12" / "1.2K" for the sidebar. */
export function compactCount(value: number) {
  if (value < 1000) return String(value);
  if (value < 10_000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return `${Math.round(value / 1000)}K`;
}

/** "now", "5m", "3h", "2d": the short times beside a comment. */
export function commentAge(iso: string, now = Date.now()) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export type CommentThread = { comment: MomentComment; replies: MomentComment[] };

/**
 * Top-level comments, newest first (what people read first, like a feed), each with its replies in the order they
 * were written (so a back-and-forth reads top to bottom). Your own pending comments always lead.
 */
export function threadComments(comments: MomentComment[]): CommentThread[] {
  const replies = new Map<string, MomentComment[]>();
  const top: MomentComment[] = [];
  for (const comment of comments) {
    if (comment.parent_id) {
      const list = replies.get(comment.parent_id) ?? [];
      list.push(comment);
      replies.set(comment.parent_id, list);
    } else top.push(comment);
  }
  const time = (comment: MomentComment) => Date.parse(comment.created_at) || 0;
  top.sort((a, b) => Number(Boolean(b.pending)) - Number(Boolean(a.pending)) || time(b) - time(a));
  return top.map((comment) => ({ comment, replies: (replies.get(comment.id) ?? []).sort((a, b) => time(a) - time(b)) }));
}

/** Visible comments, the way the count on the sidebar counts them (placeholders don't count). */
export const countComments = (comments: MomentComment[]) => comments.filter((comment) => !comment.deleted).length;

/**
 * A moment's comments, kept live while the sheet is open: loaded once, then reloaded on every change broadcast on
 * the moment's private topic (new comments, deletions, reactions), with a slow poll as a backstop for a dropped
 * connection. Local edits (a comment you just sent, a reaction you just tapped) apply at once via `update`.
 */
export function useMomentComments(postId: string | null) {
  const [data, setData] = useState<MomentCommentList | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const version = useRef(0);
  const pendingLocal = useRef(0);

  const reload = useCallback(async () => {
    if (!postId) return;
    const ticket = ++version.current;
    try {
      const next = await listMomentComments(postId);
      // A local change still on its way keeps its optimistic copy until the server has it.
      if (version.current !== ticket || pendingLocal.current > 0) return;
      setData((current) => {
        const pending = current?.comments.filter((comment) => comment.pending) ?? [];
        return { ...next, comments: [...next.comments, ...pending] };
      });
      setError('');
    } catch (cause) {
      if (version.current === ticket) setError(cause instanceof Error ? cause.message : 'Couldn’t load comments.');
    } finally {
      if (version.current === ticket) setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    version.current++;
    setData(null); setError('');
    if (!postId) return;
    setLoading(true);
    void reload();
    const client = supabase;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => { void reload(); }, 150); };
    if (client) {
      channel = client.channel(`moment-comments:${postId}`, { config: { private: true } })
        .on('broadcast', { event: 'change' }, soon);
      channel.subscribe();
    }
    const poll = setInterval(() => { if (AppState.currentState === 'active') void reload(); }, 20_000);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') soon(); });
    return () => {
      clearTimeout(timer); clearInterval(poll); foreground.remove();
      if (client && channel) void client.removeChannel(channel);
    };
  }, [postId, reload]);

  /** Apply a local change straight away (optimistic), holding off server reloads until `settle` is called. */
  const update = useCallback((change: (comments: MomentComment[]) => MomentComment[]) => {
    setData((current) => current ? { ...current, comments: change(current.comments) } : current);
  }, []);
  const hold = useCallback(() => { pendingLocal.current += 1; }, []);
  const settle = useCallback(() => { pendingLocal.current = Math.max(0, pendingLocal.current - 1); if (!pendingLocal.current) void reload(); }, [reload]);

  return { data, error, loading, reload, update, hold, settle };
}
