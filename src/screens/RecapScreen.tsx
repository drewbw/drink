import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextStyle, type ViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Unbounded_700Bold, Unbounded_800ExtraBold, useFonts } from '@expo-google-fonts/unbounded';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import Reanimated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import { scheduleOnRN } from 'react-native-worklets';

import HeatwaveStage from '../components/heatwave/HeatwaveStage';
import type { ShareStory } from '../components/heatwave/shareStory';
import { SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { getMoments, type Moment } from '../lib/moments';
import { getMyProfile } from '../lib/profile';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { MONTHS, RECAP_CHEERS, RECAP_FONTS, RECAP_INK, RECAP_SCENES, RECAP_TINTS, WEEKDAYS, getYearRecap, hourLabel, quietYear, recapPersona, recapStanding, recapYear, type RecapPersona, type RecapScene, type YearRecap } from '../lib/recap';
import { duckRecapAudio, playRecapEffect, setRecapMuted, startRecapAudio, stopRecapAudio, useRecapMuted } from '../lib/recapAudio';
import { setNavigationBarContrast } from '../lib/systemBars';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Recap'>;
type Slide = {
  key: string; scene: RecapScene; body: ReactNode;
  /** How long it stays before moving on by itself. */
  seconds?: number;
  /** Offers "Share this story". */
  share?: boolean;
  /** A harder hit of haptics on arrival. */
  burst?: boolean;
};
/** What the slides need from the screen: a type scale for this phone, and a way to make the heat and the phone kick. */
type Stage = { unit: number; land: () => void };

const SLIDE_SECONDS = 6;
const WHITE = '#FFFFFF';
/** The web view Heatwave lives in: fills the screen, never scrolls, charcoal before its first frame. */
const STAGE = { style: { flex: 1, backgroundColor: RECAP_INK }, scrollEnabled: false, bounces: false, overScrollMode: 'never' as const, showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false, setBuiltInZoomControls: false, textZoom: 100 };
const T = RECAP_TINTS;
const F = RECAP_FONTS;
const plural = (n: number, one: string, many = `${one}s`) => n === 1 ? one : many;
const number = (n: number) => n.toLocaleString('en-NZ');
const day = (iso: string) => { try { return new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'long' }).format(new Date(iso)); } catch { return ''; } };

/**
 * drink2 recap: the year as a story, in the manner of Spotify Wrapped. A charcoal page with soft, grainy Heatwave
 * glows at its edges (the React Bits component, unchanged, run by HeatwaveStage as a web page inside the app), and
 * wide heavy type in the middle, one tint per chapter. Tap the right side or Next to go on, the left side to go
 * back, hold to pause, pull down to leave. A single bar at the foot shows how long the slide has left. An original
 * score plays under it all, with a sound for every moment (lib/recapAudio); the speaker button mutes it.
 */
