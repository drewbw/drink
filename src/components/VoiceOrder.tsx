import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation, Easing, FadeIn, FadeInDown, FadeOut, interpolateColor, LinearTransition,
  useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { CocktailArtwork } from './DrinkArtwork';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { SpringPressable } from './Motion';
import { SuccessTick } from './SuccessTick';
import { ALCOHOL_CATALOG, buildBarMenu, drinkSpec, getCachedEventBar, getEventBar, MIXER_CATALOG, WATER_CATALOG, type BarItem } from '../lib/bar';
import { useDictation } from '../lib/dictation';
import { createDrinkRequest, newOrderKey } from '../lib/drinks';
import { errorText } from '../lib/errors';
import { getGuestFullMenu } from '../lib/events';
import { useReducedMotion } from '../lib/motionPreferences';
import { playSound } from '../lib/sounds';
import { applyVoiceStock, readVoiceStock, type StockChange } from '../lib/voiceStock';
import { matchPerson, readVoiceOrder, sampleOrder, voiceServe, voiceVocabulary, VoiceOrderError, type VoiceMode, type VoiceOrder } from '../lib/voiceOrder';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const COUNTDOWN_MS = 4000;

// ---------------------------------------------------------------------------------------------
// The entry point: the secondary partner to the ink "Request a drink" button. Same height and
// corner, the app's soft surface and a black mic. Nothing else.
// ---------------------------------------------------------------------------------------------

export function VoiceOrderButton({ onPress, variant = 'tile', accessibilityLabel = 'Order by voice' }: { onPress: () => void; variant?: 'tile' | 'icon'; accessibilityLabel?: string }) {
  const tile = variant === 'tile';
  return <SpringPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint="Say your drink and we’ll put the order in" onPress={onPress} scaleTo={.94} style={tile ? s.tile : s.iconButton}>
    <Ionicons name="mic-outline" size={tile ? 23 : 20} color={colors.ink} />
  </SpringPressable>;
}

// ---------------------------------------------------------------------------------------------
// The flow: listen → read it → "Look right??" with a 3 second fuse → sent.
// ---------------------------------------------------------------------------------------------

type Phase = 'loading' | 'listening' | 'thinking' | 'who' | 'confirm' | 'sending' | 'sent' | 'error';

/** Development preview (no recognizer): bar-team runs alternate between naming someone and not, so both paths show. */
let previewRun = 0;

