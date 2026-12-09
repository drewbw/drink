import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions, type TextStyle, type ViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import { scheduleOnRN } from 'react-native-worklets';

import HeatwaveStage from '../components/heatwave/HeatwaveStage';
import { IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { MONTHS, RECAP_INK, RECAP_LOOKS, WEEKDAYS, getYearRecap, hourLabel, quietYear, recapPersona, recapStanding, recapYear, type RecapLook, type RecapPersona, type YearRecap } from '../lib/recap';
import { setNavigationBarContrast } from '../lib/systemBars';
import { bigVolume, useVolumeUnit } from '../lib/units';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Recap'>;
type Side = 'top' | 'bottom';
type Slide = { key: string; look: RecapLook; side: Side; seconds?: number; /** A harder hit of heat and haptics on arrival. */ burst?: boolean; body: ReactNode };
/** What a slide needs from the screen: a type scale for this phone, and a way to make the canvas and the phone kick. */
type Stage = { unit: number; land: () => void };

const SLIDE_SECONDS = 6.5;
/** The web view Heatwave lives in: fills the screen, never scrolls, ink before its first frame. */
const STAGE = { style: { flex: 1, backgroundColor: RECAP_INK }, scrollEnabled: false, bounces: false, overScrollMode: 'never' as const, showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false, setBuiltInZoomControls: false, textZoom: 100 };
const WHITE = '#FFFFFF';
const day = (iso: string) => { try { return new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'long' }).format(new Date(iso)); } catch { return ''; } };
const plural = (n: number, one: string, many = `${one}s`) => n === 1 ? one : many;
const number = (n: number) => n.toLocaleString('en-NZ');

/**
 * drink2 recap: the year as a story. The React Bits Heatwave component sits behind every slide (HeatwaveStage runs
 * it, unchanged, as a web page inside the app) and each chapter brings its own look, grown out of its source; the
 * words rise in over it. Tap the right side to go on, the left to go back, hold to pause (the heat follows your
 * finger while you do), pull down to leave. The touches land on Heatwave itself, which reports them back here.
 */
