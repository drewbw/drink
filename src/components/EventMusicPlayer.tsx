import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import Reanimated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { AppAlert as Alert } from '../lib/dialogs';
import {
  canShareMusic, musicAllowed, MUSIC_PAUSED_MS, MUSIC_STALE_MS, openSongInSpotify, sendMusicCommand, setMusicPermissions, setMusicVolume, type MusicRules, shareMusicIntoEvent,
  stopMusicShare, useEventMusic, useMusicShare, type MusicAction, type NowPlaying,
} from '../lib/eventMusic';
import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';
import { Entrance, SpringPressable } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { ShareMusicCard } from './ShareMusicCard';
import { SongRequestPill } from './EventSongRequests';
import { MusicControlMenu, type CardRect } from './MusicControlMenu';
import { useAmbientMotion } from '../lib/motionActivity';

type Person = { user_id: string | null; name: string; avatar_url?: string | null };
type Props = { eventId: string; live: boolean; people: Person[]; viewerId: string | null; /** Host or bar team at this event. */ canManage: boolean };

/**
 * The event's music. While someone at the event is playing music (shared from their phone), everyone sees the
 * track and can play / pause / skip / go back. While nobody is sharing, a card invites people to share theirs. (Sharing
 * is switched on once, in Settings; after that, opening a live event shares into it.)
 */
export function EventMusicPlayer(props: Props) {
  if (!props.live) return null;
  return PREVIEW ? <MusicPreview {...props} /> : <LiveMusicPlayer {...props} />;
}