export function VoiceOrderSheet({ visible, onClose, eventId, mode, people = [], fullMenu = false, onSent }: {
  visible: boolean;
  onClose: () => void;
  eventId: string;
  /** Guests order for themselves; the bar team logs a walk-up (and "for Sam" picks who it's for). */
  mode: VoiceMode;
  people?: string[];
  fullMenu?: boolean;
  onSent?: () => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>('loading');
  const [stock, setStock] = useState<BarItem[]>(() => getCachedEventBar(eventId) ?? []);
  const [unrestricted, setUnrestricted] = useState(fullMenu);
  const [transcript, setTranscript] = useState('');
  const [order, setOrder] = useState<VoiceOrder | null>(null);
  const [message, setMessage] = useState('');
  const textRef = useRef('');
  const heardRef = useRef(false);
  const [demoText, setDemoText] = useState('');
  const [nameHeard, setNameHeard] = useState('');
  const nameRef = useRef('');
  const nameStarted = useRef(false);
  const sendKey = useRef<string | null>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  /**
   * Bumped on open, close and every new listen: an answer, start or close timer from an earlier session is ignored,
   * so a cancelled order can never come back and send itself.
   */
  const [session, setSession] = useState(0);
  const sessionRef = useRef(0);
  const closed = useRef(true);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextSession = () => { sessionRef.current += 1; setSession(sessionRef.current); clearTimeout(doneTimer.current); return sessionRef.current; };
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(doneTimer.current); }; }, []);
  const startFailed = useCallback(() => {
    if (!alive.current || closed.current) return;
    setMessage('Couldn’t start the microphone. Check drink2 can use it, then try again.'); setPhase('error');
  }, []);

  const menu = useMemo(() => buildBarMenu(stock, mode === 'guest' && unrestricted, true), [mode, stock, unrestricted]);
  const vocabulary = useMemo(() => [...voiceVocabulary(menu), ...(mode === 'bar' ? people.slice(0, 40) : [])], [menu, mode, people]);
  const dictation = useDictation({
    getText: () => textRef.current,
    setText: (next) => { textRef.current = next; setTranscript(next); },
    enabled: visible && phase === 'listening',
    options: { contextualStrings: vocabulary, silenceMs: 1400, maxAlternatives: 3, demoText: demoText || sampleOrder(menu), onStartFailed: startFailed },
  });
  // Effects read the recognizers through refs: the hook returns a new object every render, and depending on it
  // would cancel a pending start whenever anything re-renders (a realtime update, a new people list).
  const dictationRef = useRef(dictation); dictationRef.current = dictation;
  // Asking "who's it for?" by voice: a second, short session that only listens for a name.
  const firstNames = useMemo(() => people.map((person) => person.split(' ')[0]).filter(Boolean), [people]);
  const previewRef = useRef({ menu, names: firstNames, bar: mode === 'bar' });
  previewRef.current = { menu, names: firstNames, bar: mode === 'bar' };
  const nameDictation = useDictation({
    getText: () => nameRef.current,
    setText: (next) => { nameRef.current = next; setNameHeard(next); },
    enabled: visible && phase === 'who',
    options: { contextualStrings: people.slice(0, 60), silenceMs: 900, maxAlternatives: 3, demoText: firstNames[(previewRun + 1) % Math.max(1, firstNames.length)] ?? 'Sam', onStartFailed: startFailed },
  });
  const nameDictationRef = useRef(nameDictation); nameDictationRef.current = nameDictation;

  const listen = useCallback(() => {
    nextSession();
    textRef.current = ''; setTranscript(''); setOrder(null); setMessage(''); heardRef.current = false;
    nameRef.current = ''; setNameHeard(''); nameStarted.current = false;
    // A new order is a new ticket: never reuse the key of one that may already have reached the bar.
    sendKey.current = null; sending.current = false;
    // Preview only: every other bar-team run names someone, the rest leave it out to show "Who's it for?".
    // Read through a ref so this stays stable: the open effect depends on it and must not re-run on menu loads.
    const { menu: current, names, bar } = previewRef.current;
    const named = bar && previewRun++ % 2 === 0 && names.length > 0;
    setDemoText(named ? `${sampleOrder(current)} for ${names[previewRun % names.length]}` : sampleOrder(current));
    setPhase('listening');
  }, []);

  // Open: load this event's menu, then start listening straight away.
  useEffect(() => {
    if (!visible) return;
    closed.current = false; nextSession();
    sendKey.current = null; sending.current = false;
    setPhase('loading');
    let active = true;
    void Promise.all([getEventBar(eventId), mode === 'guest' ? getGuestFullMenu(eventId).catch(() => fullMenu) : Promise.resolve(false)])
      .then(([bar, open]) => { if (active) { setStock(bar); setUnrestricted(open); listen(); } })
      .catch(() => { if (active) { if (getCachedEventBar(eventId)) listen(); else { setMessage('Couldn’t load the menu. Check your connection.'); setPhase('error'); } } });
    return () => { active = false; };
  }, [eventId, fullMenu, listen, mode, visible]);

  // Each listening session starts the recognizer once (marked started only when it actually fires).
  useEffect(() => {
    if (!visible || phase !== 'listening') return;
    const timer = setTimeout(() => {
      if (heardRef.current || closed.current || dictationRef.current.listening) return;
      heardRef.current = true;
      dictationRef.current.toggle();
    }, 260);
    return () => clearTimeout(timer);
  }, [phase, session, visible]);

  // When the recognizer stops (silence, or Done), read what was said.
  const wasListening = useRef(false);
  useEffect(() => {
    if (dictation.listening) { wasListening.current = true; return; }
    if (!wasListening.current || phase !== 'listening') return;
    wasListening.current = false;
    // Stopped by closing the sheet: nothing to read, and nothing to spend a voice request on.
    if (closed.current) return;
    const said = textRef.current.trim();
    if (!said) { setMessage('Didn’t hear anything. Tap to try again.'); setPhase('error'); return; }
    setPhase('thinking');
    const asked = sessionRef.current;
    void readVoiceOrder({ eventId, transcript: said, alternatives: dictation.alternatives(), menu, mode, people })
      .then((next) => {
        if (!alive.current || closed.current || sessionRef.current !== asked) return;
        setOrder(next);
        // The bar team logs drinks for someone: no name heard means we ask before anything is sent.
        setPhase(mode === 'bar' && !next.forName ? 'who' : 'confirm');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      })
      .catch((error) => { if (!alive.current || closed.current || sessionRef.current !== asked) return; setMessage(error instanceof VoiceOrderError ? error.message : 'Something went wrong. Try again?'); setPhase('error'); });
  }, [dictation, eventId, menu, mode, people, phase]);

  const choose = useCallback((name: string) => {
    nameDictation.detach();
    setOrder((current) => current ? { ...current, forName: name } : current);
    setPhase('confirm');
  }, [nameDictation]);

  // "Who's it for?" listens straight away; when the name session ends, snap it to someone at the event.
  useEffect(() => {
    if (!visible || phase !== 'who') return;
    const timer = setTimeout(() => {
      if (nameStarted.current || closed.current || nameDictationRef.current.listening) return;
      nameStarted.current = true;
      nameDictationRef.current.toggle();
    }, 420);
    return () => clearTimeout(timer);
  }, [phase, session, visible]);
  const nameWasListening = useRef(false);
  useEffect(() => {
    if (nameDictation.listening) { nameWasListening.current = true; return; }
    if (!nameWasListening.current || phase !== 'who') return;
    nameWasListening.current = false;
    const said = nameRef.current.replace(/[.,!?]/g, '').replace(/^(it'?s|its|for|that'?s|this is)\s+/i, '').trim();
    if (!said) return;
    const match = [said, ...nameDictation.alternatives()].map((value) => matchPerson(value, people)).find(Boolean);
    choose(match ?? said.split(' ').slice(0, 2).map((word) => word.replace(/^./, (c) => c.toUpperCase())).join(' '));
  }, [choose, nameDictation, people, phase]);

  const send = useCallback(async () => {
    if (!order || sending.current || order.outOfStock) return;
    sending.current = true;
    setPhase('sending');
    const asked = sessionRef.current;
    sendKey.current ??= newOrderKey();
    try {
      await createDrinkRequest(eventId, {
        name: order.name, alcohol: order.alcohol, mixer: order.mixer, mixer2: order.mixer2, strength: order.strength,
        notes: [order.notes, 'Ordered by voice'].filter(Boolean).join('\n'),
        clientOrderKey: sendKey.current, fulfilmentMode: 'delivery', serve: voiceServe(order),
        ...(mode === 'bar' ? { forName: order.forName?.trim() || 'Walk-up', unassigned: true } : {}),
      });
      if (!alive.current) return;
      onSent?.();
      if (closed.current || sessionRef.current !== asked) return;
      playSound('success');
      setPhase('sent');
      doneTimer.current = setTimeout(() => { if (alive.current && sessionRef.current === asked) onClose(); }, 1700);
    } catch (error) {
      sending.current = false;
      if (!alive.current) return;
      setMessage(`Couldn’t send it: ${errorText(error)}`);
      setPhase('error');
    }
  }, [eventId, mode, onClose, onSent, order]);

  const close = () => { closed.current = true; nextSession(); dictation.detach(); nameDictation.detach(); onClose(); };

  return <SmoothModal visible={visible} onRequestClose={close} transparent motion="sheet">
    <View style={s.scrim}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <View style={[s.sheet, { minHeight: Math.min(620, height * .72), marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <View style={s.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={close} style={s.close}><Ionicons name="close" size={18} color="#FFFFFF" /></Pressable>
        </View>

        <View style={s.stage}>
          {phase === 'loading' ? <ActivityIndicator color="#FFFFFF" />
            : phase === 'listening' || phase === 'thinking' ? <Listening key="listen" thinking={phase === 'thinking'} level={dictation.level} transcript={transcript} hint={sampleOrder(menu)} mode={mode} onDone={() => dictation.stop()} />
              : phase === 'who' && order ? <WhoFor key="who" order={order} people={people} heard={nameHeard} listening={nameDictation.listening} level={nameDictation.level} onMic={() => { nameStarted.current = true; nameDictation.toggle(); }} onPick={choose} />
              : phase === 'confirm' && order ? <Confirm key="confirm" order={order} transcript={transcript} mode={mode} onSend={() => void send()} onRedictate={listen} />
                : phase === 'sending' ? <Animated.View entering={FadeIn} style={s.center}><ActivityIndicator color="#FFFFFF" size="large" /><Text style={s.status}>Sending to the bar…</Text></Animated.View>
                  : phase === 'sent' && order ? <Animated.View entering={FadeIn.duration(200)} style={s.center}>
                    <SuccessTick size={96} color="#FFFFFF" tickColor={colors.ink} haptic />
                    <Animated.Text entering={FadeInDown.delay(380).duration(420)} style={s.sentTitle}>Sent to the bar</Animated.Text>
                    <Animated.Text entering={FadeInDown.delay(460).duration(420)} style={s.sentBody}>{order.name}{mode === 'bar' && order.forName ? ` for ${order.forName}` : ''}</Animated.Text>
                  </Animated.View>
                    : <Animated.View entering={FadeIn} style={s.center}>
                      <View style={s.errorIcon}><Ionicons name="mic-off-outline" size={26} color="#FFFFFF" /></View>
                      <Text style={s.errorText}>{message || 'Didn’t catch that.'}</Text>
                      <SpringPressable accessibilityRole="button" onPress={listen} style={s.retry}><Ionicons name="mic" size={17} color={colors.ink} /><Text style={s.retryText}>Try again</Text></SpringPressable>
                    </Animated.View>}
        </View>
      </View>
    </View>
  </SmoothModal>;
}

// ---------------------------------------------------------------------------------------------

/** Each bar's share of the voice, so the waveform peaks in the middle like a real voice meter. */
const BARS = [.42, .66, .86, 1, .86, .66, .42];
const BAR_MAX = 56, BAR_MIN = 5;

function Listening({ thinking, level, transcript, hint, mode, onDone, prompt, status = 'Reading your order' }: { thinking: boolean; level: SharedValue<number>; transcript: string; hint: string; mode: VoiceMode; onDone: () => void; prompt?: string; status?: string }) {
  const reduced = useReducedMotion();
  const clock = useSharedValue(0);
  const settle = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    clock.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.linear }), -1);
    return () => cancelAnimation(clock);
  }, [clock, reduced]);
  useEffect(() => { settle.value = withTiming(thinking ? 1 : 0, { duration: 320, easing: Easing.out(Easing.cubic) }); }, [settle, thinking]);
  const said = transcript.trim();
  return <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)} style={s.listen}>
    <View style={s.meter}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.bars}>
        {BARS.map((weight, index) => <Bar key={index} index={index} weight={weight} level={level} clock={clock} settle={settle} />)}
      </View>
      <View pointerEvents="none" style={s.dots}>
        {[0, 1, 2].map((index) => <Dot key={index} index={index} clock={clock} settle={settle} />)}
      </View>
    </View>

    <View style={s.words}>
      {said ? <WordFlow text={said} dim={thinking} />
        : <>
          <Text style={s.prompt}>{prompt ?? (mode === 'bar' ? 'Say the drink and who it’s for' : 'Say your order')}</Text>
          <Text style={s.hint}>“{hint}”</Text>
        </>}
      <Text style={[s.status, { opacity: thinking ? 1 : 0 }]}>{status}</Text>
    </View>

    <Pressable accessibilityRole="button" accessibilityLabel="Done speaking" disabled={thinking} onPress={onDone} style={({ pressed }) => [s.stop, thinking && s.stopIdle, pressed && { transform: [{ scale: .94 }] }]}>
      <View style={s.stopGlyph} />
    </Pressable>
  </Animated.View>;
}