export function RecapScreen({ navigation, route }: Props) {
  const year = route.params?.year ?? recapYear() ?? new Date().getFullYear();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [fontsReady] = useFonts({ Unbounded_700Bold, Unbounded_800ExtraBold });

  const [recap, setRecap] = useState<YearRecap | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setFailed(false);
    getYearRecap(year).then((next) => { if (current) setRecap(next); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [attempt, year]);
  useFocusEffect(useCallback(() => { setNavigationBarContrast(false); return () => setNavigationBarContrast(true); }, []));
  // The score starts once there is a story to show, and stops whenever the story loses the screen.
  const muted = useRecapMuted();
  const ready = recap != null && fontsReady;
  useEffect(() => {
    if (focused && ready) startRecapAudio(); else stopRecapAudio();
  }, [focused, ready]);
  useEffect(() => () => stopRecapAudio(), []);

  const [pulse, setPulse] = useState(0);
  const land = useCallback(() => {
    setPulse((n) => n + 1);
    playRecapEffect('impact');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined);
  }, []);
  const unit = Math.min(width, 430);
  const slides = useMemo(() => recap ? buildSlides(recap, { unit, land }) : [], [land, recap, unit]);
  const last = slides.length - 1;

  // `position` is the story's clock: slide index plus how far through that slide. The bar at the foot draws it.
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const position = useSharedValue(0);
  const holding = useRef(false);
  const clock = useRef<{ through: number; running: { at: number; total: number } | null }>({ through: 0, running: null });
  const stateRef = useRef({ slides, last, reduced, focused });
  stateRef.current = { slides, last, reduced, focused };

  const close = useCallback(() => goBackSafely(navigation), [navigation]);
  const show = useCallback((next: number) => {
    const { slides: all, last: end } = stateRef.current;
    if (!all.length) return;
    const target = Math.max(0, Math.min(end, next));
    indexRef.current = target;
    setIndex(target);
    cancelAnimation(position);
    position.value = target;
    clock.current.through = 0;
    clock.current.running = null;
    playRecapEffect(all[target].burst ? 'shimmer' : 'whoosh');
    void (all[target].burst ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) : Haptics.selectionAsync()).catch(() => undefined);
  }, [position]);
  const auto = useCallback((from: number) => { if (indexRef.current === from && !holding.current) show(from + 1); }, [show]);
  /** Pauses the slide's clock, keeping how far through it was. */
  const pause = useCallback(() => {
    const run = clock.current.running;
    if (run) clock.current.through = Math.min(1, clock.current.through + (Date.now() - run.at) / run.total);
    clock.current.running = null;
    cancelAnimation(position);
  }, [position]);
  /** Runs (or resumes) the slide's clock. */
  const play = useCallback(() => {
    const { slides: all, last: end, reduced: still, focused: showing } = stateRef.current;
    const at = indexRef.current;
    if (!all.length || !showing || holding.current) return;
    if (still) { position.value = at + 1; return; }
    pause();
    const total = (all[at].seconds ?? SLIDE_SECONDS) * 1000;
    clock.current.running = { at: Date.now(), total };
    position.value = withTiming(at + 1, { duration: (1 - clock.current.through) * total, easing: Easing.linear }, (finished) => { if (finished && at < end) scheduleOnRN(auto, at); });
  }, [auto, pause, position]);
  useEffect(() => { if (focused) play(); else pause(); }, [focused, index, pause, play, slides.length]);

  // Gestures arrive from the Heatwave page: hold, then (on a quick tap) where it landed.
  const onHold = useCallback(async (down: boolean) => { holding.current = down; duckRecapAudio(down); if (down) pause(); else play(); }, [pause, play]);
  const onTap = useCallback(async (x: number) => {
    if (x < .28) show(indexRef.current - 1);
    else if (indexRef.current < stateRef.current.last) show(indexRef.current + 1);
    play();
  }, [play, show]);
  const onPull = useCallback(async () => close(), [close]);
  const next = () => { if (indexRef.current < last) show(indexRef.current + 1); };

  const slide = slides[index] as Slide | undefined;
  const scene = RECAP_SCENES[slide?.scene ?? 'mirror'];

  // The share story is drawn by the Heatwave page (lib: components/heatwave/shareStory) from the live heat, once the
  // last slide's swirl has settled; that exact image is shown there and is what "Share this story" sends.
  const [media, setMedia] = useState<StoryMedia | null>(null);
  useEffect(() => {
    let current = true;
    void loadStoryMedia(year).then((next) => { if (current) setMedia(next); }).catch(() => { if (current) setMedia({ photos: [], portrait: null }); });
    return () => { current = false; };
  }, [year]);
  const story = useMemo(() => recap && media ? shareStory(recap, media) : undefined, [media, recap]);
  const [storyRequest, setStoryRequest] = useState(0);
  const [storyImage, setStoryImage] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const pendingShare = useRef(false);
  const onLast = index === last && last > 0;
  useEffect(() => {
    if (!onLast || !focused || !story) return;
    const timer = setTimeout(() => setStoryRequest((n) => n + 1), 900);
    return () => clearTimeout(timer);
  }, [focused, onLast, story]);
  const sendStory = useCallback(async (image: string) => {
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'This phone cannot share images right now.'); return; }
      const file = new File(Paths.cache, `drink2-recap-${year}.jpg`);
      if (file.exists) file.delete();
      file.create();
      file.write(image.slice(image.indexOf(',') + 1), { encoding: 'base64' });
      await Sharing.shareAsync(file.uri, { dialogTitle: `My ${year} drink2 recap`, mimeType: 'image/jpeg', UTI: 'public.jpeg' });
    } catch {
      Alert.alert('Could not share', 'Try again in a moment.');
    } finally {
      setSharing(false);
    }
  }, [year]);
  const onStory = useCallback(async (image: string | null) => {
    setStoryImage(image);
    if (pendingShare.current && image) { pendingShare.current = false; void sendStory(image); }
    else if (pendingShare.current) { pendingShare.current = false; Alert.alert('Could not share', 'Try again in a moment.'); }
  }, [sendStory]);
  const share = () => {
    if (sharing || !recap) return;
    if (storyImage) { void sendStory(storyImage); return; }
    // Not drawn yet: go to the last slide, where it is drawn, and send it as soon as it is.
    pendingShare.current = true;
    if (!onLast) show(last); else setStoryRequest((n) => n + 1);
  };

  const summary = slide?.key === 'summary';
  return <View style={[styles.screen, { backgroundColor: scene.backgroundColor }]}>
    <StatusBar style="light" />
    <View style={StyleSheet.absoluteFill}>
      <HeatwaveStage look={scene} lookKey={slide?.scene ?? 'mirror'} backgroundColor={scene.backgroundColor} paused={reduced || !focused} pulse={pulse} filmGrain={.1} story={story} storyRequest={storyRequest} onStory={onStory} onHold={onHold} onTap={onTap} onPull={onPull} dom={STAGE} />
    </View>

    {slide && fontsReady && !summary ? <View key={slide.key} pointerEvents="none" style={[styles.slide, { paddingTop: insets.top + 76, paddingBottom: insets.bottom + 112 }]}>{slide.body}</View> : null}
    {summary && storyImage ? <Rise key={storyImage.length} order={0} big style={[styles.story, storyBox(width, height, insets)]}>
      <Image source={{ uri: storyImage }} fadeDuration={0} style={[StyleSheet.absoluteFill, styles.storyImage]} />
    </Rise> : null}

    <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 10 }]}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Close recap" onPress={close} style={styles.round}><Ionicons name="arrow-back" size={22} color={WHITE} /></SpringPressable>
      <Text style={styles.wordmark}>drink2{recap?.sample ? <Text style={styles.sample}>  sample</Text> : null}</Text>
      <SpringPressable accessibilityRole="button" accessibilityLabel={muted ? 'Turn the sound on' : 'Mute the sound'} onPress={() => setRecapMuted(!muted)} style={styles.round}><Ionicons name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={21} color={WHITE} /></SpringPressable>
    </View>

    {failed && !recap ? <View style={styles.notice}>
      <Text style={styles.noticeTitle}>Couldn’t load your recap.</Text>
      <Text style={styles.noticeBody}>Check your connection and try again.</Text>
      <SpringPressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={styles.pill}><Text style={styles.pillText}>Try again</Text></SpringPressable>
    </View> : null}

    {slide ? <View pointerEvents="box-none" style={[styles.foot, { paddingBottom: insets.bottom + 18 }]}>
      <View pointerEvents="box-none" style={styles.actions}>
        {index < last ? <Rise order={4} style={styles.next}>
          <Text style={styles.nextLabel}>Next</Text>
          <SpringPressable accessibilityRole="button" accessibilityLabel="Next" onPress={next} style={styles.round}><Ionicons name="arrow-down" size={20} color={WHITE} /></SpringPressable>
        </Rise> : <View style={styles.next} />}
        {slide.share || summary ? <Rise key={`share-${slide.key}`} order={summary ? 6 : 14}>
          <SpringPressable accessibilityRole="button" disabled={sharing} onPress={() => void share()} style={styles.pill}><Text style={styles.pillText}>{sharing ? 'Getting it ready…' : 'Share this story'}</Text></SpringPressable>
        </Rise> : null}
        <View style={styles.next} />
      </View>
      <Progress index={index} position={position} />
    </View> : null}
  </View>;
}