function LiveMusicPlayer({ eventId, people, viewerId, canManage }: Props) {
  const music = useEventMusic(eventId);
  const mine = useMusicShare();
  const [now, setNow] = useState(() => Date.now());
  const [optimistic, setOptimistic] = useState<{ playing: boolean; until: number } | null>(null);
  const onThisPhone = Boolean(music && mine.eventId === eventId && mine.owner && music.host_id === viewerId);

  // Opening the event shares into it, once this phone has notification access (and it wasn't switched off here).
  useEffect(() => { void shareMusicIntoEvent(eventId); }, [eventId]);

  // A clock for the progress bar, and for noticing a player that has gone quiet.
  // Only while there is a player to keep in time: an event with no music has nothing to tick for.
  const hasMusic = Boolean(music);
  useEffect(() => {
    if (!hasMusic) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasMusic]);
  useEffect(() => { setOptimistic(null); }, [music?.is_playing, music?.title]);

  // Volume: the slider shows the dragged level straight away (and for a moment after, while the phone catches
  // up); sends go out at most every 150 ms while dragging, plus the final level on release.
  const [localVolume, setLocalVolume] = useState<{ level: number; until: number } | null>(null);
  // The permissions menu (press and hold the player, for the person playing), and rules being saved.
  const [menu, setMenu] = useState<CardRect | null>(null);
  const [pendingRules, setPendingRules] = useState<MusicRules | null>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const openMenu = () => cardRef.current?.measureInWindow((x, y, width, height) => { if (width && height) setMenu({ x, y, width, height }); });
  const volumeSend = useRef({ last: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined, value: 0 });
  useEffect(() => () => clearTimeout(volumeSend.current.timer), []);
  const changeVolume = (level: number, done: boolean) => {
    setLocalVolume({ level, until: Date.now() + (done ? 2500 : 60_000) });
    const pending = volumeSend.current;
    pending.value = level;
    const flush = () => {
      pending.last = Date.now();
      void setMusicVolume(eventId, pending.value).catch(() => undefined);
    };
    clearTimeout(pending.timer);
    if (done || Date.now() - pending.last >= 150) flush();
    else pending.timer = setTimeout(flush, 150 - (Date.now() - pending.last));
  };

  const stop = () => Alert.alert('Stop sharing your music?', 'Everyone here will stop seeing and controlling it. You can turn it back on in Settings.', [
    { text: 'Keep sharing', style: 'cancel' },
    { text: 'Stop', style: 'destructive', onPress: () => { void stopMusicShare({ remember: true }); } },
  ]);

  // Someone's phone is sharing here, even if its music has been paused so long the player has stepped aside.
  const sharing = music && (onThisPhone || now - new Date(music.updated_at).getTime() < MUSIC_STALE_MS);
  const showing = sharing && music.title
    && (music.is_playing || (music.playing_at != null && now - new Date(music.playing_at).getTime() < MUSIC_PAUSED_MS));
  // Nobody is sharing (known, not just still loading): invite someone to.
  if (!showing) return music === undefined || sharing ? null : <ShareMusicCard eventId={eventId} />;

  const playing = optimistic && optimistic.until > now ? optimistic.playing : music.is_playing;
  const elapsed = music.position_ms == null ? null
    : music.position_ms + (music.is_playing && music.position_at ? Math.max(0, now - new Date(music.position_at).getTime()) : 0);
  const press = (action: MusicAction) => {
    if (action === 'play' || action === 'pause') setOptimistic({ playing: action === 'play', until: Date.now() + 4000 });
    void sendMusicCommand(eventId, action).catch((error: unknown) => {
      setOptimistic(null);
      Alert.alert('Music', error instanceof Error ? error.message : 'Couldn’t reach the phone playing the music.');
    });
  };
  const shownVolume = localVolume && localVolume.until > now ? localVolume.level : music.volume;
  const sharer = people.find((person) => person.user_id === music.host_id);
  const rules: MusicRules = pendingRules ?? { allow_play: music.allow_play ?? 'everyone', allow_skip: music.allow_skip ?? 'everyone', allow_volume: music.allow_volume ?? 'everyone' };
  const viewer = { playing: onThisPhone, host: canManage };
  const allow = { play: musicAllowed(rules.allow_play, viewer), skip: musicAllowed(rules.allow_skip, viewer), volume: musicAllowed(rules.allow_volume, viewer) };
  const changeRules = (next: MusicRules) => {
    setPendingRules(next);
    void setMusicPermissions(eventId, next).then(() => setPendingRules(null)).catch((error: unknown) => {
      setPendingRules(null);
      Alert.alert('Music', error instanceof Error ? error.message : 'Couldn’t save that.');
    });
  };
  const cardProps = {
    durationMs: music.duration_ms, elapsedMs: elapsed, music, onPress: press, onVolume: changeVolume, playing, volume: shownVolume, allow,
    lockedBy: onThisPhone ? null : sharer ? firstName(sharer.name) : 'the host',
    sharer: onThisPhone ? { name: 'Your phone', avatar: sharer?.avatar_url ?? null } : sharer ? { name: firstName(sharer.name), avatar: sharer.avatar_url ?? null } : null,
  };
  return <>
    <PlayerCard {...cardProps} cardRef={cardRef} hidden={Boolean(menu)} onHold={onThisPhone ? openMenu : undefined} onStop={onThisPhone ? stop : undefined} />
    {menu ? <MusicControlMenu onChange={changeRules} onClose={() => setMenu(null)} rect={menu} rules={rules}>
      <PlayerCard {...cardProps} still />
    </MusicControlMenu> : null}
    <SongRequestPill dj={onThisPhone} djName={sharer ? firstName(sharer.name) : null} eventId={eventId} people={people} sourcePackage={music.source_package} viewerId={viewerId} />
  </>;
}

// ---- Pieces ----------------------------------------------------------------------------------------------

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const time = (ms: number) => { const total = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; };
const SPOTIFY = 'com.spotify.music';
/** Logos shipped with the app, so they show without a download (and before the playing phone sends its icon). */
const APP_LOGOS: Record<string, number> = {
  'com.sec.android.app.music': require('../../assets/music/samsung-music.png'),
  'com.google.android.apps.youtube.music': require('../../assets/music/youtube-music.png'),
};
const SOURCE_TINT: Record<string, string> = { 'com.spotify.music': '#1ED760', 'com.sec.android.app.music': '#7C8CFF', 'com.google.android.apps.youtube.music': '#FF3B4E' };

type CardMusic = Pick<NowPlaying, 'title' | 'artist' | 'artwork' | 'source_name' | 'source_package' | 'source_icon' | 'can_next' | 'can_previous'> & { explicit?: boolean };

type Allow = { play: boolean; skip: boolean; volume: boolean };
const ALL_ALLOWED: Allow = { play: true, skip: true, volume: true };