export function RecapScreen({ navigation, route }: Props) {
  const year = route.params?.year ?? recapYear() ?? new Date().getFullYear();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  useVolumeUnit();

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

  const [pulse, setPulse] = useState(0);
  const land = useCallback(() => {
    setPulse((n) => n + 1);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  }, []);
  const unit = Math.min(width, 430);
  const slides = useMemo(() => recap ? buildSlides(recap, { unit, land }) : [], [land, recap, unit]);
  const last = slides.length - 1;

  // `position` is the story's clock: slide index plus how far through that slide. The bar at the top draws it.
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
    const slide = all[target];
    void (slide.burst ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) : Haptics.selectionAsync()).catch(() => undefined);
  }, [position]);
  const auto = useCallback((from: number) => { if (indexRef.current === from && !holding.current) show(from + 1); }, [show]);
  /** Runs (or resumes) the current slide's clock. How far through the slide it is, is kept here, not read back. */
  const pause = useCallback(() => {
    const run = clock.current.running;
    if (run) clock.current.through = Math.min(1, clock.current.through + (Date.now() - run.at) / run.total);
    clock.current.running = null;
    cancelAnimation(position);
  }, [position]);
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

  // Gestures arrive from the Heatwave page, a moment after the finger: hold, then (on a quick tap) where it landed.
  const onHold = useCallback(async (down: boolean) => {
    holding.current = down;
    if (down) pause(); else play();
  }, [pause, play]);
  const onTap = useCallback(async (x: number) => {
    if (x < .28) show(indexRef.current - 1);
    else if (indexRef.current < stateRef.current.last) show(indexRef.current + 1);
    play();
  }, [play, show]);
  const onPull = useCallback(async () => close(), [close]);

  const slide = slides[index] as Slide | undefined;
  const look = RECAP_LOOKS[slide?.look ?? 'intro'];
  const side: Side = slide?.side ?? 'bottom';

  // Sharing: the canvas cannot be photographed with the words, so its current frame is laid under them as a
  // picture for the moment the poster is captured.
  const poster = useRef<ViewInstance>(null);
  const [sharing, setSharing] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [flat, setFlat] = useState(false);
  const shotReady = useRef<(() => void) | null>(null);
  const [shotRequest, setShotRequest] = useState(0);
  const shotTaken = useRef<((image: string | null) => void) | null>(null);
  const onShot = useCallback(async (image: string | null) => { shotTaken.current?.(image); }, []);
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'This phone cannot share images right now.'); return; }
      const frame = await new Promise<string | null>((resolve) => { shotTaken.current = resolve; setShotRequest((n) => n + 1); setTimeout(() => resolve(null), 2500); });
      shotTaken.current = null;
      if (frame) {
        const loaded = new Promise<void>((resolve) => { shotReady.current = resolve; setTimeout(resolve, 1500); });
        setShot(frame);
        await loaded;
      } else setFlat(true); // No frame to lay under the words: the poster goes out on plain ink.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const file = await captureRef(poster, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(file, { dialogTitle: `My ${year} drink2 recap`, mimeType: 'image/png', UTI: 'public.png' });
    } catch {
      Alert.alert('Could not share', 'Try again in a moment.');
    } finally {
      shotReady.current = null;
      setShot(null);
      setFlat(false);
      setSharing(false);
    }
  };

  return <View style={styles.screen}>
    <StatusBar style="light" />
    <View style={StyleSheet.absoluteFill}>
      <HeatwaveStage look={look} lookKey={slide?.look ?? 'intro'} backgroundColor={RECAP_INK} paused={reduced || !focused} pulse={pulse} shot={shotRequest} onHold={onHold} onTap={onTap} onPull={onPull} onShot={onShot} dom={STAGE} />
    </View>
    <View ref={poster} collapsable={false} pointerEvents="none" style={[StyleSheet.absoluteFill, flat && styles.posterBacking]}>
      {shot ? <Image source={{ uri: shot }} fadeDuration={0} onLoad={() => shotReady.current?.()} onError={() => shotReady.current?.()} style={StyleSheet.absoluteFill} /> : null}
      <Veil side="top" on={side === 'top'} />
      <Veil side="bottom" on={side === 'bottom'} />
      {slide ? <View key={slide.key} pointerEvents="none" style={[styles.slide, side === 'top' ? { paddingTop: insets.top + 104 } : { justifyContent: 'flex-end', paddingBottom: insets.bottom + 84 }]}>{slide.body}</View> : null}
    </View>

    <View pointerEvents="box-none" style={[styles.chrome, { paddingTop: insets.top + 10 }]}>
      <View pointerEvents="none" style={styles.segments}>{slides.map((item, at) => <Segment key={item.key} at={at} position={position} />)}</View>
      <View pointerEvents="box-none" style={styles.header}>
        <Text style={styles.wordmark}>drink2<Text style={styles.wordmarkQuiet}>  recap{recap?.sample ? '  ·  sample data' : ''}</Text></Text>
        <IconButton accessibilityLabel="Close recap" name="close" size={24} color={WHITE} onPress={close} style={styles.close} />
      </View>
    </View>

    {failed && !recap ? <View style={styles.notice}>
      <Text style={styles.noticeTitle}>Couldn’t load your recap.</Text>
      <Text style={styles.noticeBody}>Check your connection and try again.</Text>
      <SpringPressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={styles.primary}><Text style={styles.primaryText}>Try again</Text></SpringPressable>
    </View> : null}

    {slide?.key === 'summary' ? <Rise order={7} style={[styles.actions, { bottom: insets.bottom + 18 }]}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Share your recap" disabled={sharing} onPress={() => void share()} style={[styles.primary, styles.grow]}><Ionicons name="share-outline" size={18} color={RECAP_INK} /><Text style={styles.primaryText}>{sharing ? 'Getting it ready' : 'Share'}</Text></SpringPressable>
      <SpringPressable accessibilityRole="button" onPress={close} style={styles.secondary}><Text style={styles.secondaryText}>Done</Text></SpringPressable>
    </Rise> : null}
  </View>;
}

