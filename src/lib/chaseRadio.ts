import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AudioQuality, IOSOutputFormat, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, type AudioPlayer, type RecordingOptions } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { chaseRadio, type RadioClip } from './chaseApi';
import { errorText } from './errors';
import { initializeSounds } from './sounds';

/**
 * The radios: hold to record, let go to send, and the phones of everyone else on your side play it. Robbers and
 * police each have a channel. Messages are short voice clips, not a live call: they arrive a couple of seconds after
 * the sender lets go. The server decides which channel you are on, so neither side is ever sent the other's.
 */
export type RadioState = 'idle' | 'starting' | 'recording' | 'sending';
export const RADIO_MAX_SECONDS = 15;
const POLL_MS = 2500, MIN_MS = 400;
// Speech, mono, small: a full 15 seconds is about 45 KB.
const VOICE: RecordingOptions = {
  extension: '.m4a', sampleRate: 16000, numberOfChannels: 1, bitRate: 24000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.LOW, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
};
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes: Uint8Array) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += ALPHABET[a >> 2] + ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)] + (b === undefined ? '=' : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c === undefined ? '=' : ALPHABET[c & 63]);
  }
  return out;
}
const listening = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);

/** `channel` only restarts the radio when you change sides (a recruited robber). The server picks the channel itself. */
export function useChaseRadio(eventId: string, roomId: string | undefined, active: boolean, channel: 'robber' | 'cop') {
  const recorder = useAudioRecorder(VOICE);
  const [state, setState] = useState<RadioState>('idle');
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [error, setError] = useState('');
  const alive = useRef(true), last = useRef<number | null>(null), held = useRef(false), startedAt = useRef(0), busy = useRef(false);
  const queue = useRef<RadioClip[]>([]), playing = useRef<AudioPlayer | null>(null), limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef<RadioState>('idle');
  const move = (next: RadioState) => { stateRef.current = next; if (alive.current) setState(next); };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Incoming messages play one after another, and never over your own transmission.
  const playNext = useCallback(() => {
    if (playing.current || stateRef.current !== 'idle' || !alive.current) return;
    const clip = queue.current.shift();
    if (!clip) { setSpeaker(null); return; }
    try {
      const file = new File(Paths.cache, `chase-radio-${clip.id}.m4a`);
      file.write(clip.audio, { encoding: 'base64' });
      const player = createAudioPlayer(file.uri);
      playing.current = player; player.volume = 1; setSpeaker(clip.from);
      let done = false;
      const finish = () => {
        if (done) return; done = true; clearTimeout(guard); listener.remove();
        try { player.remove(); } catch { /* Already gone. */ }
        try { file.delete(); } catch { /* The cache clears itself. */ }
        if (playing.current === player) playing.current = null;
        playNext();
      };
      const listener = player.addListener('playbackStatusUpdate', status => { if (status.didJustFinish) finish(); });
      // A clip that never reports its end must not jam the channel.
      const guard = setTimeout(finish, (Math.max(1, clip.seconds) + 3) * 1000);
      player.play();
    } catch { playing.current = null; playNext(); }
  }, []);

  const exchange = useCallback(async (clip?: string, seconds = 0) => {
    if (!roomId) return;
    const reply = await chaseRadio(eventId, roomId, last.current, clip, seconds);
    if (!alive.current) return;
    if (reply.last !== null) last.current = Math.max(last.current ?? 0, reply.last);
    if (reply.clips.length) { queue.current.push(...reply.clips); playNext(); }
  }, [eventId, roomId, playNext]);

  useEffect(() => {
    if (!active || !roomId) return;
    last.current = null; queue.current = [];
    void listening();
    const tick = () => { if (AppState.currentState === 'active' && !busy.current) void exchange().catch(() => undefined); };
    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      clearInterval(timer); queue.current = [];
      try { playing.current?.remove(); } catch { /* Already gone. */ }
      playing.current = null; setSpeaker(null);
      // Hand the phone's audio back to the rest of the app.
      initializeSounds();
    };
  }, [active, roomId, channel, exchange]);

  const stop = useCallback(async () => {
    held.current = false;
    if (limit.current) { clearTimeout(limit.current); limit.current = null; }
    if (stateRef.current !== 'recording') return;
    move('sending');
    const lasted = Date.now() - startedAt.current;
    try {
      await recorder.stop();
      await listening();
      const uri = recorder.uri;
      if (uri && lasted >= MIN_MS) {
        busy.current = true;
        const clip = toBase64(new Uint8Array(await new File(uri).arrayBuffer()));
        await exchange(clip, Math.min(RADIO_MAX_SECONDS, lasted / 1000));
        try { new File(uri).delete(); } catch { /* The cache clears itself. */ }
      }
      if (alive.current) setError('');
    } catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { busy.current = false; move('idle'); playNext(); }
  }, [exchange, playNext, recorder]);

  const start = useCallback(async () => {
    if (!active || stateRef.current !== 'idle') return;
    held.current = true; move('starting');
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw Error('drink2 needs the microphone for the radio. Allow it in Settings.');
      try { playing.current?.pause(); } catch { /* Nothing playing. */ }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      // Let go before the microphone was ready: nothing to send.
      if (!held.current || !alive.current) { await listening(); move('idle'); return; }
      recorder.record();
      startedAt.current = Date.now(); move('recording');
      limit.current = setTimeout(() => { void stop(); }, RADIO_MAX_SECONDS * 1000);
      if (alive.current) setError('');
    } catch (cause) { await listening(); move('idle'); if (alive.current) setError(errorText(cause)); }
  }, [active, recorder, stop]);

  return { state, speaker, error, start, stop };
}
