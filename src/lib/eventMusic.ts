import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Linking, NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { getSessionUser, supabase } from './supabase';

/**
 * Event music. Anyone at an event whose phone can share (Android, notification access on) shows the event
 * whatever they're playing: Spotify, Samsung Music, YouTube Music... One phone at a time: whoever is actually
 * playing holds the player, and the next person to press play takes over once it pauses or goes quiet (the
 * server decides, in publish_event_music). Everyone at the event sees the track and can press
 * play / pause / skip / back, which the playing phone carries out.
 */

export type MusicAction = 'play' | 'pause' | 'next' | 'previous';
export type MusicRule = 'everyone' | 'hosts' | 'nobody';
export type MusicRules = { allow_play: MusicRule; allow_skip: MusicRule; allow_volume: MusicRule };

export type NowPlaying = {
  event_id: string;
  host_id: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  artwork: string | null;
  source_package: string | null;
  source_name: string | null;
  source_icon: string | null;
  is_playing: boolean;
  position_ms: number | null;
  duration_ms: number | null;
  position_at: string | null;
  can_next: boolean;
  can_previous: boolean;
  explicit: boolean;
  /** The playing phone's music volume, 0-1 (null when it can't say). */
  volume: number | null;
  /** Who may press each kind of button (the person playing always can). */
  allow_play: MusicRule;
  allow_skip: MusicRule;
  allow_volume: MusicRule;
  playing_at: string | null;
  updated_at: string;
};

type Snapshot = {
  title: string; artist: string | null; album: string | null; sourcePackage: string; sourceName: string; sourceIcon?: string | null;
  isPlaying: boolean; positionMs: number | null; positionAt: number | null; durationMs: number | null;
  canNext: boolean; canPrevious: boolean; explicit?: boolean; volume?: number | null; artworkKey: string; artwork: string | null;
};

type Bridge = {
  hasAccess(): Promise<boolean>;
  openAccessSettings(): Promise<boolean>;
  openMusicApp(packages: string[]): Promise<string | null>;
  start(): Promise<Snapshot | null>;
  stop(): void;
  current(): Promise<Snapshot | null>;
  control(action: MusicAction | 'toggle'): Promise<boolean>;
  setVolume(fraction: number): Promise<boolean>;
};

const SHARE_KEY = 'drink2:music-share';
const OFF_KEY = 'drink2:music-share-off:';
/** The Settings switch: "1" when this person turned music sharing off on this phone. */
const DISABLED_KEY = 'drink2:music-share-disabled';
/** The playing phone refreshes the row at least this often, so other phones can tell a share that has gone quiet. */
const HEARTBEAT_MS = 60_000;
/** A phone that wants the player (it's playing, someone else has it) asks again this often. */
const RETRY_MS = 20_000;
/** Longer than this without a word from the playing phone and the player is treated as offline. */
export const MUSIC_STALE_MS = 3 * HEARTBEAT_MS;
/** A paused player stays up this long (so it can be resumed), then gives way to "Listen to music". */
export const MUSIC_PAUSED_MS = 10 * 60_000;

export const MUSIC_APPS = ['com.spotify.music', 'com.sec.android.app.music', 'com.google.android.apps.youtube.music'];

// Absent in Expo Go, on iOS and on builds from before event music: there the phone only sees and controls.
const bridge = (): Bridge | undefined => Platform.OS === 'android' ? NativeModules.Drink2NowPlaying as Bridge | undefined : undefined;

/** Whether this phone can share its music (Android with the native module). Any phone can see and control. */
export const canShareMusic = () => Boolean(bridge());
export const hasMusicAccess = async () => Boolean(await bridge()?.hasAccess().catch(() => false));
export const openMusicAccessSettings = async () => Boolean(await bridge()?.openAccessSettings().catch(() => false));