function buildSlides(r: YearRecap, stage: Stage): Slide[] {
  const { unit, land } = stage;
  const first = r.name?.split(/\s+/)[0];
  const persona = recapPersona(r);
  const slides: Slide[] = [{ key: 'intro', scene: 'mirror', seconds: 5, body: <Intro unit={unit} first={first} /> }];

  if (r.drinkers >= 2) slides.push({ key: 'everyone', scene: 'mirror', seconds: 6, body: <>
    <Count value={r.drinkers} unit={unit} tint={T.lavender} size={unit * .15} onLand={land} />
    <Rise order={2}><Sub>people ordered a drink on drink2 this year.</Sub></Rise>
    <Rise order={12}><Sub tint={T.lavender}>You’re next.</Sub></Rise>
  </> });

  if (quietYear(r)) {
    slides.push({ key: 'quiet', scene: 'dusk', seconds: 8, body: <>
      <Rise order={0} big><Heading unit={unit} tint={T.lavender}>A quiet one</Heading></Rise>
      <Rise order={2}><Sub>Nothing on the books this year. Join an event, order a drink, and next December this writes itself.</Sub></Rise>
    </> });
    return slides;
  }

  if (r.drinks > 0) {
    slides.push({ key: 'tally', scene: 'prism', seconds: 4.5, body: <>
      <Rise order={0} big><Heading unit={unit} tint={T.lime}>You drank a lot this year</Heading></Rise>
      <Rise order={4}><Sub>We kept a tally.</Sub></Rise>
    </> });
    const standing = recapStanding(r);
    slides.push({ key: 'drinks', scene: 'prism', seconds: 8.5, share: true, burst: true, body: <>
      <Count value={r.drinks} unit={unit} cheer size={unit * .21} label={plural(r.drinks, 'drink ordered', 'drinks ordered')} onLand={land} />
      {standing != null ? <Rise order={17}><Sub>You’re in the top <B>{standing}%</B> of drinkers, out-drinking <B>{number(r.ahead_of)}</B> {plural(r.ahead_of, 'person', 'people')}.</Sub></Rise> : null}
    </> });
  }

  if (r.peak_hour) {
    const peak = Math.max(...r.months);
    slides.push({ key: 'hour-tease', scene: 'dusk', seconds: 4.5, body: <>
      <Rise order={0} big><Heading unit={unit} tint={T.lavender}>When does your night really start?</Heading></Rise>
      <Rise order={4}><Sub tint={T.lavender}>Let’s find out.</Sub></Rise>
    </> });
    slides.push({ key: 'hour', scene: 'mirror', seconds: 7, share: true, body: <>
      <Rise order={0}><Label unit={unit} tint={T.lavender}>You came alive at</Label></Rise>
      <Rise order={2} big><Big unit={unit} tint={T.lavender} size={unit * .24}>{hourLabel(r.peak_hour.hour)}</Big></Rise>
      <Rise order={5}><Sub>{r.top_weekday ? <>Mostly on <B>{WEEKDAYS[r.top_weekday.day]}s</B>. </> : null}{peak > 0 ? <><B>{MONTHS[r.months.indexOf(peak)]}</B> was your biggest month.</> : null}</Sub></Rise>
    </> });
  }

  if (r.variety >= 3) slides.push({ key: 'variety', scene: 'rainbow', seconds: 4.5, body: <>
    <Rise order={0} big><Heading unit={unit} tint={T.salmon}>{`You jumped between ${number(r.variety)} drinks`}</Heading></Rise>
    <Rise order={4}><Sub tint={T.salmon}>Your bartender must be tired.</Sub></Rise>
  </> });

  if (r.top_drinks.length >= 3) slides.push({ key: 'top-drinks', scene: 'rainbow', seconds: 8.5, share: true, body: <>
    <Rise order={0}><Heading unit={unit} tint={T.salmon} size={unit * .058}>Your top drinks</Heading></Rise>
    <View style={styles.list}>
      <View style={[styles.rule, { backgroundColor: T.salmon }]} />
      {r.top_drinks.map((drink, at) => <Rise key={drink.name} order={2 + at * 1.6}>
        <View style={styles.row}>
          <Text style={styles.rowNumber}>{at + 1}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.55} style={[styles.rowName, display(at === 0 ? unit * .078 : unit * .066)]}>{drink.name}</Text>
          <Text style={styles.rowCount}>{number(drink.count)}</Text>
        </View>
        <View style={[styles.rule, { backgroundColor: T.salmon }]} />
      </Rise>)}
    </View>
  </> });

  if (r.top_spirit) slides.push({ key: 'spirit', scene: 'dusk', seconds: 6.5, share: true, body: <>
    <Rise order={0}><Label unit={unit} tint={T.lime}>Your spirit of the year</Label></Rise>
    <Rise order={2} big><Big unit={unit} tint={T.lime} size={unit * .16} lines={2}>{r.top_spirit.name}</Big></Rise>
    <Rise order={5}><Sub><B>{number(r.top_spirit.count)} {plural(r.top_spirit.count, 'serve')}</B>{r.top_mixer ? <>, usually with <B>{r.top_mixer.name.toLowerCase()}</B></> : null}.</Sub></Rise>
  </> });

  if (r.events > 0) {
    const night = r.biggest_night && r.biggest_night.drinks >= 2 ? r.biggest_night : null;
    slides.push({ key: 'nights', scene: 'neon', seconds: 4.5, body: <>
      <Rise order={0} big><Heading unit={unit} tint={T.cyan}>{`${number(r.events)} ${plural(r.events, 'night')} kept you company`}</Heading></Rise>
      <Rise order={4}><Sub tint={T.cyan}>{night ? 'But one rose above them all.' : r.hosted ? `You hosted ${number(r.hosted)} of them.` : 'Every one of them counted.'}</Sub></Rise>
    </> });
    if (night) slides.push({ key: 'night', scene: 'neon', seconds: 6.5, share: true, burst: true, body: <>
      <Rise order={0}><Label unit={unit} tint={T.cyan}>Your biggest night</Label></Rise>
      <Rise order={2} big><Big unit={unit} tint={T.cyan} size={unit * .11} lines={3}>{night.title}</Big></Rise>
      <Rise order={5}><Sub><B>{day(night.at)}</B>. {number(night.drinks)} drinks{r.hosted ? `, and ${r.hosted === r.events ? 'you hosted every night' : `you hosted ${number(r.hosted)} nights`}` : ''}.</Sub></Rise>
    </> });
  }

  if (r.pours > 0) slides.push({ key: 'bar', scene: 'prism', seconds: 8, share: true, body: <>
    <Count value={r.pours} unit={unit} cheer size={unit * .21} label={plural(r.pours, 'drink poured', 'drinks poured')} onLand={land} />
    {r.people_served > 1 ? <Rise order={17}><Sub>For <B>{number(r.people_served)} people</B>. They owe you one.</Sub></Rise> : null}
  </> });

  const buddy = r.top_buddy && r.top_buddy.count >= 2 ? r.top_buddy : null;
  if (r.top_bartender || buddy) slides.push({ key: 'people', scene: 'dusk', seconds: 8, share: true, body: <>
    <Rise order={0}><Heading unit={unit} tint={T.lavender}>You and your crew had chemistry</Heading></Rise>
    <View style={styles.people}>
      {r.top_bartender ? <Rise order={3}><Person unit={unit} name={r.top_bartender.name} uri={r.top_bartender.avatar_url} line={`Made ${number(r.top_bartender.count)} of your drinks`} /></Rise> : null}
      {buddy ? <Rise order={5}><Person unit={unit} name={buddy.name} uri={buddy.avatar_url} line={`At ${number(buddy.count)} of your events`} /></Rise> : null}
    </View>
    {r.new_friends > 0 ? <Rise order={8}><Sub>Plus <B>{number(r.new_friends)} new {plural(r.new_friends, 'friend')}</B> along the way.</Sub></Rise> : null}
  </> });

  if (r.moments > 0) slides.push({ key: 'moments', scene: 'neon', seconds: 7, share: true, body: <>
    <Count value={r.moments} unit={unit} tint={T.lavender} size={unit * .21} label={plural(r.moments, 'moment shared', 'moments shared')} onLand={land} />
    {r.moment_reactions > 0 ? <Rise order={15}><Sub><B>{number(r.moment_reactions)} {plural(r.moment_reactions, 'reaction')}</B> came back{r.moment_days > 1 ? <>, across <B>{number(r.moment_days)} days</B></> : null}.</Sub></Rise> : null}
  </> });

  slides.push({ key: 'persona', scene: 'mirror', seconds: 7.5, share: true, burst: true, body: <Persona unit={unit} persona={persona} /> });
  slides.push({ key: 'summary', scene: 'swirl', seconds: 30, body: null });
  return slides;
}

