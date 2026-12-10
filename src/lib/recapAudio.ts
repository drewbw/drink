import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, type NativeEventSubscription } from 'react-native';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

/**
 * The recap's sound: an original looping score (scripts/generate-recap-audio.py) under the whole story, and sound
 * effects on its moments: a riser as it opens, a whoosh on every slide, ticks as a number climbs, a hit when it lands,
 * a shimmer on the big reveals. One mute switch, remembered on this phone. The score fades in and out rather than
 * cutting, ducks while the story is held, and stops whenever the app leaves the screen.
 */
const MUSIC = require('../../assets/recap/music.wav');
const EFFECTS = {
  riser: { source: require('../../assets/recap/riser.wav'), volume: .55 },
  whoosh: { source: require('../../assets/recap/whoosh.wav'), volume: .35 },
  tick: { source: require('../../assets/recap/tick.wav'), volume: .18 },
  impact: { source: require('../../assets/recap/impact.wav'), volume: .8 },
  shimmer: { source: require('../../assets/recap/shimmer.wav'), volume: .45 },
} as const;
export type RecapEffect = keyof typeof EFFECTS;

const MUSIC_VOLUME = .55;
const DUCKED = .18;
const KEY = 'drink2:recap-muted';

let muted = false;
const listeners = new Set<() => void>();
void AsyncStorage.getItem(KEY).then((value) => { if (value === '1' && !muted) { muted = true; listeners.forEach((listen) => listen()); } }).catch(() => undefined);

/** Re-renders when the recap's sound is muted or unmuted. */
export function useRecapMuted() {
  return useSyncExternalStore(subscribe, () => muted, () => muted);
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function setRecapMuted(next: boolean) {
  if (next === muted) return;
  muted = next;
  listeners.forEach((listen) => listen());
  void AsyncStorage.setItem(KEY, next ? '1' : '0').catch(() => undefined);
  if (next) fadeTo(0, 250, () => { try { music?.pause(); } catch { /* Gone. */ } });
  else if (running) { try { music?.play(); } catch { /* Gone. */ } fadeTo(ducked ? DUCKED : MUSIC_VOLUME, 600); }
}

let music: AudioPlayer | null = null;
const effects = new Map<RecapEffect, AudioPlayer>();
let running = false;
let ducked = false;
let fade: ReturnType<typeof setInterval> | null = null;
let appState: NativeEventSubscription | null = null;
const lastPlayed = new Map<RecapEffect, number>();

function fadeTo(target: number, ms: number, done?: () => void) {
  if (fade) clearInterval(fade);
  const player = music;
  if (!player) { done?.(); return; }
  const from = player.volume;
  const started = Date.now();
  fade = setInterval(() => {
    const t = Math.min(1, (Date.now() - started) / ms);
    try { player.volume = from + (target - from) * t; } catch { /* Gone. */ }
    if (t >= 1) { if (fade) clearInterval(fade); fade = null; done?.(); }
  }, 30);
}

/** The story opened: the riser, then the score fading in under it. */
export function startRecapAudio() {
  if (running) return;
  running = true;
  ducked = false;
  try {
    music ??= createAudioPlayer(MUSIC);
    music.loop = true;
    music.volume = 0;
    if (!muted) {
      playRecapEffect('riser');
      void music.seekTo(0).then(() => { if (running && !muted) { music?.play(); fadeTo(MUSIC_VOLUME, 1800); } }).catch(() => undefined);
    }
  } catch { /* Sound is a bonus; the story runs without it. */ }
  appState?.remove();
  appState = AppState.addEventListener('change', (state) => {
    if (!running || muted || !music) return;
    try { if (state === 'active') { music.play(); fadeTo(ducked ? DUCKED : MUSIC_VOLUME, 500); } else music.pause(); } catch { /* Gone. */ }
  });
}

/** The story closed or lost the screen: fade the score out, then let everything go. */
export function stopRecapAudio() {
  if (!running) return;
  running = false;
  appState?.remove();
  appState = null;
  fadeTo(0, 450, () => {
    if (running) return;
    try { music?.pause(); music?.remove(); } catch { /* Gone. */ }
    music = null;
    for (const player of effects.values()) { try { player.pause(); player.remove(); } catch { /* Gone. */ } }
    effects.clear();
  });
}

/** Holding the story pauses it; the score drops back while it is held. */
export function duckRecapAudio(down: boolean) {
  ducked = down;
  if (running && !muted) fadeTo(down ? DUCKED : MUSIC_VOLUME, down ? 220 : 500);
}

export function playRecapEffect(kind: RecapEffect) {
  if (muted || !running || AppState.currentState !== 'active') return;
  const now = Date.now();
  if (now - (lastPlayed.get(kind) ?? 0) < (kind === 'tick' ? 70 : 120)) return;
  lastPlayed.set(kind, now);
  try {
    let player = effects.get(kind);
    if (!player) {
      player = createAudioPlayer(EFFECTS[kind].source);
      player.volume = EFFECTS[kind].volume;
      effects.set(kind, player);
    }
    const target = player;
    target.loop = false;
    // Pause before rewinding: a finished Android player would otherwise restart by itself on the seek.
    try { target.pause(); } catch { /* Not playing yet. */ }
    void target.seekTo(0).then(() => { if (running && !muted) target.play(); }).catch(() => undefined);
  } catch { /* Sound is a bonus. */ }
}