/** Opens Spotify, else Samsung Music, else YouTube Music; with none of them, Spotify's store page. */
export async function openMusicApp() {
  const opened = await bridge()?.openMusicApp(MUSIC_APPS).catch(() => null);
  if (opened) return;
  try { await Linking.openURL('spotify:'); return; } catch { /* not installed */ }
  if (Platform.OS === 'ios') {
    try { await Linking.openURL('music://'); return; } catch { /* fall through to the store */ }
    await Linking.openURL('https://apps.apple.com/app/spotify-music-and-podcasts/id324684580').catch(() => undefined);
    return;
  }
  await Linking.openURL('market://details?id=com.spotify.music')
    .catch(() => Linking.openURL('https://play.google.com/store/apps/details?id=com.spotify.music')).catch(() => undefined);
}

/** Settings: music sharing is on when this phone has notification access and it hasn't been switched off. */
export async function musicSharingOn() {
  if (!bridge() || !await hasMusicAccess()) return false;
  return await AsyncStorage.getItem(DISABLED_KEY).catch(() => null) !== '1';
}

export async function setMusicSharing(on: boolean) {
  if (on) {
    // Switching it on in Settings also undoes any "stop sharing" pressed on an event's player.
    const keys = await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]);
    await AsyncStorage.multiRemove([DISABLED_KEY, ...keys.filter((key) => key.startsWith(OFF_KEY))]).catch(() => undefined);
    return;
  }
  await AsyncStorage.setItem(DISABLED_KEY, '1').catch(() => undefined);
  await stopMusicShare();
}

/** Whether this person switched music sharing off for an event (cleared again by "Listen to music"). */
export const musicShareTurnedOff = async (eventId: string) => await AsyncStorage.getItem(OFF_KEY + eventId).catch(() => null) === '1';

// ---- This phone's share: one event at a time, kept alive across screens ------------------------------------

type ShareState = { eventId: string | null; starting: boolean; owner: boolean };
let share: ShareState = { eventId: null, starting: false, owner: false };
const shareListeners = new Set<() => void>();
const setShare = (next: Partial<ShareState>) => { share = { ...share, ...next }; shareListeners.forEach((listener) => listener()); };
let teardown: (() => void) | null = null;
let generation = 0;

export function useMusicShare() {
  return useSyncExternalStore(subscribeShare, getShare);
}
// Module level: an inline subscribe function makes React resubscribe on every render.
function subscribeShare(listener: () => void) { shareListeners.add(listener); return () => { shareListeners.delete(listener); }; }
function getShare() { return share; }

const trackFrom = (snap: Snapshot | null, withArtwork: boolean) => ({
  title: snap?.title ?? null,
  artist: snap?.artist ?? null,
  album: snap?.album ?? null,
  source_package: snap?.sourcePackage ?? null,
  source_name: snap?.sourceName ?? null,
  is_playing: Boolean(snap?.isPlaying),
  position_ms: snap?.positionMs == null ? null : Math.round(snap.positionMs),
  duration_ms: snap?.durationMs == null ? null : Math.round(snap.durationMs),
  position_at: snap?.positionAt == null ? null : new Date(snap.positionAt).toISOString(),
  can_next: snap?.canNext ?? true,
  can_previous: snap?.canPrevious ?? true,
  explicit: Boolean(snap?.explicit),
  volume: snap?.volume == null ? null : Math.round(snap.volume * 1000) / 1000,
  ...(withArtwork ? {
    artwork: snap?.artwork && snap.artwork.length <= 60_000 ? snap.artwork : '',
    source_icon: snap?.sourceIcon && snap.sourceIcon.length <= 30_000 ? snap.sourceIcon : '',
  } : {}),
});

/**
 * Shares this phone's music with an event (switching from any other event). The phone only takes the player
 * while it's playing and nobody else's music is; until then it waits quietly.
 */
