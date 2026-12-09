import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextProps, type TextStyle, type ViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import Reanimated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import { scheduleOnRN } from 'react-native-worklets';

import HeatwaveStage from '../components/heatwave/HeatwaveStage';
import { IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { MONTHS, RECAP_COLORS, RECAP_INK, RECAP_LOOKS, heatwaveLook, WEEKDAYS, getYearRecap, hourLabel, quietYear, recapPersona, recapStanding, recapYear, type RecapLook, type RecapPersona, type YearRecap } from '../lib/recap';
import { setNavigationBarContrast } from '../lib/systemBars';
import { bigVolume, useVolumeUnit } from '../lib/units';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Recap'>;
type Slide = {
  key: string; look: RecapLook; seconds?: number; body: ReactNode;
  /** A harder hit of heat and haptics on arrival. */
  burst?: boolean;
  /** Huge words scrolling across the foot of the slide, Wrapped-style. */
  marquee?: string;
};
/** What a slide needs from the screen: a type scale for this phone, and a way to make the canvas and the phone kick. */
type Stage = { unit: number; land: () => void; card: { ref: React.RefObject<ViewInstance | null>; width: number } };

const SLIDE_SECONDS = 6.5;
/** The web view Heatwave lives in: fills the screen, never scrolls, ink before its first frame. */
const STAGE = { style: { flex: 1, backgroundColor: RECAP_INK }, scrollEnabled: false, bounces: false, overScrollMode: 'never' as const, showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false, setBuiltInZoomControls: false, textZoom: 100 };
const WHITE = '#FFFFFF';
/**
 * The words' colour for the slide on screen (ink on light chapters, white on dark ones). Styles below are written
 * in white with an alpha (#FFFFFFB3…); `T` and `useTint` swap the white for this colour and keep the alpha.
 */
const Fg = createContext(WHITE);
const tint = (fg: string, color: string) => color.toUpperCase().startsWith(WHITE) ? fg + color.slice(7) : color;
function T({ style, ...props }: TextProps) {
  const fg = useContext(Fg);
  const color = StyleSheet.flatten(style)?.color;
  return <Text {...props} style={[style, { color: typeof color === 'string' ? tint(fg, color) : fg }]} />;
}
const useTint = (color: string) => tint(useContext(Fg), color);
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
  const { width, height } = useWindowDimensions();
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
  // The share card fills what the screen leaves between the bar at the top and the buttons, at 9:16.
  const cardRef = useRef<ViewInstance>(null);
  const cardWidth = Math.floor(Math.min(width - 48, (height - insets.top - insets.bottom - 190) * 9 / 16));
  const slides = useMemo(() => recap ? buildSlides(recap, { unit, land, card: { ref: cardRef, width: cardWidth } }) : [], [cardWidth, land, recap, unit]);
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
  const theme = RECAP_LOOKS[slide?.look ?? 'intro'];
  const look = useMemo(() => heatwaveLook(theme), [theme]);
  const fg = theme.fg;

  // Sharing: the card on the last slide, as a 1080 × 1920 story image.
  const [sharing, setSharing] = useState(false);
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'This phone cannot share images right now.'); return; }
      const file = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 });
      await Sharing.shareAsync(file, { dialogTitle: `My ${year} drink2 recap`, mimeType: 'image/png', UTI: 'public.png' });
    } catch {
      Alert.alert('Could not share', 'Try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  return <Fg.Provider value={fg}><View style={[styles.screen, { backgroundColor: theme.backgroundColor }]}>
    <StatusBar style={fg === WHITE ? 'light' : 'dark'} />
    <View style={StyleSheet.absoluteFill}>
      <HeatwaveStage look={look} lookKey={slide?.look ?? 'intro'} backgroundColor={theme.backgroundColor} paused={reduced || !focused} pulse={pulse} filmGrain={.2} onHold={onHold} onTap={onTap} onPull={onPull} dom={STAGE} />
    </View>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Band color={theme.backgroundColor} />
      {slide?.marquee ? <Marquee key={`marquee-${slide.key}`} text={slide.marquee} size={unit * .2} style={{ bottom: insets.bottom + 22 }} /> : null}
      {slide ? <View key={slide.key} pointerEvents="none" style={[styles.slide, { paddingTop: insets.top + (slide.key === 'summary' ? 64 : 72), paddingBottom: insets.bottom + (slide.key === 'summary' ? 92 : slide.marquee ? unit * .26 + 30 : 40) }]}>{slide.body}</View> : null}
    </View>

    <View pointerEvents="box-none" style={[styles.chrome, { paddingTop: insets.top + 10 }]}>
      <View pointerEvents="none" style={styles.segments}>{slides.map((item, at) => <Segment key={item.key} at={at} position={position} />)}</View>
      <View pointerEvents="box-none" style={styles.header}>
        <T style={styles.wordmark}>drink2<T style={styles.wordmarkQuiet}>  recap{recap?.sample ? '  ·  sample data' : ''}</T></T>
        <IconButton accessibilityLabel="Close recap" name="close" size={24} color={fg} onPress={close} style={styles.close} />
      </View>
    </View>

    {failed && !recap ? <View style={styles.notice}>
      <T style={styles.noticeTitle}>Couldn’t load your recap.</T>
      <T style={styles.noticeBody}>Check your connection and try again.</T>
      <SpringPressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={[styles.primary, { backgroundColor: fg }]}><Text style={[styles.primaryText, { color: theme.backgroundColor }]}>Try again</Text></SpringPressable>
    </View> : null}

    {slide?.key === 'summary' ? <Rise order={7} style={[styles.actions, { bottom: insets.bottom + 18 }]}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Share your recap" disabled={sharing} onPress={() => void share()} style={[styles.primary, styles.grow, { backgroundColor: fg }]}><Ionicons name="share-outline" size={18} color={theme.backgroundColor} /><Text style={[styles.primaryText, { color: theme.backgroundColor }]}>{sharing ? 'Getting it ready' : 'Share'}</Text></SpringPressable>
      <SpringPressable accessibilityRole="button" onPress={close} style={[styles.secondary, { backgroundColor: tint(fg, '#FFFFFF24') }]}><T style={styles.secondaryText}>Done</T></SpringPressable>
    </Rise> : null}
  </View></Fg.Provider>;
}

function buildSlides(r: YearRecap, stage: Stage): Slide[] {
  const { unit } = stage;
  const first = r.name?.split(/\s+/)[0];
  const persona = recapPersona(r);
  const slides: Slide[] = [{
    key: 'intro', look: 'intro', seconds: 5.5, marquee: `Your ${r.year} in drinks`,
    body: <>
      <Rise order={0}><Kicker>drink2 recap</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .42}>{r.year}</Giant></Rise>
      <Rise order={2}><Line>{first ? `${first}, your year in drinks is ready.` : 'Your year in drinks is ready.'}</Line></Rise>
    </>,
  }];
  if (quietYear(r)) {
    slides.push({ key: 'quiet', look: 'drinks', body: <>
      <Rise order={0}><Kicker>{`Your ${r.year}`}</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .19} lines={2}>A quiet one.</Giant></Rise>
      <Rise order={2}><Line>Nothing on the books this year. Join an event, order a drink, and next December this writes itself.</Line></Rise>
    </> });
    return slides;
  }

  if (r.drinks > 0) {
    const volume = bigVolume(r.litres);
    slides.push({ key: 'drinks', look: 'drinks', body: <>
      <Rise order={0}><Kicker>This year you had</Kicker></Rise>
      <Rise order={1} big><Count value={r.drinks} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
      <Rise order={2}><Sub unit={unit}>{plural(r.drinks, 'drink')}</Sub></Rise>
      <Rise order={3}><Line>That is <Strong>{volume.value} {volume.noun}</Strong>{r.variety > 1 ? <> across <Strong>{r.variety}</Strong> different orders</> : null}.</Line></Rise>
    </> });
  }

  const favourite = r.top_drinks[0];
  if (favourite) slides.push({ key: 'top-drink', look: 'topDrink', marquee: favourite.name, body: <>
    <Rise order={0}><Kicker>One drink ran your year</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .17} lines={3}>{favourite.name}</Giant></Rise>
    <Rise order={2}><Line>Ordered <Strong>{number(favourite.count)} {plural(favourite.count, 'time')}</Strong>.</Line></Rise>
  </> });

  if (r.top_drinks.length >= 3) slides.push({ key: 'top-five', look: 'topFive', seconds: 7.5, body: <>
    <Rise order={0}><Kicker>{`Your top ${['', '', '', 'three', 'four', 'five'][r.top_drinks.length]}`}</Kicker></Rise>
    <View style={styles.ranks}>{r.top_drinks.map((drink, at) => <Rise key={drink.name} order={1 + at * 1.2} style={styles.rank}>
      <T style={[styles.rankNumber, at === 0 && styles.rankNumberFirst]}>{at + 1}</T>
      <T numberOfLines={2} style={[styles.rankName, at === 0 && { fontSize: unit * .082, lineHeight: Math.ceil(unit * .1), letterSpacing: -unit * .003 }]}>{drink.name}</T>
      <T style={styles.rankCount}>{number(drink.count)}</T>
    </Rise>)}</View>
  </> });

  if (r.top_spirit) slides.push({ key: 'spirit', look: 'spirit', body: <>
    <Rise order={0}><Kicker>Your spirit</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .21} lines={2}>{r.top_spirit.name}</Giant></Rise>
    <Rise order={2}><Line><Strong>{number(r.top_spirit.count)} {plural(r.top_spirit.count, 'serve')}</Strong>{r.top_mixer ? <>, usually with <Strong>{r.top_mixer.name.toLowerCase()}</Strong></> : null}.</Line></Rise>
  </> });
  else if (r.drinks > 0 && r.zero_proof >= r.drinks) slides.push({ key: 'spirit', look: 'spirit', body: <>
    <Rise order={0}><Kicker>Your spirit</Kicker></Rise>
    <Rise order={1} big><Giant size={unit * .21} lines={2}>Zero proof</Giant></Rise>
    <Rise order={2}><Line>Every single drink, alcohol free.</Line></Rise>
  </> });

  if (r.peak_hour) {
    const peak = Math.max(...r.months);
    const month = r.months.indexOf(peak);
    slides.push({ key: 'rhythm', look: 'rhythm', seconds: 7.5, body: <>
      <Rise order={0}><Kicker>Your prime time</Kicker></Rise>
      <Rise order={1} big><Giant size={unit * .3}>{hourLabel(r.peak_hour.hour)}</Giant></Rise>
      {r.top_weekday ? <Rise order={2}><Line>Usually on a <Strong>{WEEKDAYS[r.top_weekday.day]}</Strong>.</Line></Rise> : null}
      {peak > 0 ? <Bars months={r.months} peak={peak} month={MONTHS[month]} /> : null}
    </> });
  }

  if (r.events > 0) slides.push({ key: 'nights', look: 'nights', body: <>
    <Rise order={0}><Kicker>Your nights</Kicker></Rise>
    <Rise order={1} big><Count value={r.events} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.events, 'event')}</Sub></Rise>
    {r.hosted > 0 ? <Rise order={3}><Line>You hosted <Strong>{r.hosted === r.events ? (r.events === 1 ? 'it' : 'every one') : number(r.hosted)}</Strong>{r.hosted === r.events ? '' : ' of them'}.</Line></Rise> : null}
  </> });

  if (r.pours > 0) slides.push({ key: 'bar', look: 'bar', body: <>
    <Rise order={0}><Kicker>Behind the bar</Kicker></Rise>
    <Rise order={1} big><Count value={r.pours} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.pours, 'drink')} poured</Sub></Rise>
    {r.people_served > 1 ? <Rise order={3}><Line>For <Strong>{number(r.people_served)} people</Strong>. They owe you one.</Line></Rise> : null}
  </> });

  const buddy = r.top_buddy && r.top_buddy.count >= 2 ? r.top_buddy : null;
  if (r.top_bartender || buddy || r.new_friends > 0) slides.push({ key: 'people', look: 'people', seconds: 7.5, body: <>
    <Rise order={0}><Kicker>Your people</Kicker></Rise>
    {r.top_bartender ? <Rise order={1}><Friend unit={unit} name={r.top_bartender.name} uri={r.top_bartender.avatar_url} label={`made ${number(r.top_bartender.count)} of your drinks`} /></Rise> : null}
    {buddy ? <Rise order={2.4}><Friend unit={unit} name={buddy.name} uri={buddy.avatar_url} label={`was at ${number(buddy.count)} of your events`} /></Rise> : null}
    {r.new_friends > 0 ? <Rise order={4}><Line>And <Strong>{number(r.new_friends)} new {plural(r.new_friends, 'friend')}</Strong> along the way.</Line></Rise> : null}
  </> });

  if (r.moments > 0) slides.push({ key: 'moments', look: 'moments', body: <>
    <Rise order={0}><Kicker>Your moments</Kicker></Rise>
    <Rise order={1} big><Count value={r.moments} size={unit * .46} width={unit - 56} onLand={stage.land} /></Rise>
    <Rise order={2}><Sub unit={unit}>{plural(r.moments, 'moment')} shared</Sub></Rise>
    {r.moment_reactions > 0 ? <Rise order={3}><Line><Strong>{number(r.moment_reactions)} {plural(r.moment_reactions, 'reaction')}</Strong> came back{r.moment_days > 1 ? <>, across <Strong>{number(r.moment_days)} days</Strong></> : null}.</Line></Rise> : null}
  </> });

  const standing = recapStanding(r);
  if (standing != null) slides.push({ key: 'standing', look: 'standing', burst: true, body: <>
    <Rise order={0}><Kicker>Across drink2</Kicker></Rise>
    <Words text={`Top ${standing}%`} size={unit * .3} from={1.5} />
    <Rise order={2}><Line>of everyone who ordered a drink this year.</Line></Rise>
  </> });

  slides.push({ key: 'persona', look: 'persona', burst: true, seconds: 8, marquee: persona.title, body: <>
    <Rise order={0}><Kicker>That makes you</Kicker></Rise>
    <Words text={persona.title} size={unit * .19} from={2.5} />
    <Rise order={2.5 + persona.title.split(' ').length * 1.4}><Line>{persona.line}</Line></Rise>
  </> });

  slides.push({ key: 'summary', look: 'summary', seconds: 30, body: <Rise order={0} big style={styles.cardLift}><ShareCard recap={r} persona={persona} cardRef={stage.card.ref} width={stage.card.width} /></Rise> });
  return slides;
}