function PlayerCard({ music, playing, elapsedMs, durationMs, sharer, onPress, onStop, volume, onVolume, allow = ALL_ALLOWED, lockedBy = null, onHold, cardRef, still = false, hidden = false }: {
  music: CardMusic; playing: boolean; elapsedMs: number | null; durationMs: number | null;
  sharer: { name: string; avatar: string | null } | null; onPress: (action: MusicAction) => void; onStop?: () => void;
  volume: number | null; onVolume: (level: number, done: boolean) => void;
  /** What this viewer may press (the person playing sets it). */
  allow?: Allow; lockedBy?: string | null;
  /** Press and hold: the person playing opens who-can-control. */
  onHold?: () => void; cardRef?: React.RefObject<ComponentRef<typeof View> | null>;
  /** A still copy (the one lifted in the hold menu): no entrance. */
  still?: boolean; hidden?: boolean;
}) {
  const [volumeOpen, setVolumeOpen] = useState(false);
  const reduced = useReducedMotion();
  const progress = elapsedMs != null && durationMs ? Math.min(1, elapsedMs / durationMs) : null;
  const tint = (music.source_package && SOURCE_TINT[music.source_package]) || 'rgba(255,255,255,.55)';

  // Liquid touches: the cover pops in on a new song, the play / pause glyph boops when it flips.
  const coverScale = useSharedValue(1);
  const glyphScale = useSharedValue(1);
  const firstTrack = useRef(true);
  const firstState = useRef(true);
  useEffect(() => {
    if (firstTrack.current) { firstTrack.current = false; return; }
    if (reduced) return;
    coverScale.value = withSequence(withTiming(.9, { duration: 110 }), withSpring(1, LIQUID.boop));
  }, [coverScale, music.title, reduced]);
  useEffect(() => {
    if (firstState.current) { firstState.current = false; return; }
    if (reduced) return;
    glyphScale.value = withSequence(withTiming(.6, { duration: 90 }), withSpring(1, LIQUID.boop));
  }, [glyphScale, playing, reduced]);
  const coverStyle = useAnimatedStyle(() => ({ transform: [{ scale: coverScale.value }] }));
  const glyphStyle = useAnimatedStyle(() => ({ transform: [{ scale: glyphScale.value }] }));

  const Shell = still ? View : Entrance;
  return <Shell {...(still ? {} : { distance: 12, duration: 380 })} style={still ? null : s.wrap}>
    <Pressable accessibilityHint={onHold ? 'Press and hold to choose who can control your music' : undefined} collapsable={false} delayLongPress={380} disabled={!onHold} onLongPress={onHold} ref={cardRef} style={hidden ? s.hidden : null}>
    <LinearGradient colors={['#262622', '#0D0D0C']} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.card}>
      <View style={s.top}>
        <Bars playing={playing} />
        <Text style={s.kicker}>{playing ? 'NOW PLAYING' : 'PAUSED'}</Text>
        <View style={s.topFill} />
        {sharer ? <View style={s.sharer}>
          <ProfileAvatar inverse name={sharer.name} round size={20} uri={sharer.avatar} />
          <Text numberOfLines={1} style={s.sharerName}>{sharer.name}</Text>
        </View> : null}
        {onStop ? <Pressable accessibilityLabel="Stop sharing your music" accessibilityRole="button" hitSlop={10} onPress={onStop} style={s.stop}>
          <Ionicons color="rgba(255,255,255,.55)" name="close" size={16} />
        </Pressable> : null}
      </View>

      <View style={s.body}>
        <Pressable accessibilityHint="Opens the song in Spotify" accessibilityLabel={`${music.title}, open in Spotify`} accessibilityRole="button" onPress={() => { void openSongInSpotify([music.title, music.artist].filter(Boolean).join(' ')); }}>
        <Reanimated.View style={[s.artShadow, coverStyle]}>
          {music.artwork
            ? <Image accessibilityIgnoresInvertColors contentFit="cover" source={{ uri: music.artwork }} style={s.art} transition={260} />
            : <View style={[s.art, s.artEmpty]}><Ionicons color="rgba(255,255,255,.75)" name="musical-notes" size={30} /></View>}
        </Reanimated.View>
        </Pressable>
        <View style={s.copy}>
          <SongText artist={music.artist} explicit={Boolean(music.explicit)} title={music.title ?? ''} />
          {music.source_name ? <View style={s.source}>
            {music.source_package === SPOTIFY ? <SpotifyLogo size={16} />
              : music.source_package && APP_LOGOS[music.source_package] ? <Image accessibilityIgnoresInvertColors contentFit="contain" source={APP_LOGOS[music.source_package]} style={s.sourceIcon} />
              : music.source_icon ? <Image accessibilityIgnoresInvertColors contentFit="contain" source={{ uri: music.source_icon }} style={s.sourceIcon} />
              : <View style={[s.sourceDot, { backgroundColor: tint }]} />}
            <Text numberOfLines={1} style={s.sourceName}>{music.source_name}</Text>
          </View> : null}
        </View>
      </View>

      {progress != null && durationMs ? <View style={s.progressBlock}>
        <LiquidProgress playing={playing} progress={progress} />
        <View style={s.times}>
          <Text style={s.time}>{time(elapsedMs ?? 0)}</Text>
          <Text style={s.time}>-{time(durationMs - (elapsedMs ?? 0))}</Text>
        </View>
      </View> : null}

      <View style={s.controls}>
        <View style={s.controlSpacer} />
        <View style={s.transport}>
        <SpringPressable accessibilityLabel="Previous track" accessibilityRole="button" disabled={!music.can_previous || !allow.skip} hitSlop={10} onPress={() => onPress('previous')} scaleTo={.86} style={[s.side, (!music.can_previous || !allow.skip) && s.off]}>
          <Ionicons color={colors.inverse} name="play-skip-back" size={24} />
        </SpringPressable>
        <SpringPressable accessibilityLabel={playing ? 'Pause' : 'Play'} accessibilityRole="button" disabled={!allow.play} onPress={() => onPress(playing ? 'pause' : 'play')} scaleTo={.9} style={[s.main, !allow.play && s.mainOff]}>
          <Reanimated.View style={glyphStyle}>
            <Ionicons color={colors.ink} name={playing ? 'pause' : 'play'} size={28} style={playing ? undefined : s.playNudge} />
          </Reanimated.View>
        </SpringPressable>
        <SpringPressable accessibilityLabel="Next track" accessibilityRole="button" disabled={!music.can_next || !allow.skip} hitSlop={10} onPress={() => onPress('next')} scaleTo={.86} style={[s.side, (!music.can_next || !allow.skip) && s.off]}>
          <Ionicons color={colors.inverse} name="play-skip-forward" size={24} />
        </SpringPressable>
        </View>
        {volume != null ? <SpringPressable accessibilityLabel={volumeOpen ? 'Hide volume' : 'Volume'} accessibilityRole="button" accessibilityState={{ expanded: volumeOpen, disabled: !allow.volume }} disabled={!allow.volume} hitSlop={8} onPress={() => setVolumeOpen((open) => !open)} scaleTo={.86} style={[s.volumeButton, !allow.volume && s.off]}>
          <Ionicons color={volumeOpen ? colors.inverse : 'rgba(255,255,255,.6)'} name={volumeIcon(volume)} size={21} />
          {volumeOpen ? <View style={s.volumeDot} /> : null}
        </SpringPressable> : <View style={s.controlSpacer} />}
      </View>
      {volume != null ? <VolumePanel level={volume} onChange={onVolume} open={volumeOpen && allow.volume} /> : null}
    </LinearGradient>
    </Pressable>
  </Shell>;
}