export async function startMusicShare(eventId: string, options?: { manual?: boolean }) {
  const native = bridge();
  const client = supabase;
  if (!native || !client) throw new Error('Music sharing needs the latest drink2 on Android.');
  if (!await native.hasAccess()) throw Object.assign(new Error('drink2 needs notification access to see your music.'), { code: 'no_access' });
  if (!(await getSessionUser()).data.user?.id) throw new Error('Sign in to share your music.');
  if (options?.manual) await AsyncStorage.removeItem(OFF_KEY + eventId).catch(() => undefined);
  if (share.eventId === eventId && teardown) return;
  if (share.eventId) await stopMusicShare({ remember: false });

  const run = ++generation;
  setShare({ eventId, starting: true, owner: false });
  let latest: Snapshot | null = null;
  let owner = false;
  // Someone else holds the player: the 20 s retries go without the cover image (up to 90 KB each time).
  let busy = false;
  let sentArtworkKey: string | null = null;
  let lastSent = 0;
  let sending: Promise<void> = Promise.resolve();
  let pending = false;
  let stopped = false;

  // Serialised and coalesced: only the newest state is sent, never an older one after it.
  const publish = () => {
    if (pending || stopped) return;
    // Not holding the player and not playing: nothing to say (someone else's music, or silence).
    if (!owner && !latest?.isPlaying) return;
    pending = true;
    sending = sending.then(async () => {
      pending = false;
      if (stopped) return;
      const snap = latest;
      if (!owner && !snap?.isPlaying) return;
      const withArtwork = owner ? (snap?.artworkKey ?? null) !== sentArtworkKey : !busy;
      const { data, error } = await client.rpc('publish_event_music', { target_event_id: eventId, track: trackFrom(snap, withArtwork) });
      if (stopped || error) return;
      lastSent = Date.now();
      const result = data as string;
      if (result === 'denied') { void stopMusicShare({ remember: false }); return; }
      owner = result === 'owner';
      busy = result === 'busy';
      sentArtworkKey = owner && withArtwork ? snap?.artworkKey ?? null : owner ? sentArtworkKey : null;
      if (share.owner !== owner) setShare({ owner });
      // Took the player on a retry that carried no cover: send it now.
      if (owner && !withArtwork && (snap?.artworkKey ?? null) !== sentArtworkKey) publish();
    }).catch(() => undefined);
  };

  const emitter = new NativeEventEmitter(NativeModules.Drink2NowPlaying);
  const changes = emitter.addListener('Drink2NowPlayingChanged', (snap) => { latest = (snap ?? null) as Snapshot | null; publish(); });
  const channel = client.channel(`event-music-commands:${eventId}:${Math.random().toString(36).slice(2, 10)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'event_music_commands', filter: `event_id=eq.${eventId}` }, ({ new: command }) => {
      if (!owner) return;
      const { action, value } = command as { action?: string; value?: number | null };
      if (action === 'volume' && typeof value === 'number') { void native.setVolume(value).catch(() => undefined); return; }
      if (action === 'play' || action === 'pause' || action === 'next' || action === 'previous') void native.control(action).catch(() => undefined);
    })
    .subscribe();
  const timer = setInterval(() => {
    if (owner ? Date.now() - lastSent >= HEARTBEAT_MS - 1000 : latest?.isPlaying) publish();
  }, RETRY_MS);
  const foreground = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    void native.current().then((snap) => { latest = snap; publish(); }).catch(() => undefined);
  });

  teardown = () => {
    stopped = true;
    changes.remove();
    clearInterval(timer);
    foreground.remove();
    void client.removeChannel(channel);
    native.stop();
  };

  try {
    latest = await native.start();
    if (run !== generation) return;
    publish();
    await sending;
    await AsyncStorage.setItem(SHARE_KEY, eventId).catch(() => undefined);
    if (run === generation) setShare({ starting: false });
  } catch (error) {
    if (run === generation) await stopMusicShare({ remember: false });
    throw error;
  }
}

/**
 * Stops sharing this phone's music and, if it held the player, takes it down. `remember` (a person tapping
 * stop) keeps the event from picking the share straight back up next time it's opened.
 */
export async function stopMusicShare(options?: { remember?: boolean }) {
  const { eventId, owner } = share;
  generation += 1;
  teardown?.();
  teardown = null;
  setShare({ eventId: null, starting: false, owner: false });
  await AsyncStorage.removeItem(SHARE_KEY).catch(() => undefined);
  if (!eventId) return;
  if (options?.remember) await AsyncStorage.setItem(OFF_KEY + eventId, '1').catch(() => undefined);
  if (!owner || !supabase) return;
  const me = (await getSessionUser().catch(() => null))?.data.user?.id;
  if (me) await supabase.from('event_now_playing').delete().eq('event_id', eventId).eq('host_id', me).then(() => undefined, () => undefined);
}

/** Picks a share back up after the app restarts, if notification access is still on. */
export async function resumeMusicShare() {
  if (!bridge() || share.eventId || !await musicSharingOn()) return;
  const eventId = await AsyncStorage.getItem(SHARE_KEY).catch(() => null);
  if (!eventId) return;
  try { await startMusicShare(eventId); } catch { await AsyncStorage.removeItem(SHARE_KEY).catch(() => undefined); }
}

/** Opening a live event shares into it automatically, once this phone has notification access. */
export async function shareMusicIntoEvent(eventId: string) {
  if (!bridge() || share.eventId === eventId) return;
  if (await musicShareTurnedOff(eventId) || !await musicSharingOn()) return;
  await startMusicShare(eventId).catch(() => undefined);
}

// ---- Everyone: see the player and press its buttons -------------------------------------------------------

const COLUMNS = 'event_id,host_id,title,artist,album,artwork,source_package,source_name,source_icon,is_playing,position_ms,duration_ms,position_at,can_next,can_previous,explicit,volume,allow_play,allow_skip,allow_volume,playing_at,updated_at';

/** The event's player, kept live. `null` when nobody is sharing music there; `undefined` until that is known. */
export function useEventMusic(eventId: string) {
  const [music, setMusic] = useState<NowPlaying | null | undefined>(undefined);
  const trackKey = useRef<string | null>(null);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    const keyOf = (row: Partial<NowPlaying>) => `${row.host_id}|${row.source_package}|${row.title}|${row.artist}`;
    const load = async () => {
      const { data, error } = await client.from('event_now_playing').select(COLUMNS).eq('event_id', eventId).maybeSingle();
      // A failed read says nothing about who is sharing: keep what was known.
      if (!active || error) return;
      trackKey.current = data ? keyOf(data as NowPlaying) : null;
      setMusic((data as NowPlaying | null) ?? null);
    };
    void load();
    const channel = client.channel(`event-music:${eventId}:${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_now_playing', filter: `event_id=eq.${eventId}` }, (change) => {
        if (!active) return;
        if (change.eventType === 'DELETE') { trackKey.current = null; setMusic(null); return; }
        const row = change.new as Partial<NowPlaying>;
        const key = keyOf(row);
        // Applied straight away for a snappy player. A big cover image may be left out of the change, so a new
        // track (or a new phone) also re-reads the row to pick up its artwork.
        setMusic((current) => ({ ...(current ?? {}), ...row, artwork: 'artwork' in row && row.artwork ? row.artwork : key === trackKey.current ? current?.artwork ?? null : null } as NowPlaying));
        if (key !== trackKey.current) { trackKey.current = key; if (!row.artwork || !row.source_icon) void load(); }
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') void load(); });
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void load(); });
    return () => { active = false; foreground.remove(); void client.removeChannel(channel); };
  }, [eventId]);
  return music;
}

