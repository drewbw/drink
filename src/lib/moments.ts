import { attachMomentPoll, type MomentPollDraft } from './momentPolls';
import { attachMomentStickers, type MomentSticker } from './momentStickers';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Platform } from 'react-native';
import { getSessionUser, supabase } from './supabase';
import { uploadDeadline, withTimeout } from './network';
import { retryMomentUpload } from './momentUploadRetry';
import { MOMENT_MAX_BYTES, MOMENT_VIDEO_SECONDS } from './momentDesign';
import { MOMENT_PHOTO_BYTES, MOMENT_THUMBNAIL_BYTES } from './momentImageBudget';

export type Moment = {
  id: string; author_id: string; author_name: string; avatar_url: string | null;
  kind: 'photo' | 'video'; media_path: string; thumbnail_path: string; caption: string; preset: string;
  published_at: string; expires_at: string; duration: number; my_reaction: string | null; seen_at: string | null;
  is_mine: boolean; can_react: boolean; view_count: number | null; reaction_count: number | null;
  media_url: string; thumbnail_url: string; audience?: 'friends' | 'everyone';
};
export type MomentSettings = {
  audience: string[]; circles: { name: string; members: string[] }[]; timezone: string; timezone_set: boolean;
  recent_emoji: string[]; notify_posts: boolean; notify_reactions: boolean;
  eligible_friends?: string[];
  relations: { target_id: string; blocked: boolean; hidden: boolean; muted: boolean }[];
};
export type MomentSummary = { streak: number; posted_today: boolean | null; unseen: number; timezone: string; public_latest?: string | null };
export type MomentActivity = { id: string; name: string; avatar_url: string | null; seen_at: string | null; reaction: string | null; reacted_at: string | null };
export type MomentMedia = { uri: string; thumbnail: string; kind: 'photo' | 'video'; mime: string; bytes: number; duration: number; width?: number; height?: number; photoBudgetVersion?: 1 };
export type MomentDraft = MomentMedia & { id: string; caption: string; preset: string; recipients: string[]; ownerId?: string; audience?: 'friends' | 'everyone'; film?: boolean; sourceUri?: string; sourceThumbnail?: string; filterApplied?: boolean; poll?: MomentPollDraft | null; stickers?: MomentSticker[] };
export type MomentFeedMode = 'feed' | 'library' | 'friends' | 'everyone' | 'mine' | 'archive';

function client() {
  if (!supabase) throw new Error('Moments is unavailable.');
  return supabase;
}
export async function momentAction<T>(operation: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await withTimeout(client().rpc('moments_api', { operation, payload }), 20_000);
  if (error) throw Object.assign(new Error(error.message), { status });
  return data as T;
}
export const getMomentSettings = () => momentAction<MomentSettings>('settings');
export const getMomentSummary = () => momentAction<MomentSummary>('summary');
export const getMomentActivity = (id: string) => momentAction<{ people: MomentActivity[] }>('details', { id });
export const markMomentSeen = (id: string) => momentAction('seen', { id });
export const reactToMoment = (id: string, emoji: string | null) => momentAction('react', { id, emoji });
export const saveMomentCircle = (name: string, members: string[]) => momentAction<MomentSettings>('circle', { name, members });
export const deleteMomentCircle = (name: string) => momentAction<MomentSettings>('circle-delete', { name });
export const setMomentRelation = (target: string, patch: { hidden?: boolean; muted?: boolean; blocked?: boolean }) => momentAction<MomentSettings>('relation', { target, ...patch });
export const reportMoment = (id: string, reason: string) => momentAction('report', { id, reason });
/** Same limit the server enforces on publish and caption edits (raw length; stored trimmed). */
export const MOMENT_CAPTION_MAX = 120;
export const updateMomentCaption = (id: string, caption: string) => momentAction<{ id: string; caption: string }>('caption', { id, caption });
export async function saveMomentPreferences(patch: { notify_posts?: boolean; notify_reactions?: boolean; timezone?: string }) {
  const settings = await momentAction<MomentSettings>('preferences', patch);
  const { loadPreferences } = await import('./preferences');
  await loadPreferences().catch(() => undefined);
  return settings;
}