const volumeIcon = (level: number | null) => level == null ? 'volume-medium' : level <= .001 ? 'volume-mute' : level < .34 ? 'volume-low' : level < .7 ? 'volume-medium' : 'volume-high';

/**
 * The volume slider, sliding open under the controls. Drag sideways (relative to where the finger lands, so it
 * never jumps) or tap the track to jump there; the knob swells while held. A vertical flick still scrolls the page.
 */
function VolumePanel({ open, level, onChange }: { open: boolean; level: number; onChange: (level: number, done: boolean) => void }) {
  const reduced = useReducedMotion();
  const reveal = useSharedValue(open ? 1 : 0);
  const fill = useSharedValue(level);
  const knob = useSharedValue(1);
  const [trackWidth, setTrackWidth] = useState(0);
  const live = useRef({ width: 0, level, origin: 0, dragging: false, onChange });
  live.current = { ...live.current, width: trackWidth, onChange };

  useEffect(() => {
    reveal.value = withTiming(open ? 1 : 0, reduced ? { duration: 140 } : { duration: open ? 300 : 240, easing: open ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic) });
  }, [open, reduced, reveal]);
  // Follow the playing phone's volume, except while a finger is on the slider.
  useEffect(() => {
    if (live.current.dragging) return;
    live.current.level = level;
    fill.value = reduced ? level : withSpring(level, LIQUID.thumb);
  }, [fill, level, reduced]);

  const set = (next: number, done: boolean) => {
    const value = Math.max(0, Math.min(1, next));
    live.current.level = value;
    fill.value = value;
    live.current.onChange(value, done);
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      live.current.origin = live.current.level;
      live.current.dragging = true;
      knob.value = withSpring(1.45, LIQUID.pressIn);
    },
    onPanResponderMove: (_event, gesture) => set(live.current.origin + gesture.dx / Math.max(40, live.current.width), false),
    onPanResponderRelease: () => {
      live.current.dragging = false;
      knob.value = withSpring(1, LIQUID.pressOut);
      set(live.current.level, true);
    },
    onPanResponderTerminate: () => {
      live.current.dragging = false;
      knob.value = withSpring(1, LIQUID.pressOut);
      set(live.current.level, true);
    },
  })).current;

  const panel = useAnimatedStyle(() => {
    const shown = Math.min(1, Math.max(0, reveal.value));
    return { height: 46 * shown, opacity: Math.max(0, shown * 1.6 - .6), transform: [{ translateY: (1 - shown) * -6 }] };
  });
  const fillStyle = useAnimatedStyle(() => ({ width: fill.value * trackWidth }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: fill.value * trackWidth - 8 }, { scale: knob.value }] }));

  return <Reanimated.View pointerEvents={open ? 'auto' : 'none'} style={[s.volumePanel, panel]}>
    <Pressable accessibilityLabel="Quieter" accessibilityRole="button" hitSlop={8} onPress={() => set(live.current.level - .1, true)}>
      <Ionicons color="rgba(255,255,255,.55)" name="volume-low" size={17} />
    </Pressable>
    <View
      {...pan.panHandlers}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel="Music volume" accessibilityRole="adjustable" accessibilityValue={{ min: 0, max: 100, now: Math.round(level * 100) }} accessible
      onAccessibilityAction={(event) => set(live.current.level + (event.nativeEvent.actionName === 'increment' ? .1 : -.1), true)}
      style={s.volumeHit}
    >
      <Pressable onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)} onPress={(event) => { if (trackWidth) set(event.nativeEvent.locationX / trackWidth, true); }} style={s.volumeTrack}>
        <View style={s.volumeRail} />
        <Reanimated.View style={[s.volumeFill, fillStyle]} />
        <Reanimated.View pointerEvents="none" style={[s.volumeKnob, knobStyle]} />
      </Pressable>
    </View>
    <Pressable accessibilityLabel="Louder" accessibilityRole="button" hitSlop={8} onPress={() => set(live.current.level + .1, true)}>
      <Ionicons color="rgba(255,255,255,.55)" name="volume-high" size={17} />
    </Pressable>
  </Reanimated.View>;
}