/** Sets the event's music volume (0-1). On the playing phone itself it goes straight to the music. */
export async function setMusicVolume(eventId: string, fraction: number) {
  const value = Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 1000;
  const native = bridge();
  if (native && share.eventId === eventId && share.owner) { await native.setVolume(value); return; }
  if (!supabase) throw new Error('Not connected.');
  const { error } = await supabase.from('event_music_commands').insert({ event_id: eventId, action: 'volume', value });
  if (error) throw new Error(/slow down/i.test(error.message) ? 'Easy on the volume for a sec.' : 'Couldn’t reach the phone playing the music.');
}

/** Presses a button on the event's player. On the playing phone itself it goes straight to the music app. */
export async function sendMusicCommand(eventId: string, action: MusicAction) {
  const native = bridge();
  if (native && share.eventId === eventId && share.owner) {
    await native.control(action);
    return;
  }
  if (!supabase) throw new Error('Not connected.');
  const { error } = await supabase.from('event_music_commands').insert({ event_id: eventId, action });
  if (error) throw new Error(/slow down/i.test(error.message) ? 'Easy on the buttons for a sec.' : 'Couldn’t reach the phone playing the music.');
}

// ---- Song requests ----------------------------------------------------------------------------------------

export type SongRequest = {
  id: string;
  event_id: string;
  requester_id: string;
  song: string;
  status: 'pending' | 'queued' | 'skipped';
  handled_by: string | null;
  created_at: string;
  handled_at: string | null;
};