// Signed URLs are reused for most of their life: a new URL for the same file is a cache miss for images and video,
// so re-signing on every refresh re-downloaded the whole feed.
const SIGN_SECONDS = 300;
const SIGN_REUSE_MS = 200_000;
const signedMedia = new Map<string, { url: string; until: number }>();
async function signMomentPaths(paths: string[], fresh: boolean) {
  const now = Date.now();
  for (const [path, hit] of signedMedia) if (hit.until <= now) signedMedia.delete(path);
  const missing = paths.filter((path) => fresh || !signedMedia.has(path));
  if (missing.length) {
    const { data, error } = await withTimeout(client().storage.from('moments').createSignedUrls(missing, SIGN_SECONDS));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (row.path && row.signedUrl) signedMedia.set(row.path, { url: row.signedUrl, until: now + SIGN_REUSE_MS });
  }
  return (path: string) => signedMedia.get(path)?.url ?? '';
}

/** `freshUrls` re-signs even when a URL is still held (a card whose media failed to load asks for this). */
export async function getMoments(mode: MomentFeedMode, cursor?: Pick<Moment, 'published_at' | 'id'>, postId?: string, freshUrls = false) {
  const response = await momentAction<{ posts: Moment[]; user_id: string }>('feed', {
    mode, ...(cursor ? { cursor_time: cursor.published_at, cursor_id: cursor.id } : {}), ...(postId ? { post_id: postId } : {}),
  });
  const hasMore = response.posts.length > 20;
  const posts = response.posts.slice(0, 20);
  // A short URL lifetime bounds access to already-issued URLs after post deletion.
  const paths = [...new Set(posts.flatMap((post) => [post.media_path, post.thumbnail_path]))];
  if (!paths.length) return { posts, hasMore };
  const url = await signMomentPaths(paths, freshUrls);
  return { posts: posts.map((post) => ({ ...post, media_url: url(post.media_path), thumbnail_url: url(post.thumbnail_path) })), hasMore };
}

export async function publishMoment(draft: MomentDraft, progress: (value: number) => void) {
  let reached = 0;
  return retryMomentUpload(() => publishMomentOnce(draft, value => { reached = Math.max(reached, value); progress(reached); }));
}
async function publishMomentOnce(draft: MomentDraft, progress: (value: number) => void) {
  const owner = (await getSessionUser()).data.user?.id;
  if (!owner || (draft.ownerId && draft.ownerId !== owner)) throw new Error('This draft belongs to a different account.');
  if (draft.audience !== 'everyone' && !draft.recipients.length) throw new Error('Choose at least one friend.');
  if (!draft.bytes || draft.bytes > MOMENT_MAX_BYTES) throw new Error('Choose a file smaller than 25 MB.');
  if (draft.kind === 'photo' && draft.bytes > MOMENT_PHOTO_BYTES) throw new Error('This photo needs to be optimized. Reopen your saved draft and retry.');
  if (draft.kind === 'video' && (draft.duration <= 0 || draft.duration > MOMENT_VIDEO_SECONDS)) throw new Error('Choose a video up to 30 seconds.');
  const prepared = await momentAction<{ media_path: string; thumbnail_path: string; published_at: string | null; audience?: 'friends' | 'everyone' }>('prepare', {
    id: draft.id, kind: draft.kind, mime: draft.mime, bytes: draft.bytes, duration: draft.duration,
  });
  if (prepared.published_at && prepared.audience && prepared.audience !== (draft.audience ?? 'friends')) {
    throw new Error(`This moment was already shared ${prepared.audience === 'everyone' ? 'with everyone' : 'with your selected friends'}. Open your posts to delete it before changing its audience.`);
  }
  if (!prepared.published_at) {
    progress(.1);
    const files = [[prepared.media_path, draft.uri, draft.mime], [prepared.thumbnail_path, draft.thumbnail, 'image/jpeg']] as const;
    for (let index = 0; index < files.length; index++) {
      if ((await getSessionUser()).data.user?.id !== owner) throw new Error('Your account changed. Sign back in to send this draft.');
      const [path, uri, mime] = files[index];
      // Capped at 25 MiB: never base64 encode a video across the RN bridge.
      const file = new File(uri);
      const limit = index === 1 ? MOMENT_THUMBNAIL_BYTES : draft.kind === 'photo' ? MOMENT_PHOTO_BYTES : MOMENT_MAX_BYTES;
      if (!Number.isFinite(file.size) || file.size <= 0 || file.size > limit) throw new Error('This media file needs to be prepared again. Your draft has been kept.');
      const bytes = await withTimeout(file.arrayBuffer(), 10000, 'Reading this file took too long. Your draft is safe; please retry.');
      if (!bytes.byteLength || bytes.byteLength > limit) throw new Error('This media file is too large. Reopen your draft and retry.');
      progress(index === 0 ? .2 : .75);
      const { error } = await withTimeout(client().storage.from('moments').upload(path, bytes, { contentType: mime, upsert: true }), uploadDeadline(bytes.byteLength) + 5_000);
      if (error) throw Object.assign(new Error(error.message), { statusCode: error.statusCode });
      progress(index === 0 ? .7 : .9);
    }
  }
  if ((await getSessionUser()).data.user?.id !== owner) throw new Error('Your account changed. Sign back in to send this draft.');
  // A poll sticker goes on while the moment is still a draft, so it's there the moment friends see it.
  if (draft.poll && !prepared.published_at) await attachMomentPoll(draft.id, draft.poll);
  if (draft.stickers?.length && !prepared.published_at) await attachMomentStickers(draft.id, draft.stickers);
  const result = await momentAction<{ id: string }>('publish', { id: draft.id, caption: draft.caption, preset: draft.preset, recipients: draft.recipients, audience: draft.audience ?? 'friends' });
  progress(1);
  return result;
}