/**
 * The song's title and artist. On a new song the old lines lift away and fade, then the new ones rise in from
 * below and settle with a little liquid squash.
 */
function SongText({ title, artist, explicit }: { title: string; artist: string | null; explicit: boolean }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState({ title, artist, explicit });
  const lift = useSharedValue(0);
  const fade = useSharedValue(1);
  const squash = useSharedValue(1);
  const target = useRef({ title, artist, explicit });
  target.current = { title, artist, explicit };
  const bringIn = () => {
    setShown(target.current);
    lift.value = 16;
    lift.value = withSpring(0, LIQUID.settle);
    squash.value = .9;
    squash.value = withSpring(1, LIQUID.boop);
    fade.value = withTiming(1, { duration: 220 });
  };
  useEffect(() => {
    if (title === shown.title && artist === shown.artist && explicit === shown.explicit) return;
    if (reduced) { setShown({ title, artist, explicit }); return; }
    // Out first (quick), then in: chained on the UI thread so a fast run of skips never tangles.
    fade.value = withTiming(0, { duration: 140 }, (finished) => { if (finished) scheduleOnRN(bringIn); });
    lift.value = withTiming(-12, { duration: 140, easing: Easing.in(Easing.quad) });
  }, [artist, explicit, title]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateY: lift.value }, { scaleY: squash.value }] }));
  return <Reanimated.View style={[s.songText, style]}>
    <Text numberOfLines={2} style={s.title}>{shown.title}</Text>
    {shown.artist || shown.explicit ? <View style={s.artistRow}>
      {shown.explicit ? <View accessibilityLabel="Explicit" accessible style={s.explicit}><Text style={s.explicitText}>E</Text></View> : null}
      {shown.artist ? <Text numberOfLines={1} style={s.artist}>{shown.artist}</Text> : null}
    </View> : null}
  </Reanimated.View>;
}

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const BAR_HEIGHT = 18;
const BAR_MID = BAR_HEIGHT / 2;
const BAR_PAD = 6;
const WAVELENGTH = 22;
const AMPLITUDE = 3.2;

