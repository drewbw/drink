import type { ViewInstance } from 'react-native';
import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely, goHomeSafely } from '../navigation/actions';
import { memo, startTransition, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType, type RefObject } from 'react';
import * as Haptics from 'expo-haptics';
import Reanimated, { interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { WRAPPED_FORMATS, type WrappedFormat, type WrappedReceipt } from '../components/EventWrappedCard';
import { WRAPPED_STYLES, WrappedStylePicker, getWrappedStyle, type WrappedMedia, type WrappedStyleComponentProps } from '../components/wrapped';
import { getEvent, getEventDashboard, getEventWrapped, type DrinkEvent, type EventDashboard, type EventWrapped } from '../lib/events';
import { DEFAULT_SERVING_ML } from '../lib/drinks';
import { useVolumeUnit } from '../lib/units';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { useReducedMotion } from '../lib/motionPreferences';

type Props = NativeStackScreenProps<RootStackParamList, 'EventWrapped'>;

export function EventWrappedScreen({ navigation, route }: Props) {
  useVolumeUnit(); // the posters read litres/oz from the phone's unit setting
  const { width } = useWindowDimensions();
  const posterWidth = Math.min(width - 40, 380);
  // One stable ref per format: both posters can stay mounted, and capture reads the one on screen.
  const postRef = useRef<ViewInstance>(null);
  const storyRef = useRef<ViewInstance>(null);
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [stats, setStats] = useState<EventDashboard | null>(null);
  const [wrapped, setWrapped] = useState<EventWrapped | null>(null);
  const [hostName, setHostName] = useState('Host');
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // `format` drives the toggle and updates at once; everything heavy follows `shownFormat`, which React
  // renders as an interruptible background update, so the toggle never waits on six posters re-rendering.
  const [format, setFormat] = useState<WrappedFormat>('post');
  const shownFormat = useDeferredValue(format);
  const [styleId, setStyleId] = useState(WRAPPED_STYLES[0].id);
  const shownStyleId = useDeferredValue(styleId);
  const [media, setMedia] = useState<WrappedMedia>({});
  // Formats whose posters have been rendered. The other format is warmed in the background after load,
  // and once both exist a toggle only flips which one is displayed.
  const [warm, setWarm] = useState<readonly WrappedFormat[]>(['post']);
  // Resolves once every media URL is in the image cache (or has failed), so a capture is never blank.
  const mediaReady = useRef<Promise<void>>(Promise.resolve());
  const SelectedStyle = getWrappedStyle(shownStyleId).Component;
  const loaded = !!(event && stats && wrapped);
  const visibleFormats = useMemo(() => (warm.includes(shownFormat) ? warm : [...warm, shownFormat]), [warm, shownFormat]);

  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    // After the entrance settles, and as an interruptible transition, so it never delays a tap.
    const timer = setTimeout(() => {
      if (!cancelled) startTransition(() => setWarm(['post', 'story']));
    }, 900);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [loaded]);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    setEvent(null);
    setStats(null);
    setWrapped(null);
    void withTimeout(Promise.all([
      getEvent(route.params.eventId),
      getEventDashboard(route.params.eventId),
      getEventWrapped(route.params.eventId),
    ])).then(([eventResult, dashboard, recap]) => {
      if (!active) return;
      const owner = eventResult.people.find((person) => person.user_id === eventResult.event.owner_id)
        ?? eventResult.people.find((person) => person.role === 'host');
      setEvent(eventResult.event);
      setStats(dashboard);
      setWrapped(recap);
      setHostName(owner?.name ?? 'Host');
      // No current style prints event photos or avatars (the photo-led looks were retired), so none are
      // fetched: Share and Save must not wait up to 8s on a prefetch nothing uses.
      setMedia({});
      mediaReady.current = Promise.resolve();
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [navigation, route.params.eventId, attempt]);

  // What the deferred render has actually put on screen, so a capture waits for the poster the toggle shows.
  const shown = useRef({ format: shownFormat, styleId: shownStyleId });
  shown.current = { format: shownFormat, styleId: shownStyleId };
  const latest = useRef({ format, styleId });
  latest.current = { format, styleId };
  /**
   * The poster for the format and look the toggle and picker show. Share/Save straight after switching used to
   * capture the previous format (the swap is deferred), or do nothing at all while the new poster mounted.
   */
  const posterFor = async () => {
    const wanted = latest.current;
    const ref = wanted.format === 'story' ? storyRef : postRef;
    for (let frame = 0; frame < 60; frame++) {
      if (ref.current && shown.current.format === wanted.format && shown.current.styleId === wanted.styleId) return { ref, format: wanted.format };
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    throw new Error('Poster not ready');
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { ref, format: captured } = await posterFor();
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) {
          Alert.alert('Save access needed', 'Allow drink2 to add the event recap to your photo library.');
          return;
        }
      }
      await settle(mediaReady.current);
      await MediaLibrary.saveToLibraryAsync(await capturePoster(ref, captured));
      Alert.alert('Saved', 'Your event recap is in your photo library.');
    } catch {
      Alert.alert('Could not save recap', 'Try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'Save the recap to your camera roll instead.');
        return;
      }
      const { ref, format: captured } = await posterFor();
      await settle(mediaReady.current);
      await Sharing.shareAsync(await capturePoster(ref, captured), {
        dialogTitle: `Share ${event?.title ?? 'your night'}`,
        mimeType: 'image/png',
        UTI: 'public.png',
      });
    } catch {
      Alert.alert('Could not share recap', 'Try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  // Stable identity, so memoised previews and posters skip re-rendering on unrelated state changes.
  const receipt = useMemo<WrappedReceipt | null>(() => {
    if (!event || !wrapped) return null;
    const when = receiptDate(event.starts_at, event.time_zone);
    return {
      eventId: event.id,
      title: event.title,
      ...when,
      host: hostName,
      server: wrapped.top_bartender,
      total: wrapped.total_drinks,
      topDrink: wrapped.top_drink,
      topDrinkCount: wrapped.top_drink_count,
      topSpirit: wrapped.top_spirit,
      topDrinker: wrapped.top_drinker,
      topDrinkerCount: wrapped.top_drinker_count,
      topBartenderCount: wrapped.top_bartender_count,
      topSpiritCount: wrapped.top_spirit_count,
      people: wrapped.people,
      photos: wrapped.photo_count,
      durationMinutes: wrapped.duration_minutes,
      peakHour: wrapped.peak_hour_count > 0 ? wrapped.peak_hour : null,
      peakHourCount: wrapped.peak_hour_count,
      zeroProof: wrapped.zero_proof,
      avgWaitSeconds: wrapped.avg_wait_seconds,
      // Recorded serving volumes once the recap returns them; until then the app's one serve size, labelled as an estimate.
      litres: (wrapped.total_volume_ml ?? wrapped.total_drinks * DEFAULT_SERVING_ML) / 1000,
      litresEstimated: wrapped.total_volume_ml == null,
    };
  }, [event, wrapped, hostName]);

  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => setAttempt((value) => value + 1)} />;
  if (!event || !stats || !wrapped || !receipt) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>WRAPPED</Text>
        <IconButton accessibilityLabel="Close recap" color={colors.ink} name="close" onPress={() => goHomeSafely(navigation)} size={20} style={styles.headerButton} />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LiquidToggle value={format} onChange={setFormat} />

        {/* Pick a look: live mini previews of every style; Classic is the default. */}
        <WrappedStylePicker styles={WRAPPED_STYLES} selectedId={styleId} onSelect={setStyleId} receipt={receipt} media={media} format={shownFormat} formats={visibleFormats} style={styles.picker} />

        {/* The rounded clip and hairline border live on this preview wrapper only; the captured card itself is square and opaque. */}
        <View style={[styles.posterFrame, { width: posterWidth + FRAME_BORDER * 2, height: posterWidth * WRAPPED_FORMATS[shownFormat].ratio + FRAME_BORDER * 2, borderRadius: Math.round(posterWidth * 0.05) }]}>
          {visibleFormats.map((f) => <PosterSlot key={f} Component={SelectedStyle} format={f} hidden={f !== shownFormat} posterRef={f === 'story' ? storyRef : postRef} width={posterWidth} receipt={receipt} media={media} />)}
        </View>

        <View style={[styles.actions, { width: posterWidth }]}>
          <SpringPressable containerStyle={styles.shareButtonWrap} disabled={sharing} onPress={() => void share()} style={[styles.shareButton, sharing && styles.disabled]}>
            {sharing ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="share-social-outline" size={19} />}
            <Text style={styles.shareText}>{sharing ? 'Opening' : 'Share wrapped'}</Text>
          </SpringPressable>
          <SpringPressable accessibilityLabel="Save wrapped to photos" containerStyle={styles.saveButtonWrap} disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.ink} /> : <WiggleIcon color={colors.ink} name="download-outline" size={19} />}
          </SpringPressable>
        </View>
        <Pressable onPress={() => goHomeSafely(navigation)} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const FRAME_BORDER = StyleSheet.hairlineWidth;