export async function deleteMoment(id: string) {
  const result = await momentAction<{ paths: string[] }>('delete', { id });
  // Logical deletion is authoritative even if physical cleanup must be retried.
  const { error } = await client().storage.from('moments').remove(result.paths);
  if (error) {
    // The server maintenance job retries tombstoned media independently of this
    // device. Never present a successfully deleted post as still published.
  }
}

/**
 * A local copy of a moment's media, for resharing it as a new draft. The caller owns the file (the camera's
 * draft flow takes it over), so it is not deleted here.
 */
export async function momentLocalCopy(post: Moment) {
  const { data, error } = await client().storage.from('moments').createSignedUrl(post.media_path, 60);
  if (error || !data?.signedUrl) throw new Error('This moment is no longer available.');
  const extension = /\.([a-z0-9]{1,5})$/i.exec(post.media_path)?.[1] ?? (post.kind === 'video' ? 'mp4' : 'jpg');
  const file = new File(Paths.cache, `reshare-${post.id}-${Date.now()}.${extension}`);
  await withTimeout(File.downloadFileAsync(data.signedUrl, file, { idempotent: true }), 60_000);
  return { uri: file.uri, kind: post.kind, mimeType: post.kind === 'video' ? `video/${extension === 'mov' ? 'quicktime' : 'mp4'}` : `image/${extension === 'png' ? 'png' : 'jpeg'}` };
}

export async function downloadMoment(post: Moment) {
  if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
    const permission = await MediaLibrary.requestPermissionsAsync(true, []);
    if (!permission.granted) throw new Error('Allow drink2 to save this moment in Settings.');
  }
  const { data, error } = await client().storage.from('moments').createSignedUrl(post.media_path, 60);
  if (error || !data?.signedUrl) throw new Error('This moment is no longer available.');
  // Only a real trailing extension: a path without a dot would otherwise put its whole (slashed) path in the file name.
  const extension = /\.([a-z0-9]{1,5})$/i.exec(post.media_path)?.[1] ?? (post.kind === 'video' ? 'mp4' : 'jpg');
  const file = new File(Paths.cache, `moment-${post.id}.${extension}`);
  try {
    await File.downloadFileAsync(data.signedUrl, file, { idempotent: true });
    await MediaLibrary.saveToLibraryAsync(file.uri);
  } finally { if (file.exists) file.delete(); }
}

export type MomentChange = { kind?: unknown; postId?: unknown };
type MomentTopic = { channel: RealtimeChannel | null; closed: boolean; listeners: Set<(change: MomentChange) => void>; idle?: ReturnType<typeof setTimeout> };
const momentTopics = new Map<string, MomentTopic>();
/** Removals still in flight per topic: a new subscription waits for them so it never reuses the leaving channel. */
const closingMomentTopics = new Map<string, Promise<unknown>>();
/**
 * One shared, ref-counted subscription to the private `moments:<user>` broadcast topic. realtime-js hands back the
 * channel already listed under a topic (even one still unsubscribing), so Home's badge and the Moments screen each
 * opening their own copy left whichever subscribed second listening on a channel the other was closing: no live
 * updates until the next poll. The channel also lingers briefly after the last listener so a Home <-> Moments swap
 * keeps the same subscription instead of tearing it down and racing to rebuild it.
 */