/**
 * The last slide, and the picture that gets shared: one clean 9:16 card, drawn to read as a story post. Lime and ink
 * with film grain, your persona as the headline, your top five on the left and your numbers on the right.
 * Everything is sized from the card's width, so the 1080 × 1920 export is the same picture at full size.
 */
function ShareCard({ recap: r, persona, cardRef, width }: { recap: YearRecap; persona: RecapPersona; cardRef: React.RefObject<ViewInstance | null>; width: number }) {
  const u = width / 100;
  const first = r.name?.split(/\s+/)[0];
  const stats: Array<{ label: string; value: string }> = [];
  if (r.drinks > 0) stats.push({ label: 'Drinks', value: number(r.drinks) });
  if (r.events > 0) stats.push({ label: 'Events', value: number(r.events) });
  if (r.pours > 0) stats.push({ label: 'Poured', value: number(r.pours) });
  if (stats.length < 3 && r.moments > 0) stats.push({ label: 'Moments', value: number(r.moments) });
  const facts: Array<{ label: string; value: string }> = [];
  if (r.top_spirit) facts.push({ label: 'Spirit', value: r.top_spirit.name });
  if (r.peak_hour) facts.push({ label: 'Hour', value: hourLabel(r.peak_hour.hour) });
  const ink = RECAP_COLORS.ink;
  const label = { fontSize: u * 3.6, lineHeight: u * 4.6, letterSpacing: u * .28 };
  return <View ref={cardRef} collapsable={false} style={[styles.card, { width, height: width * 16 / 9, padding: u * 7 }]}>
    <View style={styles.cardRow}>
      <Text style={[styles.cardBrand, { fontSize: u * 7, lineHeight: u * 9, letterSpacing: -u * .35 }]}>drink2</Text>
      <Text style={[styles.cardLabel, label, { color: ink }]}>RECAP {r.year}</Text>
    </View>

    <View>
      <Text style={[styles.cardLabel, label]}>{first ? `${first.toUpperCase()} IS` : 'THIS YEAR I WAS'}</Text>
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={.6} style={[styles.cardTitle, { fontSize: u * 13.5, lineHeight: u * 16.4, marginVertical: -u * 1.2, letterSpacing: -u * .7, paddingRight: u }]}>{persona.title}</Text>
    </View>

    <View style={[styles.cardColumns, { gap: u * 6 }]}>
      <View style={styles.cardColumn}>
        <Text style={[styles.cardLabel, label, { marginBottom: u * 2.4 }]}>TOP DRINKS</Text>
        {(r.top_drinks.length ? r.top_drinks : [{ name: 'Still deciding', count: 0 }]).slice(0, 5).map((drink, at) => <View key={drink.name} style={[styles.cardRank, { gap: u * 2.4, marginBottom: u * 1.6 }]}>
          <Text style={[styles.cardRankNumber, { fontSize: u * 4.6, lineHeight: u * 6, width: u * 4 }]}>{at + 1}</Text>
          <Text numberOfLines={2} style={[styles.cardRankName, { fontSize: u * 4.6, lineHeight: u * 5.6 }]}>{drink.name}</Text>
        </View>)}
      </View>
      <View style={[styles.cardColumn, { gap: u * 3.2 }]}>
        {stats.map((stat) => <View key={stat.label}>
          <Text style={[styles.cardLabel, label]}>{stat.label.toUpperCase()}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.5} style={[styles.cardValue, { fontSize: u * 11, lineHeight: u * 13.6, letterSpacing: -u * .5, paddingRight: u }]}>{stat.value}</Text>
        </View>)}
      </View>
    </View>

    {facts.length ? <View style={[styles.cardColumns, styles.cardFacts, { gap: u * 6, paddingTop: u * 4 }]}>
      {facts.map((fact) => <View key={fact.label} style={styles.cardColumn}>
        <Text style={[styles.cardLabel, label]}>{fact.label.toUpperCase()}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.5} style={[styles.cardValue, { fontSize: u * 7.6, lineHeight: u * 9.6, letterSpacing: -u * .35, paddingRight: u }]}>{fact.value}</Text>
      </View>)}
    </View> : null}

    <View style={styles.cardRow}>
      <Text style={[styles.cardFoot, { fontSize: u * 4.2, lineHeight: u * 5.4 }]}>drink2.co</Text>
      <View style={[styles.cardDot, { width: u * 3.4, height: u * 3.4, borderRadius: u * 1.7 }]} />
    </View>
    <Grain still opacity={.5} />
  </View>;
}