function buildSlides(r: YearRecap, stage: Stage): Slide[] {
  const { unit } = stage;
  const first = r.name?.split(/\s+/)[0];
  const persona = recapPersona(r);
  const slides: Slide[] = [{
    key: 'intro', look: 'intro', side: 'bottom', seconds: 5.5,
    body: <>
      <Rise order={0}><Kicker>drink2 recap</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .42}>{r.year}</Giant></Rise>
      <Rise order={2}><Line>{first ? `${first}, your year in drinks is ready.` : 'Your year in drinks is ready.'}</Line></Rise>
      <Rise order={5}><Text style={styles.hint}>Tap to keep going. Hold to pause.</Text></Rise>
    </>,
  }];
  if (quietYear(r)) {
    slides.push({ key: 'quiet', look: 'drinks', side: 'top', body: <>
      <Rise order={0}><Kicker>{`Your ${r.year}`}</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .19} lines={2}>A quiet one.</Giant></Rise>
      <Rise order={2}><Line>Nothing on the books this year. Join an event, order a drink, and next December this writes itself.</Line></Rise>
    </> });
    return slides;
  }

  if (r.drinks > 0) {
    const volume = bigVolume(r.litres);
    slides.push({ key: 'drinks', look: 'drinks', side: 'top', body: <>
      <Rise order={0}><Kicker>This year you had</Kicker></Rise>
      <Rise order={1} big><Count value={r.drinks} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
      <Rise order={2}><Sub unit={unit}>{plural(r.drinks, 'drink')}</Sub></Rise>
      <Rise order={3}><Line>That is <Strong>{volume.value} {volume.noun}</Strong>{r.variety > 1 ? <> across <Strong>{r.variety}</Strong> different orders</> : null}.</Line></Rise>
    </> });
  }

  const favourite = r.top_drinks[0];
  if (favourite) slides.push({ key: 'top-drink', look: 'topDrink', side: 'top', body: <>
    <Rise order={0}><Kicker>One drink ran your year</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .17} lines={3}>{favourite.name}</Giant></Rise>
    <Rise order={2}><Line>Ordered <Strong>{number(favourite.count)} {plural(favourite.count, 'time')}</Strong>.</Line></Rise>
    {r.first_drink ? <Rise order={3}><Line quiet>First order of the year: {r.first_drink.name}, {day(r.first_drink.at)}.</Line></Rise> : null}
  </> });

  if (r.top_drinks.length >= 3) slides.push({ key: 'top-five', look: 'topFive', side: 'top', seconds: 7.5, body: <>
    <Rise order={0}><Kicker>{`Your top ${['', '', '', 'three', 'four', 'five'][r.top_drinks.length]}`}</Kicker></Rise>
    <View style={styles.ranks}>{r.top_drinks.map((drink, at) => <Rise key={drink.name} order={1 + at * 1.2} style={styles.rank}>
      <Text style={[styles.rankNumber, at === 0 && styles.rankNumberFirst]}>{at + 1}</Text>
      <Text numberOfLines={2} style={[styles.rankName, at === 0 && { fontSize: unit * .082, lineHeight: unit * .092, letterSpacing: -unit * .003 }]}>{drink.name}</Text>
      <Text style={styles.rankCount}>{number(drink.count)}</Text>
    </Rise>)}</View>
  </> });

  if (r.top_spirit) slides.push({ key: 'spirit', look: 'spirit', side: 'top', body: <>
    <Rise order={0}><Kicker>Your spirit</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .21} lines={2}>{r.top_spirit.name}</Giant></Rise>
    <Rise order={2}><Line><Strong>{number(r.top_spirit.count)} {plural(r.top_spirit.count, 'serve')}</Strong>{r.top_mixer ? <>, usually with <Strong>{r.top_mixer.name.toLowerCase()}</Strong></> : null}.</Line></Rise>
    {r.zero_proof > 0 ? <Rise order={3}><Line quiet>{number(r.zero_proof)} of your drinks had no alcohol at all.</Line></Rise> : null}
  </> });
  else if (r.drinks > 0 && r.zero_proof >= r.drinks) slides.push({ key: 'spirit', look: 'spirit', side: 'top', body: <>
    <Rise order={0}><Kicker>Your spirit</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .21} lines={2}>Zero proof</Giant></Rise>
    <Rise order={2}><Line>Every single drink, alcohol free.</Line></Rise>
  </> });

  if (r.peak_hour) {
    const peak = Math.max(...r.months);
    const month = r.months.indexOf(peak);
    slides.push({ key: 'rhythm', look: 'rhythm', side: 'top', seconds: 7.5, body: <>
      <Rise order={0}><Kicker>Your hour</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .3}>{hourLabel(r.peak_hour.hour)}</Giant></Rise>
      {r.top_weekday ? <Rise order={2}><Line>Most of it happened on a <Strong>{WEEKDAYS[r.top_weekday.day]}</Strong>.</Line></Rise> : null}
      {peak > 0 ? <>
        <Bars months={r.months} peak={peak} />
        <Rise order={6}><Line quiet>{MONTHS[month]} was your biggest month.</Line></Rise>
      </> : null}
    </> });
  }

  if (r.events > 0) slides.push({ key: 'nights', look: 'nights', side: 'bottom', body: <>
    <Rise order={0}><Kicker>Your nights</Kicker></Rise>
    <Rise order={1} big><Count value={r.events} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.events, 'event')}</Sub></Rise>
    {r.hosted > 0 ? <Rise order={3}><Line>You hosted <Strong>{r.hosted === r.events ? (r.events === 1 ? 'it' : 'every one') : number(r.hosted)}</Strong>{r.hosted === r.events ? '' : ' of them'}.</Line></Rise> : null}
    {r.biggest_night && r.biggest_night.drinks >= 2 ? <Rise order={4}><Line quiet>Biggest night: {r.biggest_night.title}, {day(r.biggest_night.at)}. {number(r.biggest_night.drinks)} drinks.</Line></Rise> : null}
  </> });

  if (r.pours > 0) slides.push({ key: 'bar', look: 'bar', side: 'top', body: <>
    <Rise order={0}><Kicker>Behind the bar</Kicker></Rise>
    <Rise order={1} big><Count value={r.pours} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.pours, 'drink')} poured</Sub></Rise>
    {r.people_served > 1 ? <Rise order={3}><Line>For <Strong>{number(r.people_served)} people</Strong>. They owe you one.</Line></Rise> : null}
  </> });

  const buddy = r.top_buddy && r.top_buddy.count >= 2 ? r.top_buddy : null;
  if (r.top_bartender || buddy || r.new_friends > 0) slides.push({ key: 'people', look: 'people', side: 'bottom', seconds: 7.5, body: <>
    <Rise order={0}><Kicker>Your people</Kicker></Rise>
    {r.top_bartender ? <Rise order={1}><Friend unit={unit} name={r.top_bartender.name} uri={r.top_bartender.avatar_url} label={`made ${number(r.top_bartender.count)} of your drinks`} /></Rise> : null}
    {buddy ? <Rise order={2.4}><Friend unit={unit} name={buddy.name} uri={buddy.avatar_url} label={`was at ${number(buddy.count)} of your events`} /></Rise> : null}
    {r.new_friends > 0 ? <Rise order={4}><Line>And <Strong>{number(r.new_friends)} new {plural(r.new_friends, 'friend')}</Strong> along the way.</Line></Rise> : null}
  </> });

  if (r.moments > 0) slides.push({ key: 'moments', look: 'moments', side: 'top', body: <>
    <Rise order={0}><Kicker>Your moments</Kicker></Rise>
    <Rise order={1} big><Count value={r.moments} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.moments, 'moment')} shared</Sub></Rise>
    {r.moment_reactions > 0 ? <Rise order={3}><Line><Strong>{number(r.moment_reactions)} {plural(r.moment_reactions, 'reaction')}</Strong> came back{r.moment_days > 1 ? <>, across <Strong>{number(r.moment_days)} days</Strong></> : null}.</Line></Rise> : null}
    {r.photos > 0 ? <Rise order={4}><Line quiet>Plus {number(r.photos)} event {plural(r.photos, 'photo')}.</Line></Rise> : null}
  </> });

  const standing = recapStanding(r);
  if (standing != null) slides.push({ key: 'standing', look: 'standing', side: 'top', burst: true, body: <>
    <Rise order={0}><Kicker>Across drink2</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .25} lines={2}>{`Top ${standing}%`}</Giant></Rise>
    <Rise order={2}><Line>of everyone who ordered a drink this year.</Line></Rise>
  </> });

  slides.push({ key: 'persona', look: 'persona', side: 'top', burst: true, seconds: 7.5, body: <>
    <Rise order={0}><Kicker>That makes you</Kicker></Rise>
    <Rise order={2} big><Giant size={unit * .19} lines={3}>{persona.title}</Giant></Rise>
    <Rise order={4}><Line>{persona.line}</Line></Rise>
  </> });

  slides.push({ key: 'summary', look: 'summary', side: 'top', body: <Summary recap={r} persona={persona} unit={unit} /> });
  return slides;
}