/** "drink2", then "Buckle up, Drew". */
function Intro({ unit, first }: { unit: number; first?: string }) {
  const [greeting, setGreeting] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setGreeting(true), 1700); return () => clearTimeout(timer); }, []);
  return greeting
    ? <Rise key="greeting" order={0} big><Heading unit={unit} tint={T.lavender} size={unit * .07} lines={1}>{first ? `Buckle up, ${first}` : 'Buckle up'}</Heading></Rise>
    : <Rise key="brand" order={0} big><Text style={[styles.brand, display(unit * .15)]}>drink2</Text></Rise>;
}

function Persona({ unit, persona }: { unit: number; persona: RecapPersona }) {
  const words = persona.title.split(' ');
  return <>
    <Rise order={0}><Label unit={unit} tint={T.lime}>That makes you</Label></Rise>
    <View style={styles.words}>{words.map((word, at) => <Rise key={`${word}-${at}`} order={2 + at * 1.6} big>
      <Text style={[styles.big, display(unit * .13), { color: T.lime }]}>{word}{at < words.length - 1 ? ' ' : ''}</Text>
    </Rise>)}</View>
    <Rise order={4 + words.length * 1.6}><Sub>{persona.line}</Sub></Rise>
  </>;
}

/** Wide display type with a line box tall enough for every glyph (Android clips outside it); margins keep it tight. */
const display = (size: number): TextStyle => ({ fontSize: size, lineHeight: Math.ceil(size * 1.32), marginVertical: -Math.round(size * .08), letterSpacing: -size * .035 });