/**
 * The song's progress as liquid: the played part flows as a wave while the music plays and springs flat, with a
 * little jelly wobble, when it pauses. Between updates it glides; a skip or seek springs to the new spot.
 */
function LiquidProgress({ progress, playing }: { progress: number; playing: boolean }) {
  const reduced = useReducedMotion();
  const width = useSharedValue(0);
  const fill = useSharedValue(progress);
  const phase = useSharedValue(0);
  const amplitude = useSharedValue(playing && !reduced ? AMPLITUDE : 0);
  const head = useSharedValue(5);
  const firstState = useRef(true);

  useEffect(() => {
    const jump = Math.abs(progress - fill.value);
    if (reduced) fill.value = progress;
    else if (jump > .03) fill.value = withSpring(progress, LIQUID.settle);
    else fill.value = withTiming(progress, { duration: 1000, easing: Easing.linear });
  }, [fill, progress, reduced]);

  // The wave runs only while its screen is the one showing.
  const ambient = useAmbientMotion();
  useEffect(() => {
    if (!playing || reduced || !ambient) return;
    phase.value = 0;
    phase.value = withRepeat(withTiming(Math.PI * 2, { duration: 1300, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(phase);
  }, [ambient, phase, playing, reduced]);
  useEffect(() => {
    amplitude.value = withSpring(playing && !reduced ? AMPLITUDE : 0, LIQUID.settle);
    if (firstState.current) { firstState.current = false; return; }
    if (!reduced) head.value = withSequence(withTiming(7.5, { duration: 110 }), withSpring(5, LIQUID.boop));
  }, [amplitude, head, playing, reduced]);

  const played = useAnimatedProps(() => {
    const end = BAR_PAD + fill.value * Math.max(0, width.value - BAR_PAD * 2);
    let d = `M ${BAR_PAD} ${BAR_MID}`;
    for (let x = BAR_PAD + 2; x < end; x += 2) {
      // The wave eases in from the start and out towards the head, so both ends sit on the line.
      const taper = Math.min(1, (x - BAR_PAD) / 10, (end - x) / 12);
      const y = BAR_MID + amplitude.value * taper * Math.sin((x / WAVELENGTH) * Math.PI * 2 - phase.value);
      d += ` L ${x.toFixed(1)} ${y.toFixed(2)}`;
    }
    return { d: `${d} L ${end.toFixed(1)} ${BAR_MID}` };
  });
  const rest = useAnimatedProps(() => {
    const end = BAR_PAD + fill.value * Math.max(0, width.value - BAR_PAD * 2);
    return { d: `M ${end.toFixed(1)} ${BAR_MID} L ${Math.max(end, width.value - BAR_PAD).toFixed(1)} ${BAR_MID}` };
  });
  const knob = useAnimatedProps(() => ({ cx: BAR_PAD + fill.value * Math.max(0, width.value - BAR_PAD * 2), r: head.value }));

  return <View onLayout={(event) => { width.value = event.nativeEvent.layout.width; }} style={s.liquid}>
    <Svg height={BAR_HEIGHT} width="100%">
      <AnimatedPath animatedProps={rest} stroke="rgba(255,255,255,.18)" strokeLinecap="round" strokeWidth={3} />
      <AnimatedPath animatedProps={played} fill="none" stroke={colors.inverse} strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} />
      <AnimatedCircle animatedProps={knob} cy={BAR_MID} fill={colors.inverse} />
    </Svg>
  </View>;
}

/** Spotify's own icon (the official mark), in Spotify green. */
function SpotifyLogo({ size }: { size: number }) {
  return <Svg accessibilityLabel="Spotify" height={size} viewBox="0 0 24 24" width={size}>
    <Path fill="#1ED760" d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
  </Svg>;
}

/** Three little equaliser bars that dance while the music plays. */
function Bars({ playing }: { playing: boolean }) {
  const reduced = useReducedMotion();
  // Only while its screen is the one showing: a bar bouncing behind another page still costs every frame.
  const ambient = useAmbientMotion();
  return <View style={s.bars}>{[0, 1, 2].map((index) => <Bar animate={playing && !reduced && ambient} index={index} key={index} />)}</View>;
}

function Bar({ index, animate }: { index: number; animate: boolean }) {
  const level = useSharedValue(.35);
  useEffect(() => {
    if (!animate) { level.value = withTiming(.3, { duration: 240 }); return; }
    const beat = [380, 300, 460][index];
    level.value = withRepeat(withSequence(
      withTiming(1, { duration: beat, easing: Easing.inOut(Easing.quad) }),
      withTiming(.25, { duration: beat, easing: Easing.inOut(Easing.quad) }),
    ), -1, true);
    return () => cancelAnimation(level);
  }, [animate, index, level]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: level.value }] }));
  return <Reanimated.View style={[s.bar, style]} />;
}

