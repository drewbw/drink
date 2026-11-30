import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
// Types only: erased at build time, so nothing from the package's JS (which calls requireNativeModule and would
// throw in Expo Go) is ever loaded.
import type { ExpoSpeechRecognitionModule, ExpoSpeechRecognitionOptions, ExpoSpeechRecognitionNativeEventMap } from 'expo-speech-recognition';
import { AppAlert as Alert } from './dialogs';

type SpeechModule = typeof ExpoSpeechRecognitionModule;
type Events = ExpoSpeechRecognitionNativeEventMap;

/**
 * The system speech recognizer (expo-speech-recognition). It is a native module that Expo Go doesn't include,
 * so it is looked up optionally: null there (and on web), and the mic button simply isn't shown.
 */
const Speech = Platform.OS === 'web' ? null : requireOptionalNativeModule<SpeechModule>('ExpoSpeechRecognition');

let availability: boolean | undefined;
/** Whether dictation can be offered at all: the module is in this build and the phone has a recognizer. */
export function isDictationAvailable() {
  if (availability !== undefined) return availability;
  try { availability = Boolean(Speech && Speech.isRecognitionAvailable()); } catch { availability = false; }
  return availability;
}

/** The phone's language as a BCP-47 tag (e.g. en-NZ), or en-NZ if it can't be read. */
function deviceLanguage() {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    const match = /^([a-z]{2,3})(?:-[A-Za-z]{4})?(?:-([A-Z]{2}|\d{3}))?/i.exec(locale ?? '');
    if (match) return match[2] ? `${match[1].toLowerCase()}-${match[2].toUpperCase()}` : match[1].toLowerCase() === 'en' ? 'en-NZ' : match[1].toLowerCase();
  } catch { /* fall through */ }
  return 'en-NZ';
}

/** Joins dictated phrases onto existing text with a single space (no space after a newline or before punctuation). */
function join(left: string, right: string) {
  const next = right.trim();
  if (!next) return left;
  if (!left || /\s$/.test(left) || /^[.,!?;:]/.test(next)) return left + next;
  return `${left} ${next}`;
}

const SILENCE_MS = 4500; // stop after this long without new words
const FIRST_WORDS_MS = 8000; // ...or this long if nothing is said at all

/** Fast attack, slower release: the bars jump with each syllable and fall back a little more gently. */
const ATTACK_MS = 50;
const RELEASE_MS = 140;
function follow(level: SharedValue<number>, next: number) {
  level.value = withTiming(next, { duration: next > level.value ? ATTACK_MS : RELEASE_MS, easing: Easing.out(Easing.quad) });
}

/**
 * The recognizer's loudness (about -2..10, below 0 is silence) as a 0..1 level with a strong curve: a little
 * gain and pow 0.6 lifts ordinary speech well up the scale, while silence stays close to zero.
 */
function voiceLevel(value: number) {
  const linear = Math.max(0, Math.min(1, (value - 0.3) / 8.5));
  return Math.min(1, Math.pow(linear, 0.6) * 1.12);
}

const tick = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); };

/**
 * Dictation into a text box. Interim words stream into the box live and final phrases are committed, so several
 * phrases can be dictated in a row; whatever was typed beforehand is kept and the speech is appended after it.
 *
 * `stop()` lets the recognizer deliver its last words; `detach()` ends immediately and ignores any late results
 * (for when the person types or sends, so nothing overwrites their edit or refills a cleared box).
 */
export type DictationOptions = {
  /** Words to expect (drink names, people): passed to the recognizer so it favours them. */
  contextualStrings?: string[];
  /** Stop this long after the last word (default 4.5 s). Short for one-line commands like a drink order. */
  silenceMs?: number;
  /** Ask the recognizer for extra guesses; the latest final phrase's alternatives come back from `alternatives()`. */
  maxAlternatives?: number;
  /** The sentence the development preview types where there is no recognizer (Expo Go). */
  demoText?: string;
  /** Dictation couldn't start (microphone permission refused, or the recognizer failed to begin). */
  onStartFailed?: () => void;
};

