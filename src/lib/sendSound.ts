import { AppState } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { getPreferences } from './preferences';

/**
 * The soft "message sent" swoosh (assets/sounds/send.wav, made by scripts/generate-send-sound.py).
 * One player is created up front and kept for the app's lifetime, so pressing send plays it at once
 * with no decode lag under the send animation. It follows the "App sound effects" setting, stays quiet
 * in silent mode on iOS and mixes with whatever music is playing. Any failure is silent.
 */
const VOLUME = 0.3;
let player: AudioPlayer | null | undefined;
let rewind = false;

export function preloadSendSound() {
  if (player !== undefined) return;
  try {
    // Same mode the app sets at launch; repeated here in case a dictation session changed the session.
    void setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false, allowsRecording: false, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
    const created = createAudioPlayer(require('../../assets/sounds/send.wav'));
    created.volume = VOLUME;
    // Rewind as soon as it ends, so the next send can start instantly without a seek.
    created.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) { rewind = false; void created.seekTo(0).catch(() => { rewind = true; }); }
    });
    player = created;
  } catch { player = null; }
}

export function playSendSound() {
  if (!getPreferences().sound_effects || AppState.currentState !== 'active') return;
  preloadSendSound();
  const target = player;
  if (!target) return;
  try {
    target.volume = VOLUME;
    if (target.playing || rewind || target.currentTime > 0.01) {
      // Sending again while the last swoosh is still playing: restart it.
      rewind = false;
      void target.seekTo(0).then(() => target.play()).catch(() => undefined);
    } else target.play();
  } catch { /* Sound is optional and never blocks a send. */ }
}