// ---- Expo Go preview --------------------------------------------------------------------------------------

/**
 * Expo Go (and iOS dev) can't load the native music module, so development shows a pretend player, to judge
 * the look. Never in a release build.
 */
const PREVIEW = __DEV__ && !canShareMusic();
const PREVIEW_TRACKS = [
  { title: 'Espresso', artist: 'Sabrina Carpenter', explicit: true, duration_ms: 175_000, artwork: 'https://picsum.photos/seed/drink2-a/300', source_name: 'Spotify', source_package: 'com.spotify.music', source_icon: null },
  { title: 'Mr. Brightside', artist: 'The Killers', explicit: false, duration_ms: 222_000, artwork: 'https://picsum.photos/seed/drink2-b/300', source_name: 'Samsung Music', source_package: 'com.sec.android.app.music', source_icon: null },
  { title: 'Dancing Queen', artist: 'ABBA', explicit: false, duration_ms: 230_000, artwork: null, source_name: 'YouTube Music', source_package: 'com.google.android.apps.youtube.music', source_icon: null },
];

/** Expo Go opens as an event with no music, showing the invite; once that's closed, the next visit has the pretend player. */
let previewInviteClosed = false;

function MusicPreview(props: Props) {
  const [invite] = useState(!previewInviteClosed);
  return invite ? <ShareMusicCard eventId={props.eventId} onClose={() => { previewInviteClosed = true; }} preview /> : <PlayerPreview {...props} />;
}