export function useDictation({ getText, setText, enabled, options }: { getText: () => string; setText: (text: string) => void; enabled: boolean; options?: DictationOptions }) {
  const available = isDictationAvailable();
  const [listening, setListening] = useState(false);
  /** Smoothed input loudness, 0..1, for the live level ring/bars. */
  const level = useSharedValue(0);
  const session = useRef({ active: false, attached: false, base: '', committed: '', lang: '', retried: false, restart: false });
  const silence = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setTextRef = useRef(setText); setTextRef.current = setText;
  const optionsRef = useRef(options); optionsRef.current = options;
  const alternativesRef = useRef<string[]>([]);
  const getTextRef = useRef(getText); getTextRef.current = getText;

  const clearSilence = () => { if (silence.current) clearTimeout(silence.current); silence.current = undefined; };
  // Preview mode (no speech recognizer, e.g. Expo Go): fake live levels and a sample message typed word by word.
  const demo = useRef<{ level?: ReturnType<typeof setInterval>; word?: ReturnType<typeof setTimeout> }>({});
  const clearDemo = () => {
    if (demo.current.level) clearInterval(demo.current.level);
    if (demo.current.word) clearTimeout(demo.current.word);
    demo.current = {};
  };
  const armSilence = useCallback((ms: number) => {
    clearSilence();
    silence.current = setTimeout(() => { if (session.current.active) { try { Speech?.stop(); } catch { /* already stopped */ } } }, ms);
  }, []);

  const finish = useCallback(() => {
    clearSilence();
    clearDemo();
    const wasActive = session.current.active;
    session.current.active = false;
    session.current.attached = false;
    level.value = withTiming(0, { duration: 160 });
    setListening(false);
    if (wasActive) tick();
  }, [level]);

  const begin = useCallback((lang: string) => {
    if (!Speech) return;
    const options: ExpoSpeechRecognitionOptions = {
      lang,
      interimResults: true,
      // Continuous needs Android 13+; older Android ends on its own after the first phrase.
      continuous: Platform.OS === 'ios' || (typeof Platform.Version === 'number' && Platform.Version >= 33),
      addsPunctuation: true,
      maxAlternatives: optionsRef.current?.maxAlternatives ?? 1,
      ...(optionsRef.current?.contextualStrings?.length ? { contextualStrings: optionsRef.current.contextualStrings } : {}),
      iosTaskHint: 'dictation',
      volumeChangeEventOptions: { enabled: true, intervalMillis: 90 },
      androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 3000 },
    };
    Speech.start(options);
  }, []);

  /** Ends dictation but lets the recognizer hand over its final words. */
  const stop = useCallback(() => {
    if (!session.current.active) return;
    if (!Speech || !available) { finish(); return; }
    try { Speech.stop(); } catch { finish(); }
  }, [available, finish]);

  /** Ends dictation now and ignores anything still in flight. The box keeps what it shows. */
  const detach = useCallback(() => {
    if (!session.current.active) return;
    session.current.attached = false;
    try { Speech?.abort(); } catch { /* not running */ }
    finish();
  }, [finish]);

  const start = useCallback(async () => {
    if (!Speech || session.current.active) return;
    let permission;
    try { permission = await Speech.requestPermissionsAsync(); } catch { permission = null; }
    if (!permission?.granted) {
      Alert.alert('Microphone is off', 'Allow drink2 to use the microphone and speech recognition to dictate messages.',
        permission && !permission.canAskAgain ? [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } }] : undefined);
      optionsRef.current?.onStartFailed?.();
      return;
    }
    const current = getTextRef.current();
    session.current = { active: true, attached: true, base: current, committed: '', lang: deviceLanguage(), retried: false, restart: false };
    alternativesRef.current = [];
    setListening(true);
    tick();
    armSilence(FIRST_WORDS_MS);
    try { begin(session.current.lang); } catch {
      finish();
      Alert.alert('Dictation isn’t available', 'Speech recognition couldn’t start on this phone.');
      optionsRef.current?.onStartFailed?.();
    }
  }, [armSilence, begin, finish]);

  /** Preview where the recognizer isn't built in: looks and behaves like dictation, typing a sample message. */
  const startDemo = useCallback(() => {
    if (session.current.active) return;
    const words = (optionsRef.current?.demoText ?? 'Hey! Just leaving now, see you at the party in about ten minutes.').split(' ');
    session.current = { active: true, attached: true, base: getTextRef.current(), committed: '', lang: 'en-NZ', retried: false, restart: false };
    setListening(true);
    tick();
    // Speech-like levels: syllables (a quick rise and fall, each with its own loudness) run together into
    // words, with short dips between words and the odd longer breath, so the waves visibly dance.
    const voice = { syllable: 0, length: 0, peak: 0, gap: 0, left: 0 };
    const nextSyllable = () => {
      voice.syllable = 0;
      voice.length = 110 + Math.random() * 170;
      voice.peak = 0.45 + Math.random() * 0.55;
      if (--voice.left <= 0) {
        voice.left = 1 + Math.floor(Math.random() * 4); // syllables in the next word
        voice.gap = Math.random() < 0.15 ? 320 + Math.random() * 260 : 60 + Math.random() * 140;
      }
    };
    nextSyllable();
    demo.current.level = setInterval(() => {
      const STEP = 45;
      if (voice.gap > 0) {
        voice.gap -= STEP;
        follow(level, 0.03 + Math.random() * 0.07);
        return;
      }
      voice.syllable += STEP;
      const p = Math.min(1, voice.syllable / voice.length);
      const envelope = Math.pow(Math.sin(Math.PI * p), 0.7);
      follow(level, Math.min(1, voice.peak * envelope * (0.85 + Math.random() * 0.3)));
      if (p >= 1) nextSyllable();
    }, 45);
    let index = 0;
    const typeNext = () => {
      const state = session.current;
      if (!state.active || !state.attached) return;
      if (index >= words.length) { finish(); return; }
      state.committed = join(state.committed, words[index++]);
      setTextRef.current(join(state.base, state.committed));
      demo.current.word = setTimeout(typeNext, 230 + Math.random() * 260);
    };
    demo.current.word = setTimeout(typeNext, 650);
  }, [finish, level]);

  const toggle = useCallback(() => {
    if (session.current.active) { stop(); return; }
    // The typed-sample preview is for development only (e.g. Expo Go): a release build on a phone without a
    // recognizer must never put words the person didn't say into their message box.
    if (!available) { if (__DEV__) startDemo(); return; }
    void start();
  }, [available, start, startDemo, stop]);

  // Native events. Only this hook's own session is acted on.
  useEffect(() => {
    if (!Speech || !available) return;
    const on = <K extends keyof Events>(name: K, listener: (event: Events[K]) => void) =>
      Speech.addListener(name, listener as never);
    const subs = [
      on('result', (event) => {
        const state = session.current;
        if (!state.active || !state.attached) return;
        const transcript = event.results[0]?.transcript ?? '';
        if (event.isFinal) {
          state.committed = join(state.committed, transcript);
          alternativesRef.current = event.results.slice(1).map((result) => result.transcript).filter(Boolean);
        }
        const spoken = event.isFinal ? state.committed : join(state.committed, transcript);
        setTextRef.current(join(state.base, spoken).slice(0, 4000));
        armSilence(optionsRef.current?.silenceMs ?? SILENCE_MS);
      }),
      on('volumechange', (event) => {
        if (!session.current.active) return;
        follow(level, voiceLevel(event.value));
      }),
      on('error', (event) => {
        const state = session.current;
        if (!state.active) return;
        if (event.error === 'language-not-supported' && !state.retried && state.lang !== 'en-US') {
          // e.g. a recognizer without en-NZ: try once more in US English.
          // Restarted from the 'end' that follows this error, once the recognizer has let go.
          state.retried = true; state.lang = 'en-US'; state.restart = true;
          return;
        }
        finish();
        if (event.error === 'not-allowed') {
          Alert.alert('Microphone is off', 'Allow drink2 to use the microphone and speech recognition to dictate messages.',
            [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } }]);
        } else if (event.error === 'service-not-allowed' || event.error === 'language-not-supported') {
          Alert.alert('Dictation isn’t available', 'Speech recognition isn’t available on this phone right now.');
        }
        // no-speech, network, busy, aborted and the rest: stop quietly and keep what was captured.
      }),
      on('end', () => {
        const state = session.current;
        if (!state.active) return;
        if (state.restart) {
          state.restart = false;
          try { begin(state.lang); return; } catch { /* fall through */ }
        }
        finish();
      }),
    ];
    return () => { subs.forEach((sub) => sub.remove()); };
  }, [armSilence, available, begin, finish, level]);

  // Stop when the app leaves the foreground, the screen loses focus or the composer is disabled, and on unmount.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next !== 'active') detach(); });
    return () => sub.remove();
  }, [detach]);
  useEffect(() => { if (!enabled) detach(); }, [detach, enabled]);
  useEffect(() => () => { if (session.current.active) { try { Speech?.abort(); } catch { /* not running */ } } clearSilence(); clearDemo(); }, []);

  const alternatives = useCallback(() => alternativesRef.current, []);
  return { available, listening, level, toggle, stop, detach, alternatives };
}