/** One bar of the story clock: full once passed, filling while its slide plays. */
function Segment({ at, position }: { at: number; position: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0, Math.min(1, position.value - at)) }] }));
  return <View style={[styles.segment, { backgroundColor: useTint('#FFFFFF38') }]}><Reanimated.View style={[styles.segmentFill, { backgroundColor: useTint(WHITE) }, fill]} /></View>;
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

/** "12,345", on the UI thread. */
function grouped(value: number) {
  'worklet';
  const digits = String(Math.max(0, Math.round(value)));
  let out = '';
  for (let at = 0; at < digits.length; at++) { if (at > 0 && (digits.length - at) % 3 === 0) out += ','; out += digits[at]; }
  return out;
}

/**
 * The headline number counts up, then lands with a punch: a jolt of scale, a haptic hit and a wave of heat. The
 * count runs entirely on the UI thread (the digits are a native text field the animation writes straight into), so
 * it stays smooth at the display's full rate. A soft tick in the hand marks the climb. The final number is laid out
 * invisibly underneath, so nothing reflows as it grows.
 */
function Count({ value, size, width, onLand }: { value: number; size: number; width: number; onLand: () => void }) {
  const reduced = useReducedMotion();
  const color = useTint(WHITE);
  const shown = useSharedValue(reduced ? value : 0);
  const punch = useSharedValue(1);
  const lastTick = useSharedValue(0);
  const tick = useCallback(() => { void Haptics.selectionAsync().catch(() => undefined); }, []);
  useEffect(() => {
    if (reduced) { shown.value = value; return; }
    shown.value = 0;
    shown.value = withDelay(380, withTiming(value, { duration: Math.min(2300, 1400 + value * 3), easing: Easing.bezier(.16, 1, .3, 1) }, (finished) => {
      if (!finished) return;
      punch.value = withSequence(withTiming(1.1, { duration: 110, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 10, stiffness: 240, mass: .6 }));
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
  const props = useAnimatedProps(() => { const text = grouped(shown.value); return { text, defaultValue: text } as never; });
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: punch.value }] }));
  const fitted = Math.min(size, width / (number(value).length * .6));
  // Generous line height: Android clips a text field's glyphs to its own line box. The margins take it back.
  const type = [styles.giant, giantType(fitted), { lineHeight: fitted * 1.3, marginVertical: -fitted * .12, fontVariant: ['tabular-nums' as const] }];
  return <Reanimated.View accessible accessibilityLabel={number(value)} style={[styles.countPivot, pop]}>
    <Text style={[type, { opacity: 0 }]}>{number(value)}</Text>
    <AnimatedInput editable={false} caretHidden pointerEvents="none" underlineColorAndroid="transparent" importantForAccessibility="no" allowFontScaling={false} defaultValue={reduced ? number(value) : '0'} animatedProps={props} style={[StyleSheet.absoluteFill, type, styles.countInput, { color }]} />
  </Reanimated.View>;
}