/** The last slide, and the picture that gets shared. */
function Summary({ recap: r, persona, unit }: { recap: YearRecap; persona: RecapPersona; unit: number }) {
  const cells: Array<{ label: string; value: string; wide?: boolean }> = [];
  if (r.drinks > 0) cells.push({ label: 'Drinks', value: number(r.drinks) });
  if (r.events > 0) cells.push({ label: 'Events', value: number(r.events) });
  if (r.pours > 0) cells.push({ label: 'Poured', value: number(r.pours) });
  if (r.top_spirit) cells.push({ label: 'Spirit', value: r.top_spirit.name });
  if (r.moments > 0 && cells.length % 2) cells.push({ label: 'Moments', value: number(r.moments) });
  if (r.top_drinks[0]) cells.push({ label: 'Top drink', value: r.top_drinks[0].name, wide: true });
  return <>
    <Rise order={0}><Kicker>{`drink2 recap ${r.year}`}</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .15} lines={2}>{persona.title}</Giant></Rise>
    {r.name ? <Rise order={2}><Line quiet>{r.name}</Line></Rise> : null}
    <View style={styles.cells}>{cells.map((cell, at) => <Rise key={cell.label} order={3 + at * .7} style={[styles.cell, cell.wide && styles.cellWide]}>
      <Text style={styles.cellLabel}>{cell.label.toUpperCase()}</Text>
      <Text numberOfLines={cell.wide ? 2 : 1} adjustsFontSizeToFit minimumFontScale={.6} style={[styles.cellValue, { fontSize: unit * .092, lineHeight: unit * .104, letterSpacing: -unit * .004 }]}>{cell.value}</Text>
    </Rise>)}</View>
    <Rise order={7}><Text style={styles.site}>drink2.co</Text></Rise>
  </>;
}