/** How many of the latest words stay on screen; older ones leave from the top as you keep talking. */
const WORD_WINDOW = 22;

/**
 * Each word lands on its own: it fades up from a few points below and settles with a soft spring,
 * while the words already there glide to make room (the line re-centres and wraps smoothly). A word
 * the recognizer corrects mid-sentence gets a new key, so only that word re-settles.
 */
const wordIn = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 12 }, { scale: .92 }] },
    animations: {
      opacity: withTiming(1, { duration: 280, easing: Easing.out(Easing.quad) }),
      transform: [{ translateY: withSpring(0, { damping: 15, stiffness: 190, mass: .7 }) }, { scale: withSpring(1, { damping: 14, stiffness: 210, mass: .7 }) }],
    },
  };
};
const wordGlide = LinearTransition.springify().damping(22).stiffness(240).mass(.8);

function WordFlow({ text, dim }: { text: string; dim: boolean }) {
  const words = text.split(/\s+/).filter(Boolean);
  const offset = Math.max(0, words.length - WORD_WINDOW);
  return <View accessible accessibilityLabel={text} accessibilityLiveRegion="polite" style={s.wordWrap}>
    {words.slice(offset).map((word, index) => <Animated.Text key={`${offset + index}:${word}`} entering={wordIn} layout={wordGlide} style={[s.word, dim && s.wordDim]}>{word}</Animated.Text>)}
  </View>;
}

