import { AppState } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { getPreferences } from './preferences';

const sources = {
  tap: require('../../assets/sounds/tap.wav'),
  transition: require('../../assets/sounds/transition.wav'),
  success: require('../../assets/sounds/order_delivered.wav'),
  bird: require('../../assets/sounds/bird.wav'),
  bell: require('../../assets/sounds/bell.wav'),
};
type Sound = keyof typeof sources;
const players = new Map<Sound, AudioPlayer>();
let lastPlayedAt = 0;
let generation = 0;

export function initializeSounds() {
  void setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false, allowsRecording: false, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
}

function soundEnabled(kind: Sound) {
  const preferences = getPreferences();
  return kind === 'bell' || kind === 'bird' ? preferences.notification_sound : preferences.sound_effects;
}

export function playSound(kind: Sound = 'tap') {
  if (!soundEnabled(kind) || AppState.currentState !== 'active' || Date.now() - lastPlayedAt < 90) return;
  lastPlayedAt = Date.now();
  const run = generation;
  try {
    let player = players.get(kind);
    if (!player) {
      player = createAudioPlayer(sources[kind]);
      player.volume = kind === 'tap' ? .16 : kind === 'transition' ? .12 : kind === 'bell' ? 1 : .35;
      players.set(kind, player);
    }
    const target = player;
    target.loop = false;
    // Pause before rewinding: on Android a finished ExoPlayer keeps playWhenReady=true, so a bare
    // seekTo(0) would restart the clip by itself (and again on every later seek). Play exactly once.
    try { target.pause(); } catch { /* Not playing yet. */ }
    void target.seekTo(0).then(() => {
      if (run === generation && soundEnabled(kind) && AppState.currentState === 'active') target.play();
    }).catch(() => undefined);
  } catch { /* Sound playback is optional and never blocks a press. */ }
}

const heardMessages = new Set<string>();
export function playMessageSound(id: unknown) {
  if (typeof id !== 'string' || AppState.currentState !== 'active' || heardMessages.has(id)) return;
  heardMessages.add(id);
  if (heardMessages.size > 256) {
    const oldest = heardMessages.values().next().value;
    if (oldest) heardMessages.delete(oldest);
  }
  playSound('bird');
}

export function releaseSounds() {
  generation += 1;
  for (const player of players.values()) { try { player.pause(); player.remove(); } catch { /* Already disposed. */ } }
  players.clear();
  heardMessages.clear();
}