function Heading({ unit, tint, size = unit * .062, lines = 4, children }: { unit: number; tint: string; size?: number; lines?: number; children: string }) {
  return <Text numberOfLines={lines} adjustsFontSizeToFit={lines === 1} minimumFontScale={.6} style={[styles.heading, display(size), { color: tint }]}>{children}</Text>;
}
function Label({ unit, tint, children }: { unit: number; tint: string; children: string }) {
  return <Text style={[styles.label, { color: tint, fontSize: unit * .05, lineHeight: Math.ceil(unit * .068) }]}>{children}</Text>;
}
function Big({ unit, tint, size, lines = 1, children }: { unit: number; tint: string; size: number; lines?: number; children: string }) {
  // Never more lines than words: a one-word name ("Bourbon") shrinks to fit rather than spilling a letter onto a second line.
  const words = children.trim().split(/\s+/).length;
  return <Text numberOfLines={Math.max(1, Math.min(lines, words))} adjustsFontSizeToFit minimumFontScale={.45} style={[styles.big, display(size), { color: tint, marginTop: unit * .03 }]}>{children}</Text>;
}
const Sub = ({ tint = WHITE, children }: { tint?: string; children: ReactNode }) => <Text style={[styles.sub, { color: tint }]}>{children}</Text>;
const B = ({ children }: { children: ReactNode }) => <Text style={styles.subBold}>{children}</Text>;