/** A soft wash of ink behind the words, on whichever half they sit. Fades across when the words change sides. */
function Veil({ side, on }: { side: Side; on: boolean }) {
  const shown = useSharedValue(on ? 1 : 0);
  useEffect(() => { shown.value = withTiming(on ? 1 : 0, { duration: 520, easing: Easing.inOut(Easing.cubic) }); }, [on, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  return <Reanimated.View pointerEvents="none" style={[styles.veil, side === 'top' ? { top: 0 } : { bottom: 0 }, style]}>
    <LinearGradient colors={[`${RECAP_INK}B3`, `${RECAP_INK}66`, `${RECAP_INK}00`]} locations={[0, .5, 1]} start={{ x: .5, y: side === 'top' ? 0 : 1 }} end={{ x: .5, y: side === 'top' ? 1 : 0 }} style={StyleSheet.absoluteFill} />
  </Reanimated.View>;
}

/** One bar of the story clock: full once passed, filling while its slide plays. */
function Segment({ at, position }: { at: number; position: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0, Math.min(1, position.value - at)) }] }));
  return <View style={styles.segment}><Reanimated.View style={[styles.segmentFill, fill]} /></View>;
}

/** Words rise into place one after another. `big` adds a slight swell for the headline. */
function Rise({ order = 0, big = false, style, children }: { order?: number; big?: boolean; style?: React.ComponentProps<typeof Reanimated.View>['style']; children: ReactNode }) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { shown.value = 1; return; }
    shown.value = withDelay(140 + order * 130, withTiming(1, { duration: big ? 760 : 620, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(shown);
  }, [big, order, reduced, shown]);
  const motion = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * (big ? 34 : 22) }, { scale: big ? .93 + .07 * shown.value : 1 }] }));
  return <Reanimated.View style={[style, motion]}>{children}</Reanimated.View>;
}