/** The event's song requests (newest 40), kept live: waiting ones first, oldest first, then recently handled. */
export function useSongRequests(eventId: string) {
  const [requests, setRequests] = useState<SongRequest[]>([]);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const { data } = await client.from('event_song_requests').select('id,event_id,requester_id,song,status,handled_by,created_at,handled_at')
        .eq('event_id', eventId).order('created_at', { ascending: false }).limit(40);
      if (active && data) setRequests(data as SongRequest[]);
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => { void load(); }, 120); };
    void load();
    const channel = client.channel(`event-song-requests:${eventId}:${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_song_requests', filter: `event_id=eq.${eventId}` }, soon)
      .subscribe((status) => { if (status === 'SUBSCRIBED') soon(); });
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') soon(); });
    return () => { active = false; clearTimeout(timer); foreground.remove(); void client.removeChannel(channel); };
  }, [eventId]);
  const sorted = [...requests].sort((a, b) => {
    if ((a.status === 'pending') !== (b.status === 'pending')) return a.status === 'pending' ? -1 : 1;
    return a.status === 'pending' ? a.created_at.localeCompare(b.created_at) : (b.handled_at ?? b.created_at).localeCompare(a.handled_at ?? a.created_at);
  });
  return { requests: sorted, setRequests };
}

const requestError = (message: string) => /slow down/i.test(message) ? 'Easy there, give it a minute.' : 'Couldn’t send that request.';

export async function requestSong(eventId: string, song: string) {
  if (!supabase) throw new Error('Not connected.');
  const { error } = await supabase.from('event_song_requests').insert({ event_id: eventId, song: song.trim().slice(0, 160) });
  if (error) throw new Error(requestError(error.message));
}

export async function handleSongRequest(id: string, status: 'queued' | 'skipped') {
  if (!supabase) throw new Error('Not connected.');
  const me = (await getSessionUser()).data.user?.id;
  const { error } = await supabase.from('event_song_requests').update({ status, handled_by: me, handled_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error('Couldn’t update that request.');
}

export async function withdrawSongRequest(id: string) {
  if (!supabase) throw new Error('Not connected.');
  const { error } = await supabase.from('event_song_requests').delete().eq('id', id);
  if (error) throw new Error('Couldn’t take that request back.');
}

/** Opens the song in Spotify (its search, with the song and artist filled in); the web player without the app. */
export async function openSongInSpotify(song: string) {
  const query = encodeURIComponent(song.trim());
  try { await Linking.openURL(`spotify:search:${query}`); return; } catch { /* Spotify isn't installed */ }
  await Linking.openURL(`https://open.spotify.com/search/${query}`).catch(() => undefined);
}

// ---- Permissions -----------------------------------------------------------------------------------------

/** Whether this viewer may press a kind of button, under the player's rules. */
export function musicAllowed(rule: MusicRule | undefined, viewer: { playing: boolean; host: boolean }) {
  if (viewer.playing) return true;
  const effective = rule ?? 'everyone';
  return effective === 'everyone' || (effective === 'hosts' && viewer.host);
}

/** The person playing sets who may play/pause, skip and change the volume. */
export async function setMusicPermissions(eventId: string, rules: MusicRules) {
  if (!supabase) throw new Error('Not connected.');
  const { data, error } = await supabase.rpc('set_event_music_permissions', { target_event_id: eventId, play_rule: rules.allow_play, skip_rule: rules.allow_skip, volume_rule: rules.allow_volume });
  if (error) throw new Error(/Only the person playing/i.test(error.message) ? 'Only the person playing the music can change this.' : 'Couldn’t save that.');
  return data as MusicRules;
}