function Person({ unit, name, uri, line }: { unit: number; name: string; uri: string | null; line: string }) {
  return <View style={styles.person}>
    <ProfileAvatar name={name} uri={uri} size={68} />
    <View style={styles.personCopy}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} style={[styles.personName, display(unit * .062)]}>{name}</Text>
      <Text style={styles.personLine}>{line}</Text>
    </View>
  </View>;
}

/** "12,345", on the UI thread. */
function grouped(value: number) {
  'worklet';
  const digits = String(Math.max(0, Math.round(value)));
  let out = '';
  for (let at = 0; at < digits.length; at++) { if (at > 0 && (digits.length - at) % 3 === 0) out += ','; out += digits[at]; }
  return out;
}

/**
 * Wrapped's counter: the number climbs on the UI thread (a native text field the animation writes straight into),
 * with a tick in the hand as it goes; with `cheer`, the word over it and the tint step up as it climbs (Nice, Good
 * job, Bravo, Stupendous). It lands with a punch and a wave of heat. The final number is laid out invisibly
 * underneath, so nothing reflows as it grows.
 */
function Count({ value, unit, size, tint, cheer = false, label, onLand }: { value: number; unit: number; size: number; tint?: string; cheer?: boolean; label?: string; onLand: () => void }) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(reduced ? value : 0);
  const punch = useSharedValue(1);
  const lastTick = useSharedValue(0);
  const [step, setStep] = useState(reduced && cheer ? RECAP_CHEERS.length - 1 : 0);
  const tick = useCallback(() => { playRecapEffect('tick'); void Haptics.selectionAsync().catch(() => undefined); }, []);
  const stepUp = useCallback((next: number) => { setStep(next); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); }, []);
  useEffect(() => {
    if (reduced) { shown.value = value; return; }
    shown.value = 0;
    shown.value = withDelay(420, withTiming(value, { duration: Math.min(2600, 1600 + value * 3), easing: Easing.bezier(.16, 1, .3, 1) }, (finished) => {
      if (!finished) return;
      punch.value = withSequence(withTiming(1.08, { duration: 110, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 10, stiffness: 240, mass: .6 }));
      scheduleOnRN(onLand);
    }));
    return () => { cancelAnimation(shown); cancelAnimation(punch); };
  }, [onLand, punch, reduced, shown, value]);
  useAnimatedReaction(() => Math.round(shown.value), (now, was) => {
    if (was == null || now === was || now >= value) return;
    const at = Date.now();
    if (at - lastTick.value < 75) return;
    lastTick.value = at;
    scheduleOnRN(tick);
  });
  const marks = RECAP_CHEERS.map((cheerStep) => cheerStep.at);
  useAnimatedReaction(() => {
    if (!cheer || value <= 0) return 0;
    const through = shown.value / value;
    let next = 0;
    for (let at = 0; at < marks.length; at++) if (through >= marks[at]) next = at;
    return next;
  }, (now, was) => { if (was != null && now !== was) scheduleOnRN(stepUp, now); });
  const props = useAnimatedProps(() => { const text = grouped(shown.value); return { text, defaultValue: text } as never; });
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: punch.value }] }));
  const color = cheer ? RECAP_CHEERS[step].tint : tint ?? WHITE;
  const fitted = Math.min(size, (unit - 64) / (number(value).length * .82));
  const type = [styles.big, display(fitted), { color, fontVariant: ['tabular-nums' as const] }];
  return <View style={styles.count}>
    {cheer ? <Rise order={0}><Label unit={unit} tint={color}>{RECAP_CHEERS[step].word}</Label></Rise> : null}
    <Rise order={1} big>
      <Reanimated.View accessible accessibilityLabel={number(value)} style={[styles.countPivot, pop]}>
        <Text style={[type, { opacity: 0 }]}>{number(value)}</Text>
        <AnimatedInput editable={false} caretHidden pointerEvents="none" underlineColorAndroid="transparent" importantForAccessibility="no" allowFontScaling={false} defaultValue={reduced ? number(value) : '0'} animatedProps={props} style={[StyleSheet.absoluteFill, type, styles.countInput]} />
      </Reanimated.View>
    </Rise>
    {label ? <Rise order={2}><Heading unit={unit} tint={color}>{label}</Heading></Rise> : null}
  </View>;
}
const AnimatedInput = Reanimated.createAnimatedComponent(TextInput);

