import { CHAT_PAGE, chatClient, listMessages, listReactions, type ChatPerson, type Message, type Reaction } from './chat';
import { getSessionUser, supabase } from './supabase';

/**
 * In-memory cache of recently opened conversations, so a thread is already in place as its screen
 * slides in (the screen reads it synchronously on its first render) and only refreshes underneath.
 */
export type CachedThread = {
  /** Newest first, at most one page, never local-only (pending) rows. Undefined until messages were loaded. */
  rows?: Message[];
  person: ChatPerson | null;
  reactions?: Map<string, Reaction[]>;
  hasMore: boolean;
  /** Seeded from the inbox: the conversation is known to have at least one message. */
  hasMessages?: boolean;
  at: number;
};

/** What an inbox row or search result already knows about the person (and maybe their latest message). */
export type ChatSeed = { display_name: string; handle: string; avatar_url: string | null; created_at?: string };

const MAX_THREADS = 24;
const FRESH_MS = 15_000;
const threads = new Map<string, CachedThread>();
const inflight = new Map<string, Promise<CachedThread | null>>();

// Threads are keyed by peer only, so they belong to whoever was signed in: forget them when the account changes
// (sign out, or another account on this phone), or one account's messages would open in the other's chat.
let cacheOwner: string | null | undefined;
supabase?.auth.onAuthStateChange((_event, session) => {
  const next = session?.user?.id ?? null;
  if (cacheOwner !== undefined && next !== cacheOwner) { threads.clear(); inflight.clear(); }
  cacheOwner = next;
});

export function getThread(peerId: string) {
  return threads.get(peerId);
}

function put(peerId: string, thread: CachedThread) {
  threads.delete(peerId);
  threads.set(peerId, thread);
  while (threads.size > MAX_THREADS) threads.delete(threads.keys().next().value!);
}

export function saveThread(peerId: string, patch: Partial<Omit<CachedThread, 'at'>>) {
  const current = threads.get(peerId);
  const next: CachedThread = { person: null, hasMore: true, ...current, ...patch, at: Date.now() };
  if (patch.rows) {
    const settled = patch.rows.filter((row) => !row.pending);
    next.rows = settled.slice(0, CHAT_PAGE);
    if (settled.length > CHAT_PAGE) next.hasMore = true;
    if (next.rows.length) next.hasMessages = true;
  }
  // A deleted message (a tombstone, content cleared) never keeps reactions, even ones cached before the delete.
  const deleted = (next.rows ?? []).filter((row) => row.deleted_at).map((row) => row.id);
  if (deleted.length && next.reactions && deleted.some((id) => next.reactions!.has(id))) {
    next.reactions = new Map(next.reactions);
    for (const id of deleted) next.reactions.delete(id);
  }
  put(peerId, next);
}

/** Seeds the person (and whether there are messages) straight from what the inbox row already shows. */
export function seedThread(peerId: string, seed: ChatSeed) {
  const current = threads.get(peerId);
  const person: ChatPerson = { id: peerId, display_name: seed.display_name, handle: seed.handle, avatar_url: seed.avatar_url ?? null };
  put(peerId, { hasMore: true, ...current, person: current?.person ?? person, hasMessages: current?.hasMessages || Boolean(seed.created_at), at: current?.at ?? 0 });
}

/** The prefetch for this person, if one is on its way. */
export function pendingThread(peerId: string) {
  return inflight.get(peerId);
}

/**
 * Starts loading a thread before its screen is pushed (call on row press, before navigate), so even an
 * uncached thread usually lands before the slide ends. Safe to call repeatedly.
 */
export function prefetchThread(peerId: string, seed?: ChatSeed) {
  if (seed) seedThread(peerId, seed);
  const running = inflight.get(peerId);
  if (running) return running;
  const cached = threads.get(peerId);
  if (cached?.rows && Date.now() - cached.at < FRESH_MS) return Promise.resolve(cached);
  // Declared first: the task reads itself in its finally (always after its first await).
  let task!: Promise<CachedThread | null>;
  task = (async () => {
    try {
      const { data } = await getSessionUser();
      const me = data.user?.id;
      if (!me) return null;
      const [rows, profile] = await Promise.all([
        listMessages(me, peerId),
        threads.get(peerId)?.person ? null : chatClient().from('profiles').select('id,display_name,handle,avatar_url').eq('id', peerId).maybeSingle(),
      ]);
      let reactions: Map<string, Reaction[]> | undefined;
      try {
        const list = await listReactions(peerId, rows.at(-1)?.created_at ?? null);
        reactions = new Map();
        for (const reaction of list) reactions.set(reaction.message_id, [...(reactions.get(reaction.message_id) ?? []), reaction]);
      } catch { /* The screen loads reactions itself. */ }
      if (cacheOwner !== undefined && cacheOwner !== me) return null; // signed out / switched account meanwhile
      saveThread(peerId, {
        rows, hasMore: rows.length === CHAT_PAGE, ...(reactions ? { reactions } : {}),
        ...(profile?.data ? { person: profile.data as ChatPerson } : {}),
      });
      return threads.get(peerId) ?? null;
    } catch { return null; }
    // An account switch clears inflight; never drop a newer prefetch for the same peer that started since.
    finally { if (inflight.get(peerId) === task) inflight.delete(peerId); }
  })();
  inflight.set(peerId, task);
  return task;
}