/**
 * One full-size poster. Memoised on stable props, so a format toggle only flips `hidden` (a display
 * change) instead of re-rendering the poster's whole SVG and text tree.
 */
const PosterSlot = memo(function PosterSlot({ Component, format, hidden, posterRef, width, receipt, media }: {
  Component: ComponentType<WrappedStyleComponentProps>;
  format: WrappedFormat;
  hidden: boolean;
  posterRef: RefObject<ViewInstance | null>;
  width: number;
  receipt: WrappedReceipt;
  media: WrappedMedia;
}) {
  // The same element instance across a hide/show, so React bails out of the poster subtree entirely.
  const poster = useMemo(() => <Component posterRef={posterRef} format={format} width={width} receipt={receipt} media={media} />, [Component, format, posterRef, width, receipt, media]);
  return <View style={hidden ? styles.hidden : undefined}>{poster}</View>;
});

/** Wait for media, then two frames so freshly set images have painted before the snapshot. */
async function settle(ready: Promise<void>) {
  await ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

const FORMAT_OPTIONS = [
  { value: 'post', label: 'Post', a11y: 'Post format, 4 by 5' },
  { value: 'story', label: 'Story', a11y: 'Story format, 9 by 16' },
] as const;
const OPTION_W = 84;
const OPTION_H = 34;
const INSET = 3;
const STRETCH = 20;

/**
 * Post / Story segmented control. The pill thumb travels like a drop of liquid:
 * it stretches toward where it is going, then springs back to shape, while the
 * labels crossfade and the whole control gives a little under the finger.
 * Same springs as LiquidSwitch in CoffeeMenu.
 */
const LiquidToggle = memo(function LiquidToggle({ value, onChange }: { value: WrappedFormat; onChange: (value: WrappedFormat) => void }) {
  const reduced = useReducedMotion();
  // The toggle owns its selection (`value` is only the starting point) so a tap repaints it immediately;
  // the parent hears about it afterwards, in a transition.
  const [selected, setSelected] = useState(value);
  const position = useSharedValue(value === 'story' ? 1 : 0);
  const squish = useSharedValue(0);
  const press = useSharedValue(0);

  // Runs on the UI thread from the moment it is called; never waits for React to commit anything.
  const animateTo = (next: WrappedFormat) => {
    const index = next === 'story' ? 1 : 0;
    // Reduced motion: a short slide, no stretch or overshoot.
    if (reduced) { position.value = withTiming(index, { duration: 140 }); squish.value = 0; return; }
    position.value = withSpring(index, { damping: 16, stiffness: 190, mass: 0.7 });
    squish.value = 1;
    squish.value = withSpring(0, { damping: 12, stiffness: 160 });
  };

  const thumb = useAnimatedStyle(() => {
    const grow = squish.value * STRETCH;
    // Early in the move the extra length sits ahead of the thumb, late in the move it trails behind,
    // in either direction, so the pill reads as a drop pulling itself across.
    return {
      width: OPTION_W + grow,
      transform: [
        { translateX: interpolate(position.value, [0, 1], [0, OPTION_W]) - grow * position.value },
        { scaleY: 1 - squish.value * 0.1 },
      ],
    };
  });
  const control = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.04 }] }));

  const choose = (next: WrappedFormat) => {
    if (next === selected) return;
    void Haptics.selectionAsync().catch(() => undefined);
    animateTo(next);
    setSelected(next);
    // The poster swap is a transition: interruptible, and never ahead of the next tap.
    startTransition(() => onChange(next));
  };

  return <Reanimated.View accessibilityRole="tablist" style={[styles.toggle, control]}>
    <Reanimated.View pointerEvents="none" style={[styles.thumb, thumb]} />
    {FORMAT_OPTIONS.map((option, i) => <Pressable
      key={option.value}
      accessibilityRole="tab"
      accessibilityState={{ selected: selected === option.value }}
      accessibilityLabel={option.a11y}
      onPress={() => choose(option.value)}
      onPressIn={() => { press.value = withSpring(1, { damping: 18, stiffness: 320 }); }}
      onPressOut={() => { press.value = withSpring(0, { damping: 12, stiffness: 220 }); }}
      style={styles.toggleOption}
    >
      <ToggleLabel label={option.label} index={i} position={position} />
    </Pressable>)}
  </Reanimated.View>;
});