/** The share story on the last slide: as large as fits between the top buttons and the Share button, at 9:16. */
function storyBox(width: number, height: number, insets: { top: number; bottom: number }) {
  const room = height - (insets.top + 66) - (insets.bottom + 92);
  const h = Math.min(room, (width - 24) * 16 / 9);
  return { top: insets.top + 66, width: h * 9 / 16, height: h };
}

/** Fades up into place, one after another. `big` adds a slight swell for headlines. */
function Rise({ order = 0, big = false, style, children }: { order?: number; big?: boolean; style?: React.ComponentProps<typeof Reanimated.View>['style']; children: ReactNode }) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { shown.value = 1; return; }
    shown.value = withDelay(160 + order * 130, withTiming(1, { duration: big ? 820 : 640, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(shown);
  }, [big, order, reduced, shown]);
  const motion = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * (big ? 18 : 12) }, { scale: big ? .96 + .04 * shown.value : 1 }] }));
  return <Reanimated.View style={[style, motion]}>{children}</Reanimated.View>;
}

/** Wrapped's single bar at the foot: how far through this slide the story is. */
function Progress({ index, position }: { index: number; position: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0, Math.min(1, position.value - index)) }] }));
  return <View style={styles.track}><Reanimated.View style={[styles.trackFill, fill]} /></View>;
}

type StoryMedia = { photos: string[]; portrait: string | null };

/**
 * The pictures for the share story: your own Moments from the year (photos, or a video's still), most reacted to
 * first, then newest; and your profile picture for when there are none.
 */
async function loadStoryMedia(year: number): Promise<StoryMedia> {
  const [archive, recent, me] = await Promise.all([
    getMoments('archive').catch(() => ({ posts: [] as Moment[] })),
    getMoments('mine').catch(() => ({ posts: [] as Moment[] })),
    getMyProfile().catch(() => ({ profile: null })),
  ]);
  const seen = new Set<string>();
  const photos = [...archive.posts, ...recent.posts]
    .filter((post) => post.is_mine && !seen.has(post.id) && seen.add(post.id) && new Date(post.published_at).getFullYear() === year)
    .sort((a, b) => (b.reaction_count ?? 0) - (a.reaction_count ?? 0) || b.published_at.localeCompare(a.published_at))
    .map((post) => post.kind === 'photo' ? post.media_url || post.thumbnail_url : post.thumbnail_url)
    .filter(Boolean)
    .slice(0, 4);
  return { photos, portrait: me.profile?.avatar_url ?? null };
}