export function subscribeMomentChanges(userId: string, listener: (change: MomentChange) => void) {
  const client = supabase;
  if (!client) return () => undefined;
  const topic = `moments:${userId}`;
  let entry = momentTopics.get(topic);
  if (!entry) {
    const listeners = new Set<(change: MomentChange) => void>();
    const created: MomentTopic = { channel: null, closed: false, listeners };
    const open = () => {
      if (created.closed) return;
      const channel = client.channel(topic, { config: { private: true } })
        .on('broadcast', { event: 'change' }, ({ payload }) => { listeners.forEach((fn) => fn((payload ?? {}) as MomentChange)); });
      channel.subscribe();
      created.channel = channel;
    };
    const closing = closingMomentTopics.get(topic);
    if (closing) void closing.then(open); else open();
    entry = created;
    momentTopics.set(topic, entry);
  }
  const current = entry;
  if (current.idle) { clearTimeout(current.idle); current.idle = undefined; }
  current.listeners.add(listener);
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size || current.idle) return;
    current.idle = setTimeout(() => {
      current.idle = undefined;
      if (current.listeners.size || momentTopics.get(topic) !== current) return;
      momentTopics.delete(topic);
      current.closed = true;
      if (!current.channel) return;
      const removal: Promise<unknown> = client.removeChannel(current.channel).catch(() => undefined)
        .finally(() => { if (closingMomentTopics.get(topic) === removal) closingMomentTopics.delete(topic); });
      closingMomentTopics.set(topic, removal);
    }, 5_000);
  };
}

export async function momentLocalKey(suffix: string) {
  const id = (await getSessionUser()).data.user?.id;
  if (!id) throw new Error('Please sign in again.');
  return `drink2-moments:${id}:${suffix}`;
}
// Serialize saves/clears so an in-flight caption autosave cannot restore a sent draft.
let draftWrite: Promise<unknown> = Promise.resolve();
export function rememberMomentDraft(draft: MomentDraft | null, ownerId?: string, keepMedia = false): Promise<MomentDraft | null> {
  const save = async () => {
    const owner = draft?.ownerId ?? ownerId;
    const key = owner ? `drink2-moments:${owner}:draft` : await momentLocalKey('draft');
    if (!draft) {
      const previous = await withTimeout(AsyncStorage.getItem(key), 5000);
      await withTimeout(AsyncStorage.removeItem(key), 5000);
      if (previous && !keepMedia) {
        try {
          const old = JSON.parse(previous) as MomentDraft;
          const dir = draftDirectory(old);
          if (dir.exists) dir.delete();
        } catch { /* A completed post must not fail because local cleanup failed. */ }
      }
      return null;
    }
    const directory = draftDirectory(draft);
    directory.create({ intermediates: true, idempotent: true });
    const pin = (uri: string | undefined, role: string) => {
      if (!uri) return undefined;
      const source = new File(uri);
      if (!source.exists || source.size <= 0) throw new Error('The draft photo is unavailable. Choose it again.');
      if (source.uri.startsWith(directory.uri.replace(/\/+$/, '') + '/')) return source.uri;
      const name = source.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const target = new File(directory, `${role}-${name}`);
      if (!target.exists || target.size !== source.size) {
        if (target.exists) target.delete();
        source.copy(target);
      }
      return target.uri;
    };
    const saved: MomentDraft = { ...draft, uri: pin(draft.uri, 'media')!, thumbnail: pin(draft.thumbnail, 'thumb')!, sourceUri: pin(draft.sourceUri, 'source'), sourceThumbnail: pin(draft.sourceThumbnail, 'source-thumb') };
    await withTimeout(AsyncStorage.setItem(key, JSON.stringify(saved)), 5000, 'Saving your draft took too long. Please retry.');
    return saved;
  };
  const result = draftWrite.catch(() => undefined).then(save);
  draftWrite = result;
  return result;
}
function draftDirectory(draft: MomentDraft) {
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '_');
  return new Directory(Paths.document, 'moment-drafts', safe(draft.ownerId ?? 'local'), safe(draft.id));
}

export function releaseMomentDraftFiles(draft: MomentDraft) {
  try { const directory = draftDirectory(draft); if (directory.exists) directory.delete(); } catch { /* Best-effort cleanup after the send celebration. */ }
}