/** The headline number counts up, then lands with a kick. Sized up front so it never reflows as it grows. */
function Count({ value, size, width, onLand }: { value: number; size: number; width: number; onLand: () => void }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  useEffect(() => {
    if (reduced) { setShown(value); return; }
    let frame = 0;
    let begun = 0;
    const length = Math.min(1700, 800 + value * 4);
    const tick = (now: number) => {
      begun ||= now + 420;
      const t = Math.max(0, Math.min(1, (now - begun) / length));
      setShown(Math.round(value * (1 - Math.pow(1 - t, 4))));
      if (t < 1) frame = requestAnimationFrame(tick); else onLand();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [onLand, reduced, value]);
  const fitted = Math.min(size, width / (number(value).length * .6));
  return <Text accessibilityLabel={number(value)} numberOfLines={1} style={[styles.giant, giantType(fitted), { fontVariant: ['tabular-nums'] }]}>{number(shown)}</Text>;
}

const giantType = (size: number): TextStyle => ({ fontSize: size, lineHeight: size * 1.06, letterSpacing: -size * .055 });
function Giant({ size, lines = 1, children }: { size: number; lines?: number; children: ReactNode }) {
  return <Text numberOfLines={lines} adjustsFontSizeToFit minimumFontScale={.45} style={[styles.giant, giantType(size)]}>{children}</Text>;
}
function Sub({ unit, children }: { unit: number; children: ReactNode }) {
  return <Text style={[styles.sub, { fontSize: unit * .1, lineHeight: unit * .112, letterSpacing: -unit * .004 }]}>{children}</Text>;
}
const Kicker = ({ children }: { children: string }) => <Text style={styles.kicker}>{children.toUpperCase()}</Text>;
const Line = ({ quiet = false, children }: { quiet?: boolean; children: ReactNode }) => <Text style={[styles.line, quiet && styles.lineQuiet]}>{children}</Text>;
const Strong = ({ children }: { children: ReactNode }) => <Text style={styles.strong}>{children}</Text>;

function Friend({ unit, name, uri, label }: { unit: number; name: string; uri: string | null; label: string }) {
  return <View style={styles.friend}>
    <ProfileAvatar name={name} uri={uri} size={54} />
    <View style={styles.friendCopy}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} style={[styles.friendName, { fontSize: unit * .092, lineHeight: unit * .104, letterSpacing: -unit * .004 }]}>{name}</Text>
      <Text style={styles.friendLabel}>{label}</Text>
    </View>
  </View>;
}

/** The year month by month. The biggest month stands out; the rest sit back. */
function Bars({ months, peak }: { months: number[]; peak: number }) {
  return <View style={styles.bars}>{months.map((value, at) => <View key={at} style={styles.barColumn}>
    <View style={styles.barTrack}><Bar order={at} height={Math.max(3, (value / peak) * 78)} top={value === peak} /></View>
    <Text style={[styles.barLabel, value === peak && styles.barLabelTop]}>{MONTHS[at][0]}</Text>
  </View>)}</View>;
}
function Bar({ order, height, top }: { order: number; height: number; top: boolean }) {
  const reduced = useReducedMotion();
  const grown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { grown.value = 1; return; }
    grown.value = withDelay(620 + order * 45, withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(grown);
  }, [grown, order, reduced]);
  const style = useAnimatedStyle(() => ({ height: Math.max(3, height * grown.value), opacity: (top ? 1 : .42) * Math.min(1, grown.value * 3) }));
  return <Reanimated.View style={[styles.bar, style]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: RECAP_INK },
  posterBacking: { backgroundColor: RECAP_INK },
  veil: { position: 'absolute', left: 0, right: 0, height: '66%' },
  slide: { flex: 1, paddingHorizontal: 28 },
  chrome: { position: 'absolute', left: 0, right: 0, top: 0 },
  segments: { flexDirection: 'row', gap: 3, paddingHorizontal: 12 },
  segment: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: '#FFFFFF38', overflow: 'hidden' },
  segmentFill: { flex: 1, backgroundColor: WHITE, transformOrigin: 'left center' },
  header: { height: 52, paddingLeft: 28, paddingRight: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { color: WHITE, fontFamily: fonts.extraBold, fontSize: 17, letterSpacing: -.8 },
  wordmarkQuiet: { color: '#FFFFFFB3', fontFamily: fonts.medium, fontSize: 13, letterSpacing: 0 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  kicker: { color: '#FFFFFFD9', fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.4, marginBottom: 10 },
  giant: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false, marginLeft: -3 },
  sub: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false, marginTop: -4 },
  line: { color: '#FFFFFFE6', fontFamily: fonts.medium, fontSize: 19, lineHeight: 27, letterSpacing: -.3, marginTop: 16 },
  lineQuiet: { color: '#FFFFFFB3', fontSize: 15, lineHeight: 22, letterSpacing: -.1, marginTop: 12 },
  strong: { color: WHITE, fontFamily: fonts.extraBold },
  hint: { color: '#FFFFFF99', fontFamily: fonts.medium, fontSize: 12, letterSpacing: .2, marginTop: 28 },

  ranks: { marginTop: 8, gap: 16 },
  rank: { flexDirection: 'row', alignItems: 'baseline', gap: 14 },
  rankNumber: { width: 22, color: '#FFFFFF99', fontFamily: fonts.extraBold, fontSize: 15 },
  rankNumberFirst: { color: WHITE },
  rankName: { flex: 1, color: WHITE, fontFamily: fonts.extraBold, fontSize: 22, lineHeight: 27, letterSpacing: -.6 },
  rankCount: { color: '#FFFFFFB3', fontFamily: fonts.semibold, fontSize: 15, fontVariant: ['tabular-nums'] },

  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 30 },
  barColumn: { flex: 1, alignItems: 'center' },
  barTrack: { height: 78, alignSelf: 'stretch', justifyContent: 'flex-end' },
  bar: { borderRadius: 3, backgroundColor: WHITE },
  barLabel: { color: '#FFFFFF80', fontFamily: fonts.semibold, fontSize: 9, marginTop: 7 },
  barLabelTop: { color: WHITE },

  friend: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 },
  friendCopy: { flex: 1, minWidth: 0 },
  friendName: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false },
  friendLabel: { color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, marginTop: 2 },

  cells: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 26, rowGap: 22 },
  cell: { width: '50%', paddingRight: 12 },
  cellWide: { width: '100%' },
  cellLabel: { color: '#FFFFFFB3', fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8, marginBottom: 4 },
  cellValue: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false },
  site: { color: '#FFFFFF99', fontFamily: fonts.semibold, fontSize: 12, letterSpacing: .4, marginTop: 30 },

  actions: { position: 'absolute', left: 24, right: 24, flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  primary: { minHeight: 56, borderRadius: 20, paddingHorizontal: 26, backgroundColor: WHITE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryText: { color: RECAP_INK, fontFamily: fonts.semibold, fontSize: 14 },
  secondary: { minHeight: 56, borderRadius: 20, paddingHorizontal: 24, backgroundColor: '#FFFFFF24', alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: WHITE, fontFamily: fonts.semibold, fontSize: 14 },

  notice: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 30 },
  noticeTitle: { color: WHITE, fontFamily: fonts.medium, fontSize: 26, letterSpacing: -1, textAlign: 'center' },
  noticeBody: { color: '#FFFFFFB3', fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, textAlign: 'center', marginTop: 10, marginBottom: 24 },
});