/** What the share story says: Wrapped's grid of four, as plain data for the Heatwave page to draw. */
function shareStory(r: YearRecap, media: StoryMedia): ShareStory {
  const cells: ShareStory['cells'] = [];
  const favourite = r.top_drinks[0];
  if (favourite) cells.push({ label: 'Top Drink', value: favourite.name, note: [{ text: number(favourite.count), bold: true }, { text: ` ${plural(favourite.count, 'order')}` }] });
  if (r.top_spirit) cells.push({ label: 'Top Spirit', value: r.top_spirit.name, note: [{ text: number(r.top_spirit.count), bold: true }, { text: ` ${plural(r.top_spirit.count, 'serve')}` }] });
  const standing = recapStanding(r);
  if (r.drinks > 0) cells.push({ label: 'Drinks', value: number(r.drinks), note: standing != null ? [{ text: 'Top ' }, { text: `${standing}%`, bold: true }, { text: ' drinker' }] : [{ text: number(r.variety), bold: true }, { text: ' different' }] });
  if (r.peak_hour) cells.push({ label: 'Prime Time', value: hourLabel(r.peak_hour.hour), note: r.top_weekday ? [{ text: 'Mostly ' }, { text: `${WEEKDAYS[r.top_weekday.day]}s`, bold: true }] : undefined });
  if (cells.length < 4 && r.events > 0) cells.push({ label: 'Nights Out', value: number(r.events), note: r.hosted ? [{ text: number(r.hosted), bold: true }, { text: ' hosted' }] : undefined });
  if (cells.length < 4 && r.moments > 0) cells.push({ label: 'Moments', value: number(r.moments), note: [{ text: number(r.moment_reactions), bold: true }, { text: ' reactions' }] });
  if (!cells.length) cells.push({ label: 'Your Year', value: 'A quiet one' });
  return {
    tint: T.lavender, ink: '#1C1C1E', cells: cells.slice(0, 4),
    photos: media.photos, portrait: media.portrait,
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  slide: { flex: 1, paddingHorizontal: 32, alignItems: 'stretch', justifyContent: 'center' },

  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#00000059', alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: WHITE, fontFamily: fonts.extraBold, fontSize: 19, letterSpacing: -.8 },
  sample: { color: '#FFFFFF80', fontFamily: fonts.medium, fontSize: 11, letterSpacing: 0 },

  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, gap: 16 },
  actions: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', minHeight: 64 },
  next: { width: 52, alignItems: 'center', gap: 6 },
  nextLabel: { color: '#FFFFFFB3', fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  pill: { height: 48, borderRadius: 24, paddingHorizontal: 26, backgroundColor: WHITE, alignItems: 'center', justifyContent: 'center' },
  pillText: { color: '#121212', fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 },
  track: { height: 3, borderRadius: 2, backgroundColor: '#FFFFFF40', overflow: 'hidden' },
  trackFill: { flex: 1, backgroundColor: WHITE, transformOrigin: 'left center' },

  brand: { color: WHITE, fontFamily: F.display, textAlign: 'center' },
  heading: { fontFamily: F.display, textAlign: 'center' },
  label: { fontFamily: F.displayBold, textAlign: 'center', letterSpacing: -.3 },
  big: { fontFamily: F.display, textAlign: 'center', includeFontPadding: false },
  sub: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 16, paddingHorizontal: 6 },
  subBold: { fontFamily: fonts.extraBold },
  words: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 },

  count: { alignItems: 'center' },
  countPivot: { alignSelf: 'center', marginVertical: 10 },
  countInput: { padding: 0, margin: 0, includeFontPadding: false, textAlignVertical: 'center', textAlign: 'center', backgroundColor: 'transparent' },

  list: { marginTop: 22 },
  rule: { height: StyleSheet.hairlineWidth * 2, opacity: .7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  rowNumber: { width: 18, color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 18, lineHeight: 24 },
  rowName: { flex: 1, color: '#F7E6E1', fontFamily: F.display, includeFontPadding: false },
  rowCount: { color: '#FFFFFFB3', fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },

  people: { marginTop: 24, gap: 18 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  personCopy: { flex: 1, minWidth: 0 },
  personName: { color: WHITE, fontFamily: F.display, includeFontPadding: false },
  personLine: { color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, marginTop: 2 },

  story: { position: 'absolute', alignSelf: 'center', borderRadius: 14, overflow: 'hidden' },
  storyImage: { borderRadius: 14 },

  notice: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 30 },
  noticeTitle: { color: WHITE, fontFamily: fonts.medium, fontSize: 26, letterSpacing: -1, textAlign: 'center' },
  noticeBody: { color: '#FFFFFFB3', fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, textAlign: 'center', marginTop: 10, marginBottom: 24 },
});