/** Label colour follows the thumb, so the two labels crossfade as it passes. */
function ToggleLabel({ label, index, position }: { label: string; index: number; position: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(Math.min(1, Math.abs(position.value - index)), [0, 1], [colors.ink, colors.muted]),
  }));
  return <Reanimated.Text allowFontScaling={false} style={[styles.toggleText, style]}>{label}</Reanimated.Text>;
}

/** Receipt header strings in the event's own time zone, e.g. "SAT 22 NOV 2026", "9:04 PM", "22 NOV 2026". */
function receiptDate(startsAt: string, timeZone?: string) {
  const date = new Date(startsAt);
  const format = (options: Intl.DateTimeFormatOptions) => {
    try { return new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).formatToParts(date); }
    catch { return new Intl.DateTimeFormat('en-GB', options).formatToParts(date); }
  };
  const part = (parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  const day = format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const clock = format({ hour: 'numeric', minute: '2-digit', hour12: true });
  const stampDate = `${part(day, 'day')} ${part(day, 'month').slice(0, 3)} ${part(day, 'year')}`.toUpperCase();
  return {
    date: `${part(day, 'weekday')} ${stampDate}`.toUpperCase(),
    time: `${part(clock, 'hour')}:${part(clock, 'minute')} ${part(clock, 'dayPeriod').replace(/[^a-z]/gi, '')}`.toUpperCase(),
    stampDate,
  };
}