function Bar({ index, weight, level, clock, settle }: { index: number; weight: number; level: SharedValue<number>; clock: SharedValue<number>; settle: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    // At rest a slow travelling ripple; with a voice the bars rise to the level, centre bars most.
    const idle = (Math.sin((clock.value * 2 + index / BARS.length) * Math.PI * 2) * .5 + .5) * 7;
    const voice = level.value * (BAR_MAX - BAR_MIN) * weight;
    const height = BAR_MIN + Math.max(idle * (1 - level.value), voice);
    return { height: height * (1 - settle.value) + BAR_MIN * settle.value, opacity: 1 - settle.value };
  });
  return <Animated.View style={[s.bar, style]} />;
}

function Dot({ index, clock, settle }: { index: number; clock: SharedValue<number>; settle: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const wave = Math.sin((clock.value * 2 - index * .18) * Math.PI * 2) * .5 + .5;
    return { opacity: settle.value * (.3 + wave * .7), transform: [{ scale: .85 + wave * .25 }] };
  });
  return <Animated.View style={[s.dot, style]} />;
}

// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// "Who's it for?": asked when the bartender didn't say a name. Tap someone, Walk-up, or just say it.
// ---------------------------------------------------------------------------------------------

function WhoFor({ order, people, heard, listening, level, onMic, onPick }: { order: VoiceOrder; people: string[]; heard: string; listening: boolean; level: SharedValue<number>; onMic: () => void; onPick: (name: string) => void }) {
  const names = useMemo(() => [...new Set(people.map((person) => person.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 24), [people]);
  const ring = useAnimatedStyle(() => ({ opacity: listening ? .18 + level.value * .5 : 0, transform: [{ scale: 1 + level.value * .45 }] }));
  return <Animated.View entering={FadeIn.duration(240)} exiting={FadeOut.duration(140)} style={s.who}>
    <View style={s.whoTop}>
      <Animated.Text entering={FadeInDown.duration(380)} style={s.lookRight}>Who’s it for?</Animated.Text>
      <Animated.Text entering={FadeInDown.delay(60).duration(380)} numberOfLines={1} style={s.whoOrder}>{order.name}</Animated.Text>
    </View>
    <View style={s.whoHeard}>{heard.trim() ? <WordFlow text={heard.trim()} dim={false} /> : <Text style={s.hint}>{listening ? 'Say their name' : 'Tap a name, or say it'}</Text>}</View>
    <Animated.View entering={FadeInDown.delay(120).duration(420)} style={s.whoChips}>
      {names.map((name) => <Pressable key={name} accessibilityRole="button" accessibilityLabel={`For ${name}`} onPress={() => onPick(name)} style={({ pressed }) => [s.whoChip, pressed && s.whoChipPressed]}>
        <Text numberOfLines={1} style={s.whoChipText}>{name}</Text>
      </Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel="Walk-up" onPress={() => onPick('Walk-up')} style={({ pressed }) => [s.whoChip, s.whoWalkup, pressed && s.whoChipPressed]}>
        <Text style={[s.whoChipText, s.whoWalkupText]}>Walk-up</Text>
      </Pressable>
    </Animated.View>
    <View style={s.whoMicWrap}>
      <Animated.View pointerEvents="none" style={[s.whoMicRing, ring]} />
      <Pressable accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Say the name'} onPress={onMic} style={({ pressed }) => [s.stop, pressed && { transform: [{ scale: .94 }] }]}>
        {listening ? <View style={s.stopGlyph} /> : <Ionicons name="mic" size={24} color={colors.ink} />}
      </Pressable>
    </View>
  </Animated.View>;
}

function Confirm({ order, transcript, mode, onSend, onRedictate }: { order: VoiceOrder; transcript: string; mode: VoiceMode; onSend: () => void; onRedictate: () => void }) {
  const fuse = useSharedValue(0);
  const pulse = useSharedValue(1);
  const seconds = COUNTDOWN_MS / 1000;
  const [left, setLeft] = useState(seconds);
  const [paused, setPaused] = useState(false);
  const fired = useRef(false);
  const remaining = useRef(COUNTDOWN_MS);
  // Held in a ref: a parent re-render hands over a new onSend, and that must never restart the fuse.
  const sendRef = useRef(onSend); sendRef.current = onSend;
  const fire = useCallback(() => { if (!fired.current) { fired.current = true; sendRef.current(); } }, []);
  const live = !order.outOfStock && !paused;

  // The clock: one tick every 100 ms while running, a buzz and a pulse on each whole second.
  useEffect(() => {
    if (!live) { cancelAnimation(fuse); return; }
    fuse.value = withTiming(1, { duration: remaining.current, easing: Easing.linear });
    const timer = setInterval(() => {
      const before = Math.ceil(remaining.current / 1000);
      remaining.current = Math.max(0, remaining.current - 100);
      const after = Math.ceil(remaining.current / 1000);
      if (remaining.current <= 0) { clearInterval(timer); fire(); return; }
      if (after !== before) {
        setLeft(after);
        void Haptics.impactAsync(after === 1 ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        pulse.value = withSequence(withTiming(1.18, { duration: 90 }), withSpring(1, { damping: 9, stiffness: 260 }));
      }
    }, 100);
    return () => clearInterval(timer);
  }, [fire, fuse, live, pulse]);

  const togglePause = () => {
    if (order.outOfStock || fired.current) return;
    void Haptics.selectionAsync().catch(() => undefined);
    setPaused((current) => !current);
  };

  const R = 11, C = 2 * Math.PI * R;
  const drain = useAnimatedStyle(() => ({ width: `${(1 - fuse.value) * 100}%` }));
  const ring = useAnimatedProps(() => ({ strokeDashoffset: C * fuse.value, stroke: interpolateColor(fuse.value, [0, .7, 1], [colors.ink, colors.ink, '#E5484D']) }));
  const number = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  const chips = [
    order.alcohol ? (order.strength === 'strong' ? 'Strong' : order.strength === 'light' ? 'Light' : 'Standard pour') : 'Alcohol free',
    order.shape === 'beer' || order.shape === 'wine' || order.shape === 'flute' ? null : order.ice ? 'Ice' : 'No ice',
    mode === 'bar' ? `For ${order.forName?.trim() || 'Walk-up'}` : null,
    order.notes,
  ].filter(Boolean) as string[];
  const spec = drinkSpec({ alcohol: order.alcohol, mixer: order.mixer, mixer_2: order.mixer2 });

  return <Animated.View entering={FadeIn.duration(220)} style={s.confirm}>
    {/* Tapping anywhere on the popup (other than its buttons) pauses or resumes the countdown. */}
    <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Resume countdown' : 'Pause countdown'} disabled={order.outOfStock} onPress={togglePause} style={s.pauseArea}>
      <Animated.Text entering={FadeInDown.duration(380)} style={s.lookRight}>Look right??</Animated.Text>
      <Animated.View entering={FadeInDown.delay(60).duration(420).springify().damping(18)} style={[s.card, paused && s.cardPaused]}>
        <View style={s.cardTop}>
          <View style={s.art}><CocktailArtwork name={order.name} tint={order.tint} height={92} ice={order.ice} shape={order.shape === 'beer' ? 'beer' : order.shape === 'highball' ? 'highball' : undefined} /></View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} style={s.drink}>{order.name}</Text>
            {spec && spec !== order.name ? <Text numberOfLines={1} style={s.spec}>{spec}</Text> : null}
            <View style={s.chips}>{chips.map((chip) => <View key={chip} style={s.chip}><Text style={s.chipText}>{chip}</Text></View>)}</View>
          </View>
        </View>
        <View style={s.heardRow}><Ionicons name="mic-outline" size={13} color={colors.muted} /><Text numberOfLines={2} style={s.heard}>“{transcript.trim()}”</Text></View>
      </Animated.View>
    </Pressable>

    {order.outOfStock ? <Animated.View entering={FadeIn.delay(200)} style={s.oos}><Ionicons name="alert-circle" size={18} color="#FF6B6D" /><Text style={s.oosText}>That’s run out behind the bar</Text></Animated.View>
      : <Animated.View entering={FadeInDown.delay(140).duration(360)} style={s.sendWrap}>
        <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Looks good, send it' : `Looks good. Sending in ${left}`} onPress={() => { cancelAnimation(fuse); fire(); }} style={({ pressed }) => [s.send, pressed && { transform: [{ scale: .97 }] }]}>
          <Animated.View pointerEvents="none" style={[s.sendDrain, drain]} />
          <Text style={s.sendText}>Looks good</Text>
          <View style={s.sendTimer}>
            <Svg width={30} height={30} style={StyleSheet.absoluteFill}>
              <Circle cx={15} cy={15} r={R} stroke={colors.ink} strokeOpacity={.12} strokeWidth={2.4} fill="none" />
              <AnimatedCircle cx={15} cy={15} r={R} strokeWidth={2.4} strokeLinecap="round" fill="none" strokeDasharray={`${C} ${C}`} animatedProps={ring} rotation={-90} origin="15, 15" />
            </Svg>
            {paused ? <Ionicons name="pause" size={11} color={colors.ink} /> : <Animated.Text style={[s.sendCount, number]}>{left}</Animated.Text>}
          </View>
        </Pressable>
      </Animated.View>}

    <SpringPressable accessibilityRole="button" onPress={onRedictate} style={s.redictate}>
      <Ionicons name="mic" size={17} color="#FFFFFF" />
      <Text style={s.redictateText}>Redictate</Text>
    </SpringPressable>
  </Animated.View>;
}


// ---------------------------------------------------------------------------------------------
// Voice to stock: say what's on the bar, check the list, update.
// ---------------------------------------------------------------------------------------------

const STOCK_SAMPLE = 'Three bottles of vodka, a dozen cokes and we’re out of tonic';
const STOCK_WORDS = [...ALCOHOL_CATALOG, ...MIXER_CATALOG, ...WATER_CATALOG].map((entry) => entry.name).concat(['dozen', 'half a dozen', 'slab', 'bottles', 'cans', 'out of']).slice(0, 100);

type StockPhase = 'listening' | 'thinking' | 'confirm' | 'saving' | 'saved' | 'error';

export function VoiceStockSheet({ visible, onClose, eventId, stock, onSaved }: { visible: boolean; onClose: () => void; eventId: string; stock: BarItem[]; onSaved?: () => void }) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<StockPhase>('listening');
  const [transcript, setTranscript] = useState('');
  const [changes, setChanges] = useState<StockChange[]>([]);
  const [message, setMessage] = useState('');
  const textRef = useRef('');
  const started = useRef(false);
  const wasListening = useRef(false);
  const alive = useRef(true);
  const saving = useRef(false);
  // Same session guard as the order sheet: answers and timers from a closed or restarted session are ignored.
  const [session, setSession] = useState(0);
  const sessionRef = useRef(0);
  const closed = useRef(true);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextSession = () => { sessionRef.current += 1; setSession(sessionRef.current); clearTimeout(doneTimer.current); return sessionRef.current; };
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(doneTimer.current); }; }, []);
  const startFailed = useCallback(() => {
    if (!alive.current || closed.current) return;
    setMessage('Couldn’t start the microphone. Check drink2 can use it, then try again.'); setPhase('error');
  }, []);
  const dictation = useDictation({
    getText: () => textRef.current,
    setText: (next) => { textRef.current = next; setTranscript(next); },
    enabled: visible && phase === 'listening',
    options: { contextualStrings: STOCK_WORDS, silenceMs: 1800, maxAlternatives: 3, demoText: STOCK_SAMPLE, onStartFailed: startFailed },
  });
  const dictationRef = useRef(dictation); dictationRef.current = dictation;
  const listen = useCallback(() => {
    nextSession();
    textRef.current = ''; setTranscript(''); setChanges([]); setMessage(''); started.current = false; saving.current = false;
    setPhase('listening');
  }, []);
  useEffect(() => { if (visible) { closed.current = false; listen(); } }, [listen, visible]);
  // Starts once per session; marked started only when the timer actually fires, so a re-render can't cancel it.
  useEffect(() => {
    if (!visible || phase !== 'listening') return;
    const timer = setTimeout(() => {
      if (started.current || closed.current || dictationRef.current.listening) return;
      started.current = true;
      dictationRef.current.toggle();
    }, 260);
    return () => clearTimeout(timer);
  }, [phase, session, visible]);
  useEffect(() => {
    if (dictation.listening) { wasListening.current = true; return; }
    if (!wasListening.current || phase !== 'listening') return;
    wasListening.current = false;
    if (closed.current) return;
    const said = textRef.current.trim();
    if (!said) { setMessage('Didn’t hear anything. Tap to try again.'); setPhase('error'); return; }
    setPhase('thinking');
    const asked = sessionRef.current;
    void readVoiceStock({ eventId, transcript: said, alternatives: dictation.alternatives(), stock })
      .then((next) => { if (alive.current && !closed.current && sessionRef.current === asked) { setChanges(next); setPhase('confirm'); } })
      .catch((error) => { if (alive.current && !closed.current && sessionRef.current === asked) { setMessage(error instanceof VoiceOrderError ? error.message : 'Something went wrong. Try again?'); setPhase('error'); } });
  }, [dictation, eventId, phase, stock]);

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    const asked = sessionRef.current;
    setPhase('saving');
    try {
      await applyVoiceStock(eventId, stock, changes);
      if (!alive.current) return;
      onSaved?.();
      if (closed.current || sessionRef.current !== asked) return;
      playSound('success');
      setPhase('saved');
      doneTimer.current = setTimeout(() => { if (alive.current && sessionRef.current === asked) onClose(); }, 1500);
    } catch (error) {
      saving.current = false;
      if (!alive.current || closed.current || sessionRef.current !== asked) return;
      setMessage(`Couldn’t update stock: ${errorText(error)}`);
      setPhase('error');
    }
  };
  const close = () => { closed.current = true; nextSession(); dictation.detach(); onClose(); };

  return <SmoothModal visible={visible} onRequestClose={close} transparent motion="sheet">
    <View style={s.scrim}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <View style={[s.sheet, { minHeight: Math.min(620, height * .72), marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <View style={s.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={close} style={s.close}><Ionicons name="close" size={18} color="#FFFFFF" /></Pressable>
        </View>
        <View style={s.stage}>
          {phase === 'listening' || phase === 'thinking' ? <Listening key="listen" thinking={phase === 'thinking'} level={dictation.level} transcript={transcript} hint={STOCK_SAMPLE} mode="bar" prompt="Say what’s on the bar" status="Counting it up" onDone={() => dictation.stop()} />
            : phase === 'confirm' ? <Animated.View entering={FadeIn.duration(220)} style={s.confirm}>
              <Animated.Text entering={FadeInDown.duration(380)} style={s.lookRight}>Look right??</Animated.Text>
              <Animated.View entering={FadeInDown.delay(60).duration(420).springify().damping(18)} style={s.stockCard}>
                {changes.map((change, index) => <View key={`${change.kind}:${change.key}`} style={[s.stockRow, index > 0 && s.stockRule]}>
                  <Text numberOfLines={1} style={s.stockName}>{change.name}</Text>
                  {change.after === 0 ? <View style={s.stockOut}><Text style={s.stockOutText}>Out</Text></View>
                    : <Text style={s.stockCount}>{change.isNew ? <Text style={s.stockNew}>New  </Text> : <Text style={s.stockBefore}>{change.before}  →  </Text>}{change.after}</Text>}
                </View>)}
                <View style={s.heardRow}><Ionicons name="mic-outline" size={13} color={colors.muted} /><Text numberOfLines={2} style={s.heard}>“{transcript.trim()}”</Text></View>
              </Animated.View>
              <Animated.View entering={FadeInDown.delay(140).duration(360)} style={s.sendWrap}>
                <Pressable accessibilityRole="button" onPress={() => void save()} style={({ pressed }) => [s.send, pressed && { transform: [{ scale: .97 }] }]}>
                  <Text style={s.sendText}>Update stock</Text>
                </Pressable>
              </Animated.View>
              <SpringPressable accessibilityRole="button" onPress={listen} style={s.redictate}><Ionicons name="mic" size={17} color="#FFFFFF" /><Text style={s.redictateText}>Redictate</Text></SpringPressable>
            </Animated.View>
              : phase === 'saving' ? <Animated.View entering={FadeIn} style={s.center}><ActivityIndicator color="#FFFFFF" size="large" /><Text style={s.status}>Updating the bar…</Text></Animated.View>
                : phase === 'saved' ? <Animated.View entering={FadeIn.duration(200)} style={s.center}>
                  <SuccessTick size={96} color="#FFFFFF" tickColor={colors.ink} haptic />
                  <Animated.Text entering={FadeInDown.delay(380).duration(420)} style={s.sentTitle}>Stock updated</Animated.Text>
                  <Animated.Text entering={FadeInDown.delay(460).duration(420)} style={s.sentBody}>{changes.length} {changes.length === 1 ? 'line' : 'lines'} changed</Animated.Text>
                </Animated.View>
                  : <Animated.View entering={FadeIn} style={s.center}>
                    <View style={s.errorIcon}><Ionicons name="mic-off-outline" size={26} color="#FFFFFF" /></View>
                    <Text style={s.errorText}>{message || 'Didn’t catch that.'}</Text>
                    <SpringPressable accessibilityRole="button" onPress={listen} style={s.retry}><Ionicons name="mic" size={17} color={colors.ink} /><Text style={s.retryText}>Try again</Text></SpringPressable>
                  </Animated.View>}
        </View>
      </View>
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  tile: { width: 60, height: 60, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scrim: { ...FLOATING_HOST, backgroundColor: '#0B0B0D99' },
  sheet: { ...FLOATING_SHEET, backgroundColor: '#0E0E10', paddingHorizontal: 22, paddingTop: 10, paddingBottom: 10 },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF33', marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1, justifyContent: 'center', paddingVertical: 18 },
  center: { alignItems: 'center', justifyContent: 'center' },
  listen: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingTop: 24, paddingBottom: 6 },
  meter: { height: BAR_MAX + 8, alignItems: 'center', justifyContent: 'center' },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wordWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'baseline', maxWidth: 340 },
  word: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 26, lineHeight: 34, letterSpacing: -.8, marginHorizontal: 3.5 },
  wordDim: { color: '#7E8088' },
  bar: { width: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  dots: { position: 'absolute', flexDirection: 'row', gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF' },
  words: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  stop: { width: 68, height: 68, borderRadius: 34, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  stopIdle: { opacity: .25 },
  stopGlyph: { width: 20, height: 20, borderRadius: 5, backgroundColor: colors.ink },
  transcript: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 26, lineHeight: 34, letterSpacing: -.8, textAlign: 'center' },
  transcriptDim: { color: '#7E8088' },
  prompt: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 26, letterSpacing: -.8, textAlign: 'center' },
  hint: { color: '#6F717A', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 10, maxWidth: 300 },
  status: { color: '#8E9098', fontFamily: fonts.medium, fontSize: 13, marginTop: 14 },
  confirm: { alignItems: 'center' },
  lookRight: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 32, letterSpacing: -1.2 },
  card: { alignSelf: 'stretch', borderRadius: 26, backgroundColor: '#FFFFFF', padding: 14, marginTop: 18 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  art: { width: 96, height: 104, borderRadius: 18, backgroundColor: '#F2F1E9', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  drink: { color: colors.ink, fontFamily: fonts.bold, fontSize: 21, lineHeight: 26, letterSpacing: -.6 },
  spec: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5, marginTop: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8 },
  chip: { borderRadius: 999, backgroundColor: colors.surface, paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  heardRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, marginTop: 12, paddingTop: 10, paddingHorizontal: 2 },
  heard: { flex: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 12, fontStyle: 'italic' },
  pauseArea: { alignSelf: 'stretch', alignItems: 'center' },
  cardPaused: { opacity: .92 },
  sendWrap: { alignSelf: 'stretch', marginTop: 22 },
  send: { minHeight: 60, borderRadius: 999, backgroundColor: '#FFFFFF', overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  sendDrain: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#E9E9E4' },
  sendText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  sendTimer: { position: 'absolute', right: 15, width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  sendCount: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 12, fontVariant: ['tabular-nums'] },
  who: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, paddingBottom: 6 },
  whoTop: { alignItems: 'center' },
  whoOrder: { color: '#8E9098', fontFamily: fonts.medium, fontSize: 15, marginTop: 6 },
  whoHeard: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  whoChips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 4, marginTop: 6 },
  whoChip: { minHeight: 40, maxWidth: 200, borderRadius: 999, backgroundColor: '#FFFFFF14', paddingHorizontal: 16, justifyContent: 'center' },
  whoChipPressed: { backgroundColor: '#FFFFFF2E' },
  whoChipText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 14 },
  whoWalkup: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#FFFFFF2E' },
  whoWalkupText: { color: '#B9BAC1' },
  whoMicWrap: { width: 68, height: 68, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  whoMicRing: { position: 'absolute', width: 68, height: 68, borderRadius: 34, backgroundColor: '#FFFFFF' },
  stockCard: { alignSelf: 'stretch', borderRadius: 26, backgroundColor: '#FFFFFF', paddingHorizontal: 18, paddingTop: 6, paddingBottom: 14, marginTop: 18 },
  stockRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stockRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  stockName: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 15.5, letterSpacing: -.3 },
  stockCount: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 17, letterSpacing: -.4, fontVariant: ['tabular-nums'] },
  stockBefore: { color: colors.faint, fontFamily: fonts.semibold },
  stockNew: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },
  stockOut: { borderRadius: 999, backgroundColor: '#FDECEC', paddingHorizontal: 10, paddingVertical: 4 },
  stockOutText: { color: '#C2373C', fontFamily: fonts.bold, fontSize: 12 },
  oos: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 120, marginTop: 10 },
  oosText: { color: '#FF8C8E', fontFamily: fonts.semibold, fontSize: 14 },
  redictate: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, minWidth: 170, borderRadius: 999, borderWidth: 1, borderColor: '#FFFFFF33', paddingHorizontal: 24, marginTop: 12 },
  redictateText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15 },
  sentTitle: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 26, letterSpacing: -.9, marginTop: 22 },
  sentBody: { color: '#B9BAC1', fontFamily: fonts.medium, fontSize: 14, marginTop: 6, textAlign: 'center' },
  errorIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  errorText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24, textAlign: 'center', marginTop: 18, maxWidth: 300 },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50, borderRadius: 999, backgroundColor: '#FFFFFF', paddingHorizontal: 26, marginTop: 22 },
  retryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
});