/** A headline that lands one word at a time, each with its own swell. */
function Words({ text, size, from = 0 }: { text: string; size: number; from?: number }) {
  return <View style={styles.words}>{text.split(' ').map((word, at, all) => <Rise key={`${word}-${at}`} order={from + at * 1.4} big>
    <T style={[styles.giant, giantType(size)]}>{word}{at < all.length - 1 ? ' ' : ''}</T>
  </Rise>)}</View>;
}

/** Huge words sliding across the foot of the slide, endlessly. */
function Marquee({ text, size, style }: { text: string; size: number; style: { bottom: number } }) {
  const reduced = useReducedMotion();
  const [span, setSpan] = useState(0);
  const x = useSharedValue(0);
  useEffect(() => {
    if (!span || reduced) return;
    x.value = 0;
    x.value = withRepeat(withTiming(-span, { duration: span * 12, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(x);
  }, [reduced, span, x]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const phrase = `${text.toUpperCase()}  •  `;
  const type = { fontSize: size, lineHeight: Math.ceil(size * 1.28), letterSpacing: -size * .04 };
  return <Reanimated.View entering={FadeIn.duration(500).delay(600)} pointerEvents="none" style={[styles.marquee, style]}>
    <Reanimated.View style={[styles.marqueeRow, slide]}>
      {[0, 1, 2, 3].map((copy) => <T key={copy} numberOfLines={1} onLayout={copy === 0 ? ({ nativeEvent }) => setSpan(nativeEvent.layout.width) : undefined} style={[styles.marqueeText, type]}>{phrase}</T>)}
    </Reanimated.View>
  </Reanimated.View>;
}

/**
 * Film grain for the share card (the story itself gets its grain from Heatwave): a tile of noise laid edge to
 * edge. Off `still`, it jumps to a new random spot twelve times a second so it crawls like film.
 */
const GRAIN = require('../../assets/recap/grain.png') as number;
function Grain({ opacity = .42, still = false }: { opacity?: number; still?: boolean }) {
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  useEffect(() => {
    if (still || reduced) return;
    const timer = setInterval(() => { x.value = -Math.floor(Math.random() * 256); y.value = -Math.floor(Math.random() * 256); }, 83);
    return () => clearInterval(timer);
  }, [reduced, still, x, y]);
  const jump = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.grain]}>
    <Reanimated.View style={[styles.grainTile, { opacity }, jump]}>
      <Image source={GRAIN} resizeMode="repeat" fadeDuration={0} style={StyleSheet.absoluteFill} />
    </Reanimated.View>
  </View>;
}

/** A band of the slide's own colour across the middle, so the words sit on a flat colour block. Crossfades. */
function Band({ color }: { color: string }) {
  const [shown, setShown] = useState([{ id: 0, color }]);
  const serial = useRef(0);
  useEffect(() => {
    setShown((now) => now[now.length - 1].color === color ? now : [...now.slice(-1), { id: ++serial.current, color }]);
    const timer = setTimeout(() => setShown((now) => now.length > 1 ? now.slice(-1) : now), 800);
    return () => clearTimeout(timer);
  }, [color]);
  return <>{shown.map((band) => <Reanimated.View key={band.id} entering={band.id ? FadeIn.duration(700) : undefined} exiting={FadeOut.duration(200)} pointerEvents="none" style={styles.veil}>
    <LinearGradient colors={[`${band.color}00`, `${band.color}${band.color === RECAP_INK ? '99' : 'B3'}`, `${band.color}${band.color === RECAP_INK ? '99' : 'B3'}`, `${band.color}00`]} locations={[0, .3, .7, 1]} style={StyleSheet.absoluteFill} />
  </Reanimated.View>)}</>;
}

const AnimatedInput = Reanimated.createAnimatedComponent(TextInput);
// Line boxes tall enough for every glyph (Android clips anything outside them); the margins keep the type tight.
const giantType = (size: number): TextStyle => ({ fontSize: size, lineHeight: Math.ceil(size * 1.24), marginVertical: -Math.round(size * .09), letterSpacing: -size * .05, paddingRight: Math.ceil(size * .04) });
function Giant({ size, lines = 1, children }: { size: number; lines?: number; children: ReactNode }) {
  return <T numberOfLines={lines} adjustsFontSizeToFit minimumFontScale={.45} style={[styles.giant, giantType(size)]}>{children}</T>;
}
function Sub({ unit, children }: { unit: number; children: ReactNode }) {
  return <T style={[styles.sub, { fontSize: unit * .1, lineHeight: Math.ceil(unit * .128), letterSpacing: -unit * .004 }]}>{children}</T>;
}
const Kicker = ({ children }: { children: string }) => <T style={styles.kicker}>{children.toUpperCase()}</T>;
const Line = ({ children }: { children: ReactNode }) => <T style={styles.line}>{children}</T>;
const Strong = ({ children }: { children: ReactNode }) => <T style={styles.strong}>{children}</T>;

function Friend({ unit, name, uri, label }: { unit: number; name: string; uri: string | null; label: string }) {
  return <View style={styles.friend}>
    <ProfileAvatar name={name} uri={uri} size={54} />
    <View style={styles.friendCopy}>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} style={[styles.friendName, { fontSize: unit * .092, lineHeight: Math.ceil(unit * .116), letterSpacing: -unit * .004 }]}>{name}</T>
      <T style={styles.friendLabel}>{label}</T>
    </View>
  </View>;
}

/** The year month by month. The biggest month stands out; the rest sit back. */
/** The year month by month: the biggest month burns lime with its name over it, the rest sit back. */
function Bars({ months, peak, month }: { months: number[]; peak: number; month: string }) {
  const top = months.indexOf(peak);
  return <View style={styles.bars}>{months.map((value, at) => <View key={at} style={styles.barColumn}>
    {at === top ? <Rise order={7} style={[styles.barName, at < 3 ? { left: 0, alignItems: 'flex-start' } : at > 8 ? { right: 0, alignItems: 'flex-end' } : null]}><T numberOfLines={1} style={styles.barNameText}>{month}</T></Rise> : null}
    <View style={styles.barTrack}><Bar order={at} height={Math.max(6, (value / peak) * 96)} top={at === top} /></View>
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
  const style = useAnimatedStyle(() => ({ height: Math.max(6, height * grown.value), opacity: (top ? 1 : .32) * Math.min(1, grown.value * 3) }));
  const rest = useTint(WHITE);
  return <Reanimated.View style={[styles.bar, { backgroundColor: top ? RECAP_COLORS.lime : rest }, style]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: RECAP_INK },
  // The slide's colour across the middle, where the words are; the heat runs free above and below it.
  veil: { position: 'absolute', left: 0, right: 0, top: '20%', height: '60%' },
  marquee: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  marqueeRow: { flexDirection: 'row' },
  marqueeText: { flexShrink: 0, color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false },
  countPivot: { alignSelf: 'flex-start', transformOrigin: 'left center' },
  words: { flexDirection: 'row', flexWrap: 'wrap' },
  slide: { flex: 1, paddingHorizontal: 28, justifyContent: 'center' },
  chrome: { position: 'absolute', left: 0, right: 0, top: 0 },
  segments: { flexDirection: 'row', gap: 3, paddingHorizontal: 12 },
  segment: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: '#FFFFFF38', overflow: 'hidden' },
  segmentFill: { flex: 1, backgroundColor: WHITE, transformOrigin: 'left center' },
  header: { height: 52, paddingLeft: 28, paddingRight: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { color: WHITE, fontFamily: fonts.extraBold, fontSize: 17, letterSpacing: -.8 },
  wordmarkQuiet: { color: '#FFFFFFB3', fontFamily: fonts.medium, fontSize: 13, letterSpacing: 0 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  kicker: { color: '#FFFFFFE6', fontFamily: fonts.extraBold, fontSize: 15, letterSpacing: 1.6, marginBottom: 10 },
  giant: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false, marginLeft: -3 },
  sub: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false, marginTop: -4 },
  line: { color: '#FFFFFFE6', fontFamily: fonts.medium, fontSize: 19, lineHeight: 27, letterSpacing: -.3, marginTop: 16 },
  strong: { color: WHITE, fontFamily: fonts.extraBold },

  ranks: { marginTop: 8, gap: 16 },
  rank: { flexDirection: 'row', alignItems: 'baseline', gap: 14 },
  rankNumber: { width: 26, color: '#FFFFFF99', fontFamily: fonts.extraBold, fontSize: 20 },
  rankNumberFirst: { color: WHITE },
  rankName: { flex: 1, color: WHITE, fontFamily: fonts.extraBold, fontSize: 22, lineHeight: 27, letterSpacing: -.6 },
  rankCount: { color: '#FFFFFFB3', fontFamily: fonts.extraBold, fontSize: 20, fontVariant: ['tabular-nums'] },

  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, marginTop: 34, paddingTop: 30 },
  barColumn: { flex: 1, alignItems: 'center' },
  barTrack: { height: 96, alignSelf: 'stretch', justifyContent: 'flex-end' },
  bar: { borderRadius: 4 },
  // The peak month's name, over its bar; kept inside the chart at either end.
  barName: { position: 'absolute', top: -30, width: 120, alignItems: 'center' },
  barNameText: { color: RECAP_COLORS.lime, fontFamily: fonts.extraBold, fontSize: 17, lineHeight: 24 },

  friend: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 },
  friendCopy: { flex: 1, minWidth: 0 },
  friendName: { color: WHITE, fontFamily: fonts.extraBold, includeFontPadding: false },
  friendLabel: { color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, marginTop: 2 },

  cardLift: { alignSelf: 'center' },
  card: { overflow: 'hidden', backgroundColor: RECAP_COLORS.lime, justifyContent: 'space-between' },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardBrand: { color: RECAP_COLORS.ink, fontFamily: fonts.extraBold },
  cardLabel: { color: RECAP_COLORS.violet, fontFamily: fonts.extraBold },
  cardTitle: { color: RECAP_COLORS.ink, fontFamily: fonts.extraBold, includeFontPadding: false, marginTop: 4 },
  cardColumns: { flexDirection: 'row' },
  cardColumn: { flex: 1, minWidth: 0 },
  cardFacts: { borderTopWidth: 2, borderTopColor: RECAP_COLORS.ink },
  cardRank: { flexDirection: 'row', alignItems: 'flex-start' },
  cardRankNumber: { color: RECAP_COLORS.violet, fontFamily: fonts.extraBold },
  cardRankName: { flex: 1, color: RECAP_COLORS.ink, fontFamily: fonts.bold },
  cardValue: { color: RECAP_COLORS.ink, fontFamily: fonts.extraBold, includeFontPadding: false },
  cardFoot: { color: RECAP_COLORS.ink, fontFamily: fonts.extraBold },
  cardDot: { backgroundColor: RECAP_COLORS.violet },
  grain: { overflow: 'hidden' },
  grainTile: { position: 'absolute', left: 0, top: 0, right: -256, bottom: -256 },
  countInput: { padding: 0, margin: 0, includeFontPadding: false, textAlignVertical: 'center', backgroundColor: 'transparent' },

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