/** Captures the square-cornered card (not the rounded preview frame) as an opaque PNG: 1080x1350 post or 1080x1920 story. */
function capturePoster(ref: React.RefObject<ViewInstance | null>, format: WrappedFormat) {
  const size = WRAPPED_FORMATS[format].export;
  return captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: size.width, height: size.height });
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 10, letterSpacing: 2.2 },
  picker: { marginHorizontal: -20, marginBottom: 14 },
  hidden: { display: 'none' },
  posterFrame: { overflow: 'hidden', backgroundColor: colors.canvas, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  toggle: { flexDirection: 'row', padding: INSET, marginBottom: 12, borderRadius: 999, backgroundColor: colors.surface },
  thumb: { position: 'absolute', left: INSET, top: INSET, height: OPTION_H, borderRadius: 999, backgroundColor: colors.canvas, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  toggleOption: { width: OPTION_W, height: OPTION_H, alignItems: 'center', justifyContent: 'center' },
  toggleText: { fontFamily: fonts.semibold, fontSize: 12 },
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, alignItems: 'center' },
  actions: { flexDirection: 'row', gap: 9, marginTop: 12 },
  shareButtonWrap: { flex: 1 },
  saveButtonWrap: { width: 58 },
  shareButton: { width: '100%', minHeight: 56, borderRadius: 19, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 12 },
  saveButton: { width: '100%', minHeight: 56, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: .55 },
  doneButton: { width: '100%', minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
});