function PlayerPreview({ eventId, people, viewerId }: Props) {
  const [rules, setRules] = useState<MusicRules>({ allow_play: 'everyone', allow_skip: 'everyone', allow_volume: 'everyone' });
  const [menu, setMenu] = useState<CardRect | null>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [startedAt, setStartedAt] = useState(() => Date.now() - 48_000);
  const [pausedAt, setPausedAt] = useState(0);
  const [, setTick] = useState(0);
  const [volume, setVolume] = useState(.62);
  useEffect(() => { const timer = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(timer); }, []);
  const track = PREVIEW_TRACKS[index];
  const elapsed = (playing ? Date.now() - startedAt : pausedAt) % track.duration_ms;
  const press = (action: MusicAction) => {
    if (action === 'pause') { setPausedAt(elapsed); setPlaying(false); }
    if (action === 'play') { setStartedAt(Date.now() - pausedAt); setPlaying(true); }
    if (action === 'next' || action === 'previous') {
      setIndex((i) => (i + (action === 'next' ? 1 : PREVIEW_TRACKS.length - 1)) % PREVIEW_TRACKS.length);
      setStartedAt(Date.now()); setPausedAt(0); setPlaying(true);
    }
  };
  const someone = people.find((person) => person.user_id && person.user_id !== viewerId) ?? people[0];
  const cardProps = {
    durationMs: track.duration_ms, elapsedMs: elapsed, music: { ...track, can_next: true, can_previous: true }, onPress: press, onVolume: (level: number) => setVolume(level), playing, volume,
    sharer: { name: 'Your phone', avatar: people.find((person) => person.user_id === viewerId)?.avatar_url ?? null },
  };
  return <>
    {/* The preview is "your phone", so press and hold opens who-can-control. */}
    <PlayerCard {...cardProps} cardRef={cardRef} hidden={Boolean(menu)} onHold={() => cardRef.current?.measureInWindow((x, y, width, height) => { if (width && height) setMenu({ x, y, width, height }); })} />
    {menu ? <MusicControlMenu onChange={setRules} onClose={() => setMenu(null)} rect={menu} rules={rules}><PlayerCard {...cardProps} still /></MusicControlMenu> : null}
    {/* The preview plays DJ, so the queue controls show too. */}
    <SongRequestPill dj djName={someone ? firstName(someone.name) : null} eventId={eventId} people={people} sourcePackage={track.source_package} viewerId={viewerId} />
  </>;
}

const s = StyleSheet.create({
  wrap: { marginTop: 26 },
  card: { borderRadius: 28, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2.5, height: 12, marginRight: 8 },
  bar: { width: 3, height: 12, borderRadius: 1.5, backgroundColor: '#1ED760', transformOrigin: 'bottom' },
  kicker: { color: 'rgba(255,255,255,.7)', fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.6 },
  topFill: { flex: 1 },
  sharer: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 150, paddingLeft: 3, paddingRight: 10, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,.09)' },
  sharerName: { color: 'rgba(255,255,255,.85)', fontFamily: fonts.medium, fontSize: 11, flexShrink: 1 },
  stop: { width: 26, height: 26, marginLeft: 6, alignItems: 'center', justifyContent: 'center' },
  body: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  artShadow: { borderRadius: 18, shadowColor: '#000', shadowOpacity: .45, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 10, backgroundColor: '#1A1A18' },
  art: { width: 96, height: 96, borderRadius: 18 },
  artEmpty: { backgroundColor: '#33332F', alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, marginLeft: 16 },
  songText: { transformOrigin: 'left' },
  title: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 19, lineHeight: 24, letterSpacing: -.5 },
  artistRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  artist: { flexShrink: 1, color: 'rgba(255,255,255,.62)', fontFamily: fonts.regular, fontSize: 13 },
  explicit: { width: 16, height: 16, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.62)', alignItems: 'center', justifyContent: 'center' },
  explicitText: { color: '#141412', fontFamily: fonts.bold, fontSize: 10, lineHeight: 12, includeFontPadding: false },
  source: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  sourceIcon: { width: 16, height: 16, borderRadius: 4 },
  sourceDot: { width: 7, height: 7, borderRadius: 3.5 },
  sourceName: { color: 'rgba(255,255,255,.5)', fontFamily: fonts.medium, fontSize: 11, flexShrink: 1 },
  progressBlock: { marginTop: 16 },
  liquid: { height: BAR_HEIGHT, marginHorizontal: -BAR_PAD },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  time: { color: 'rgba(255,255,255,.45)', fontFamily: fonts.medium, fontSize: 10, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 26 },
  controlSpacer: { width: 38 },
  volumeButton: { width: 38, height: 48, alignItems: 'center', justifyContent: 'center' },
  volumeDot: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2, backgroundColor: colors.inverse },
  volumePanel: { flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden', paddingHorizontal: 2 },
  volumeHit: { flex: 1, height: 40, justifyContent: 'center' },
  volumeTrack: { height: 22, justifyContent: 'center' },
  volumeRail: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.16)' },
  volumeFill: { position: 'absolute', left: 0, height: 6, borderRadius: 3, backgroundColor: colors.inverse },
  volumeKnob: { position: 'absolute', left: 0, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.inverse, shadowColor: '#000', shadowOpacity: .3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  side: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  mainOff: { opacity: .35 },
  hidden: { opacity: 0 },
  main: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  playNudge: { marginLeft: 4 },
  off: { opacity: .3 },
});
