import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  cancelAnimation, Easing, FadeIn, FadeInDown, LinearTransition, SlideInDown, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, ZoomIn,
} from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Bottle } from '../components/Bottle';
import { CountUp } from '../components/CountUp';
import { SuccessTick } from '../components/SuccessTick';
import { SpringPressable } from '../components/Motion';
import { getCachedEventBar, getEventBar, isFizzy, tintFor } from '../lib/bar';
import { applyScan, groupDetections, prepareScanPhoto, scanBarPhoto, type PreparedPhoto, type ScanDetection, type ScanLine } from '../lib/barScan';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { usePlatinum } from '../lib/platinum';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { SHEET_EDGE, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'BarScan'>;
type Stage = 'camera' | 'scanning' | 'review' | 'saving' | 'done';

const AI = '#3B8BFF';
const STATUS = ['Finding bottles', 'Reading labels', 'Checking fill levels', 'Matching to your bar'];
/** The scan always runs at least this long, so the result lands after the sweep rather than mid-flash. */
const MIN_SCAN_MS = 2200;
/** A new line the AI could not name with any certainty (no stock match and no readable brand). */
const isUnsure = (line: ScanLine) => line.custom && line.brands.length === 0;

export function BarScanScreen({ navigation, route }: Props) {
  const { eventId, autoQuantity } = route.params;
  const { platinum } = usePlatinum();
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [stage, setStage] = useState<Stage>('camera');
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [detections, setDetections] = useState<ScanDetection[]>([]);
  const [lines, setLines] = useState<ScanLine[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [saved, setSaved] = useState<ScanLine[]>([]);
  const attempt = useRef(0);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; attempt.current++; }, []);

  // Platinum only. The server refuses too; this just keeps a lapsed member out of a dead end.
  useEffect(() => {
    if (platinum && !platinum.active) {
      Alert.alert('drink2 Platinum', 'AI bar scan is a Platinum feature.');
      goBackSafely(navigation);
    }
  }, [navigation, platinum]);

  const reset = useCallback(() => {
    attempt.current++;
    setStage('camera'); setPhoto(null); setDetections([]); setLines([]); setExcluded(new Set()); setFocus(null);
  }, []);

  const run = useCallback(async (uri: string, width?: number, height?: number) => {
    const run = ++attempt.current;
    setStage('scanning');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    const started = Date.now();
    try {
      const prepared = await prepareScanPhoto(uri, width, height);
      if (run !== attempt.current) return;
      setPhoto(prepared);
      const result = await scanBarPhoto(eventId, prepared.base64);
      const wait = MIN_SCAN_MS - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      if (run !== attempt.current || !mounted.current) return;
      setDetections(result.items);
      const grouped = groupDetections(result.items);
      setLines(grouped);
      // Unreadable extras (no matching line, no brand) start unticked: the member opts them in.
      setExcluded(new Set(grouped.filter(isUnsure).map((line) => line.id)));
      setStage('review');
      void Haptics.notificationAsync(result.items.length ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    } catch (error) {
      if (run !== attempt.current || !mounted.current) return;
      Alert.alert('Scan failed', error instanceof Error ? error.message : 'Please try again.');
      reset();
    }
  }, [eventId, reset]);

  const capture = async () => {
    if (!camera.current || capturing) return;
    setCapturing(true);
    try {
      const shot = await camera.current.takePictureAsync({ quality: .85, exif: false, shutterSound: true });
      if (shot?.uri) void run(shot.uri, shot.width, shot.height);
    } catch {
      Alert.alert('Camera', 'The photo could not be taken. Try again.');
    } finally {
      if (mounted.current) setCapturing(false);
    }
  };

  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: .9, allowsEditing: false });
    const asset = result.canceled ? null : result.assets[0];
    if (asset) void run(asset.uri, asset.width, asset.height);
  };

  const chosen = lines.filter((line) => !excluded.has(line.id));
  const save = async () => {
    if (!chosen.length || stage === 'saving') return;
    setStage('saving');
    try {
      const current = getCachedEventBar(eventId) ?? await getEventBar(eventId);
      await applyScan(eventId, chosen, current, !autoQuantity);
      if (!mounted.current) return;
      setSaved(chosen);
      setStage('done');
    } catch (error) {
      if (!mounted.current) return;
      setStage('review');
      Alert.alert('Could not update the bar', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const toggle = (id: string) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setExcluded((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };

  return <View style={s.screen}>
    <StatusBar style="light" />
    {stage === 'done'
      ? <AddedStage lines={saved} photo={photo} levels={!autoQuantity} onDone={() => goBackSafely(navigation)} />
      : stage === 'camera'
      ? <CameraStage camera={camera} capturing={capturing} granted={permission?.granted === true} canAsk={permission?.canAskAgain !== false} onAsk={() => void requestPermission()} onCapture={() => void capture()} onPick={() => void pick()} onClose={() => goBackSafely(navigation)} />
      : <ResultStage
        stage={stage}
        photo={photo}
        detections={detections}
        lines={lines}
        excluded={excluded}
        focus={focus}
        autoQuantity={autoQuantity}
        bottomInset={insets.bottom}
        onFocus={(id) => setFocus((current) => (current === id ? null : id))}
        onToggle={toggle}
        onRetake={reset}
        onSave={() => void save()}
        onClose={() => goBackSafely(navigation)}
        chosenCount={chosen.length}
      />}
  </View>;
}

// --------------------------------------------------------------------------------------------
// Camera
// --------------------------------------------------------------------------------------------

function CameraStage({ camera, capturing, granted, canAsk, onAsk, onCapture, onPick, onClose }: {
  camera: RefObject<CameraView | null>;
  capturing: boolean;
  granted: boolean;
  canAsk: boolean;
  onAsk: () => void;
  onCapture: () => void;
  onPick: () => void;
  onClose: () => void;
}) {
  return <View style={StyleSheet.absoluteFill}>
    {granted ? <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" /> : null}
    <LinearGradient pointerEvents="none" colors={['#000000AA', '#00000000']} style={s.topShade} />
    <LinearGradient pointerEvents="none" colors={['#00000000', '#000000CC']} style={s.bottomShade} />
    <SafeAreaView edges={['top', 'bottom']} style={s.cameraChrome}>
      <TopBar onClose={onClose} />
      {granted ? <>
        <View style={s.viewfinderWrap}><Viewfinder /></View>
        <Text style={s.hint}>Fit your bottles in the frame. Clear bottles get their fill level read too.</Text>
        <View style={s.shutterRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose a photo" hitSlop={10} onPress={onPick} style={s.sideButton}>
            <Ionicons color="#FFFFFF" name="images-outline" size={22} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Scan the bar" disabled={capturing} onPress={onCapture} style={({ pressed }) => [s.shutter, pressed && s.shutterPressed]}>
            <View style={s.shutterInner}>{capturing ? <ActivityIndicator color={colors.ink} /> : <Ionicons color={AI} name="sparkles" size={24} />}</View>
          </Pressable>
          <View style={s.sideButton} />
        </View>
      </> : <View style={s.permission}>
        <View style={s.permissionIcon}><Ionicons color="#FFFFFF" name="camera-outline" size={26} /></View>
        <Text style={s.permissionTitle}>Camera access</Text>
        <Text style={s.permissionText}>drink2 needs the camera to scan your bottles. Photos are only used for the scan.</Text>
        <SpringPressable accessibilityRole="button" onPress={canAsk ? onAsk : () => void Linking.openSettings()} style={s.permissionButton}>
          <Text style={s.permissionButtonText}>{canAsk ? 'Allow camera' : 'Open settings'}</Text>
        </SpringPressable>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onPick} style={s.permissionLink}><Text style={s.permissionLinkText}>Choose a photo instead</Text></Pressable>
      </View>}
    </SafeAreaView>
  </View>;
}

function TopBar({ onClose, light = true }: { onClose: () => void; light?: boolean }) {
  return <View style={s.topBar}>
    <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose} style={s.closeButton}>
      <Ionicons color={light ? '#FFFFFF' : colors.ink} name="close" size={24} />
    </Pressable>
    <View style={s.closeButton} />
  </View>;
}

/** Four corner brackets that breathe gently, so the frame feels alive without being busy. */
function Viewfinder() {
  const reduced = useReducedMotion();
  const breathe = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    breathe.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(breathe);
  }, [breathe, reduced]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 - breathe.value * .025 }], opacity: .75 + breathe.value * .25 }));
  return <Reanimated.View pointerEvents="none" style={[s.viewfinder, style]}>
    <View style={[s.corner, s.cornerTL]} />
    <View style={[s.corner, s.cornerTR]} />
    <View style={[s.corner, s.cornerBL]} />
    <View style={[s.corner, s.cornerBR]} />
  </Reanimated.View>;
}

// --------------------------------------------------------------------------------------------
// Added to the bar: the payoff
// --------------------------------------------------------------------------------------------

const SHELF_MAX = 7;
const SHELF_START = 760;
const SHELF_STEP = 110;
/** Long enough to watch the last bottle land and read the summary; Done skips it. */
const AUTO_CLOSE_MS = 4200;

/**
 * One choreographed beat: the photo sinks back, the success mark lands, the count rolls up, then
 * the scanned bottles rise onto a lit shelf one by one and fill to their real levels.
 */
function AddedStage({ lines, photo, levels, onDone }: { lines: ScanLine[]; photo: PreparedPhoto | null; levels: boolean; onDone: () => void }) {
  const reduced = useReducedMotion();
  const containers = lines.reduce((sum, line) => sum + line.count, 0);
  const shelf = useMemo(() => [...lines].sort((a, b) => Number(b.kind === 'alcohol') - Number(a.kind === 'alcohol') || b.count - a.count).slice(0, SHELF_MAX), [lines]);
  const more = Math.max(0, lines.length - shelf.length);
  const pours = lines.filter((line) => line.kind === 'alcohol').length;
  const mixers = lines.filter((line) => line.kind !== 'alcohol').length;
  const fresh = lines.filter((line) => line.custom).length;
  const measured = lines.filter((line) => line.measured).length;
  const breakdown = [
    pours ? `${pours} ${pours === 1 ? 'pour' : 'pours'}` : null,
    mixers ? `${mixers} ${mixers === 1 ? 'mixer' : 'mixers'}` : null,
    fresh ? `${fresh} new ${fresh === 1 ? 'line' : 'lines'}` : null,
  ].filter(Boolean).join(' · ');
  const settleAt = reduced ? 0 : SHELF_START + shelf.length * SHELF_STEP + 300;

  // Fires once: a parent re-render must never replay the buzz or restart the close timer.
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const timer = setTimeout(() => done.current(), AUTO_CLOSE_MS + settleAt);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <View style={s.added}>
    {photo ? <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} /> : null}
    <Reanimated.View entering={reduced ? undefined : FadeIn.duration(500)} style={[StyleSheet.absoluteFill, s.addedShade]} />
    <SafeAreaView edges={['top', 'bottom']} style={s.added}>
      <View style={s.addedBody}>
        <SuccessTick size={96} color={AI} tickColor="#FFFFFF" delay={120} />
        <Reanimated.Text entering={reduced ? undefined : FadeInDown.delay(420).duration(480).easing(Easing.out(Easing.cubic))} style={s.addedTitle}>Added to your bar</Reanimated.Text>
        <Reanimated.View entering={reduced ? undefined : FadeInDown.delay(540).duration(480).easing(Easing.out(Easing.cubic))} style={s.addedCountRow}>
          <CountUp value={containers} replay={1} style={s.addedCount} />
          <Text style={s.addedUnit}>{containers === 1 ? 'item' : 'items'} on {lines.length} {lines.length === 1 ? 'line' : 'lines'}</Text>
        </Reanimated.View>

        <View style={s.shelf}>
          <View style={s.shelfRow}>
            {shelf.map((line, index) => <ShelfBottle key={line.id} line={line} delay={SHELF_START + index * SHELF_STEP} reduced={reduced} tick={index < 5} />)}
            {more ? <Reanimated.View entering={reduced ? undefined : ZoomIn.delay(SHELF_START + shelf.length * SHELF_STEP).springify().damping(12)} style={s.shelfSlot}>
              <View style={s.shelfMore}><Text style={s.shelfMoreText}>+{more}</Text></View>
            </Reanimated.View> : null}
          </View>
          <Reanimated.View entering={reduced ? undefined : FadeIn.delay(SHELF_START - 160).duration(420)} style={s.shelfGlass}>
            <LinearGradient colors={['#3B8BFF00', '#7DB4FF', '#3B8BFF00']} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={StyleSheet.absoluteFill} />
          </Reanimated.View>
          <View style={s.shelfLabels}>
            {shelf.map((line, index) => <Reanimated.Text key={line.id} entering={reduced ? undefined : FadeIn.delay(SHELF_START + index * SHELF_STEP + 160).duration(300)} numberOfLines={1} style={s.shelfLabel}>{line.name}</Reanimated.Text>)}
            {more ? <View style={s.shelfSlot} /> : null}
          </View>
        </View>

        <Reanimated.Text entering={reduced ? undefined : FadeIn.delay(settleAt).duration(400)} style={s.addedBreakdown}>{breakdown}</Reanimated.Text>
        {levels && measured ? <Reanimated.View entering={reduced ? undefined : FadeIn.delay(settleAt + 120).duration(400)} style={s.addedAi}>
          <Ionicons color={AI} name="sparkles" size={13} />
          <Text style={s.addedAiText}>Fill levels set from your photo</Text>
        </Reanimated.View> : null}
      </View>
      <Reanimated.View entering={reduced ? undefined : FadeInDown.delay(settleAt + 200).duration(420)}>
        <SpringPressable accessibilityRole="button" onPress={onDone} style={s.doneButton}><Text style={s.doneButtonText}>Done</Text></SpringPressable>
      </Reanimated.View>
    </SafeAreaView>
  </View>;
}

/** A bottle that rises onto the shelf with a spring, then fills to the level the scan found. */
function ShelfBottle({ line, delay, reduced, tick }: { line: ScanLine; delay: number; reduced: boolean; tick: boolean }) {
  const target = line.canned ? 1 : Math.max(.12, Math.min(1, line.quantity / Math.max(1, line.count)));
  const [level, setLevel] = useState(reduced ? target : 0);
  const rise = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    rise.value = withDelay(delay, withSpring(1, { damping: 13, stiffness: 170, mass: .7 }));
    const landed = setTimeout(() => {
      setLevel(target);
      if (tick) void Haptics.selectionAsync().catch(() => undefined);
    }, delay + 180);
    return () => { clearTimeout(landed); cancelAnimation(rise); };
  }, [delay, reduced, rise, target, tick]);
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, rise.value * 1.6), transform: [{ translateY: (1 - rise.value) * 46 }] }));
  return <Reanimated.View accessible accessibilityLabel={`${line.name} added`} style={[s.shelfSlot, style]}>
    <View style={s.shelfBottle}><Bottle level={level} tint={tintFor(line.itemKey)} fizzy={isFizzy(line.itemKey)} /></View>
  </Reanimated.View>;
}

// --------------------------------------------------------------------------------------------
// Scanning + review
// --------------------------------------------------------------------------------------------

function ResultStage({ stage, photo, detections, lines, excluded, focus, autoQuantity, bottomInset, onFocus, onToggle, onRetake, onSave, onClose, chosenCount }: {
  stage: Exclude<Stage, 'camera' | 'done'>;
  photo: PreparedPhoto | null;
  detections: ScanDetection[];
  lines: ScanLine[];
  excluded: Set<string>;
  focus: string | null;
  autoQuantity: boolean;
  bottomInset: number;
  onFocus: (id: string) => void;
  onToggle: (id: string) => void;
  onRetake: () => void;
  onSave: () => void;
  onClose: () => void;
  chosenCount: number;
}) {
  const { width, height } = useWindowDimensions();
  const scanning = stage === 'scanning';
  const showSheet = stage === 'review' || stage === 'saving';
  // The photo sits in the top part of the screen at its own proportions, so boxes land exactly on the bottles.
  // Once results are in, the photo steps back to make room for a tall, uncluttered list.
  const area = { width: width - 24, height: showSheet ? height * .3 : height * .7 };
  const frame = useMemo(() => {
    if (!photo) return { width: area.width, height: area.width * 1.3 };
    const scale = Math.min(area.width / photo.width, area.height / photo.height);
    return { width: photo.width * scale, height: photo.height * scale };
  }, [area.height, area.width, photo]);
  const focused = focus ? new Set(lines.find((line) => line.id === focus)?.detections ?? []) : null;
  const boxedCount = detections.filter((item) => item.box).length;
  const lineOf = useMemo(() => {
    const map = new Map<number, ScanLine>();
    lines.forEach((line) => line.detections.forEach((index) => map.set(index, line)));
    return map;
  }, [lines]);

  return <SafeAreaView edges={['top']} style={s.resultScreen}>
    <TopBar onClose={onClose} />
    <Reanimated.View layout={LinearTransition.duration(420).easing(Easing.out(Easing.cubic))} style={[s.photoArea, { height: area.height }]}>
      <Reanimated.View layout={LinearTransition.duration(420).easing(Easing.out(Easing.cubic))} style={[s.photoFrame, frame]}>
        {photo ? <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <View style={[StyleSheet.absoluteFill, s.photoPlaceholder]} />}
        {scanning ? <ScanSweep height={frame.height} /> : null}
        {!scanning ? detections.map((item, index) => {
          if (!item.box) return null;
          const line = lineOf.get(index);
          const off = line ? excluded.has(line.id) : false;
          const dim = (focused && !focused.has(index)) || off;
          // A packed shelf gets clean boxes only; tapping a row still labels that drink's boxes.
          const labelled = boxedCount <= 14 || Boolean(focused?.has(index));
          return <DetectionBox key={index} index={index} item={item} frame={frame} dim={dim} labelled={labelled} />;
        }) : null}
      </Reanimated.View>
    </Reanimated.View>

    {scanning ? <StatusTicker /> : null}

    {showSheet ? <Reanimated.View entering={SlideInDown.springify().damping(20).stiffness(170)} style={[s.sheet, { marginBottom: sheetGap(bottomInset) }]}>
      <View style={s.sheetGrip} />
      {lines.length ? <>
        <Text style={s.sheetTitle}>Found {detections.length} {detections.length === 1 ? 'item' : 'items'}</Text>
        <Text style={s.sheetSub}>{autoQuantity ? 'Levels stay automatic. ' : ''}Tap a row to find it. Untick to leave it out.</Text>
        <ScrollView style={s.lineList} contentContainerStyle={s.lineListContent} showsVerticalScrollIndicator={false}>
          {lines.map((line, index) => <ScanRow key={line.id} index={index} line={line} on={!excluded.has(line.id)} focused={focus === line.id} onFocus={() => onFocus(line.id)} onToggle={() => onToggle(line.id)} />)}
        </ScrollView>
        <SpringPressable accessibilityRole="button" disabled={!chosenCount || stage === 'saving'} onPress={onSave} style={[s.addButton, (!chosenCount || stage === 'saving') && s.addButtonOff]}>
          {stage === 'saving' ? <ActivityIndicator color="#FFFFFF" /> : <>
            <Ionicons color="#FFFFFF" name="sparkles" size={17} />
            <Text style={s.addText}>{chosenCount ? `Add ${chosenCount} to stock` : 'Nothing selected'}</Text>
          </>}
        </SpringPressable>
        <Pressable accessibilityRole="button" hitSlop={6} onPress={onRetake} style={s.retake}><Text style={s.retakeText}>Retake</Text></Pressable>
      </> : <View style={s.empty}>
        <Ionicons color={colors.muted} name="wine-outline" size={28} />
        <Text style={s.sheetTitle}>No bottles found</Text>
        <Text style={[s.sheetSub, s.center]}>Try again closer, in better light, with the labels facing the camera.</Text>
        <SpringPressable accessibilityRole="button" onPress={onRetake} style={s.addButton}><Text style={s.addText}>Try again</Text></SpringPressable>
      </View>}
    </Reanimated.View> : null}
  </SafeAreaView>;
}

/** The laser: a bright line with a soft blue wake, sweeping up and down the photo over a faint dot grid. */
function ScanSweep({ height }: { height: number }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduced) { y.value = .5; return; }
    y.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.cubic) }), -1, true);
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 900 })), -1, false);
    return () => { cancelAnimation(y); cancelAnimation(pulse); };
  }, [pulse, reduced, y]);
  const band = 110;
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * height - band / 2 }] }));
  const grid = useAnimatedStyle(() => ({ opacity: .18 + pulse.value * .18 }));
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <View style={[StyleSheet.absoluteFill, s.scanDim]} />
    <Reanimated.View style={[StyleSheet.absoluteFill, grid]}><DotGrid /></Reanimated.View>
    <Reanimated.View style={[s.band, { height: band }, sweep]}>
      <LinearGradient colors={['#3B8BFF00', '#3B8BFF40', '#3B8BFF00']} locations={[0, .5, 1]} style={StyleSheet.absoluteFill} />
      <View style={s.laser} />
    </Reanimated.View>
  </View>;
}

function DotGrid() {
  const rows = 18;
  const cols = 12;
  return <View style={s.grid}>
    {Array.from({ length: rows }, (_, r) => <View key={r} style={s.gridRow}>
      {Array.from({ length: cols }, (__, c) => <View key={c} style={s.gridDot} />)}
    </View>)}
  </View>;
}

function StatusTicker() {
  const [index, setIndex] = useState(0);
  const [long, setLong] = useState(false);
  useEffect(() => { const timer = setInterval(() => setIndex((value) => (value + 1) % STATUS.length), 1800); return () => clearInterval(timer); }, []);
  // A packed shelf takes a while: say so, so it never looks stuck.
  useEffect(() => { const timer = setTimeout(() => setLong(true), 10_000); return () => clearTimeout(timer); }, []);
  return <View style={s.ticker}>
    <View style={s.tickerPill}>
      <ActivityIndicator color={AI} size="small" />
      <CrossfadeText text={`${STATUS[index]}…`} sizer={`${STATUS.reduce((a, b) => (b.length > a.length ? b : a))}…`} style={s.tickerText} />
    </View>
    <CrossfadeText text={long ? LONG_SCAN : 'drink2 AI is reading your bar'} sizer={LONG_SCAN} style={s.tickerSub} containerStyle={s.tickerSubBox} />
  </View>;
}

const LONG_SCAN = 'Big shelf. Counting every bottle, this can take up to a minute.';

/**
 * Two text layers in the same spot: when the text changes, the new line fades in exactly as the
 * old one fades out, so it melts from one to the next. An invisible copy of the longest line
 * holds the size, so nothing around it ever resizes or jumps.
 */
function CrossfadeText({ text, sizer, style, containerStyle }: { text: string; sizer: string; style: TextStyle; containerStyle?: ViewStyle }) {
  const reduced = useReducedMotion();
  const [layers, setLayers] = useState<[string, string]>([text, '']);
  const front = useRef(0);
  const progress = useSharedValue(0);
  useEffect(() => {
    if (layers[front.current] === text) return;
    const next = front.current === 0 ? 1 : 0;
    front.current = next;
    setLayers((current) => { const updated: [string, string] = [current[0], current[1]]; updated[next] = text; return updated; });
    progress.value = withTiming(next, { duration: reduced ? 0 : 560, easing: Easing.inOut(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const first = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const second = useAnimatedStyle(() => ({ opacity: progress.value }));
  return <View style={containerStyle}>
    <Text accessible={false} importantForAccessibility="no-hide-descendants" style={[style, s.sizer]}>{sizer}</Text>
    <Reanimated.Text accessibilityLiveRegion="polite" style={[style, s.layer, first]}>{layers[0]}</Reanimated.Text>
    <Reanimated.Text style={[style, s.layer, second]}>{layers[1]}</Reanimated.Text>
  </View>;
}

/** A box that springs onto each bottle in turn, with a label chip naming it. */
function DetectionBox({ item, index, frame, dim, labelled }: { item: ScanDetection; index: number; frame: { width: number; height: number }; dim: boolean; labelled: boolean }) {
  const [x1, y1, x2, y2] = item.box!;
  const left = x1 * frame.width;
  const top = y1 * frame.height;
  const width = (x2 - x1) * frame.width;
  const height = (y2 - y1) * frame.height;
  const pop = useSharedValue(0);
  // Staggered, but capped so a shelf of 80 still lands within about a second and a half.
  useEffect(() => { pop.value = withDelay(440 + Math.min(index * 60, 1400), withSpring(1, { damping: 14, stiffness: 180 })); }, [index, pop]);
  const style = useAnimatedStyle(() => ({ opacity: pop.value * (dim ? .28 : 1), transform: [{ scale: .85 + pop.value * .15 }] }));
  const label = item.fill !== null ? `${item.name} · ${Math.round(item.fill * 100)}%` : item.name;
  const chipAbove = top > 26;
  return <Reanimated.View pointerEvents="none" style={[s.box, { left, top, width, height }, style]}>
    {item.fill !== null ? <View style={[s.fillLine, { top: `${Math.round((1 - item.fill) * 100)}%` }]} /> : null}
    {labelled ? <View style={[s.chip, chipAbove ? s.chipAbove : s.chipInside]}>
      <Text numberOfLines={1} style={s.chipText}>{label}</Text>
    </View> : null}
  </Reanimated.View>;
}

function ScanRow({ line, index, on, focused, onFocus, onToggle }: { line: ScanLine; index: number; on: boolean; focused: boolean; onFocus: () => void; onToggle: () => void }) {
  const level = line.canned ? 1 : Math.min(1, line.quantity / Math.max(1, line.count));
  const amount = line.canned ? `${line.count} ${line.count === 1 ? 'can' : 'cans'}`
    : line.count > 1 ? `${line.count} bottles${line.measured ? `, ${Math.round(line.quantity * 100)}% total` : ''}`
    : line.measured ? `${Math.round(line.quantity * 100)}% full` : 'Counted as full';
  const sub = isUnsure(line) ? 'Not sure what this is' : [line.brands.join(', ') || null, line.custom ? 'New line' : null].filter(Boolean).join(' · ');
  return <Reanimated.View entering={FadeInDown.delay(140 + index * 55).duration(320)}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${line.name}, ${amount}`} accessibilityHint="Shows it on the photo" onPress={onFocus} style={[s.row, focused && s.rowFocused, !on && s.rowOff]}>
      <View style={s.rowBottle}><Bottle level={level} tint={tintFor(line.itemKey)} fizzy={isFizzy(line.itemKey)} /></View>
      <View style={s.rowCopy}>
        <Text numberOfLines={1} style={s.rowName}>{line.name}</Text>
        {sub ? <Text numberOfLines={1} style={s.rowSub}>{sub}</Text> : null}
        <View style={s.rowAmountLine}>
          {line.measured ? <Ionicons color={AI} name="sparkles" size={11} /> : null}
          <Text style={[s.rowAmount, line.measured && s.rowAmountAi]}>{amount}</Text>
        </View>
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Include ${line.name}`} hitSlop={10} onPress={onToggle} style={[s.check, on && s.checkOn]}>
        {on ? <Ionicons color="#FFFFFF" name="checkmark" size={15} /> : null}
      </Pressable>
    </Pressable>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 160 },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 240 },
  cameraChrome: { flex: 1 },
  topBar: { height: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewfinderWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  viewfinder: { width: '100%', aspectRatio: .78, maxHeight: '92%' },
  corner: { position: 'absolute', width: 38, height: 38, borderColor: '#FFFFFF' },
  cornerTL: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 18 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 18 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 18 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 18 },
  hint: { color: '#FFFFFFD9', fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, textAlign: 'center', paddingHorizontal: 40, marginBottom: 22 },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 40, paddingBottom: 14 },
  sideButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 82, height: 82, borderRadius: 41, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  shutterPressed: { transform: [{ scale: .94 }] },
  shutterInner: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36 },
  permissionIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  permissionTitle: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 22, marginTop: 18 },
  permissionText: { color: '#FFFFFFB3', fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8 },
  permissionButton: { alignSelf: 'stretch', minHeight: 54, borderRadius: 999, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginTop: 26 },
  permissionButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  permissionLink: { paddingVertical: 14 },
  permissionLinkText: { color: '#FFFFFFB3', fontFamily: fonts.semibold, fontSize: 13 },
  resultScreen: { flex: 1, backgroundColor: '#000000' },
  photoArea: { alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  photoFrame: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#111111' },
  photoPlaceholder: { backgroundColor: '#111111' },
  scanDim: { backgroundColor: '#00081A55' },
  grid: { flex: 1, justifyContent: 'space-evenly' },
  gridRow: { flexDirection: 'row', justifyContent: 'space-evenly' },
  gridDot: { width: 2.5, height: 2.5, borderRadius: 1.25, backgroundColor: '#9CC4FF' },
  band: { position: 'absolute', left: 0, right: 0, justifyContent: 'center' },
  laser: { height: 2, backgroundColor: '#BFD9FF', shadowColor: AI, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  ticker: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  tickerPill: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 999, backgroundColor: '#FFFFFF14', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF2E', paddingHorizontal: 18, paddingVertical: 12, minWidth: 230, justifyContent: 'center' },
  tickerText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  tickerSub: { color: '#FFFFFF80', fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  tickerSubBox: { alignSelf: 'stretch', marginHorizontal: 40 },
  sizer: { opacity: 0 },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, textAlign: 'center' },
  box: { position: 'absolute', borderRadius: 10, borderWidth: 2, borderColor: AI, backgroundColor: '#3B8BFF14' },
  fillLine: { position: 'absolute', left: 3, right: 3, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF', opacity: .9 },
  chip: { position: 'absolute', left: -2, maxWidth: 170, borderRadius: 8, backgroundColor: AI, paddingHorizontal: 8, paddingVertical: 3 },
  chipAbove: { top: -24 },
  chipInside: { top: 4, left: 4 },
  chipText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 10.5 },
  added: { flex: 1, backgroundColor: '#000000' },
  addedShade: { backgroundColor: '#000000B8' },
  addedBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  addedTitle: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 26, lineHeight: 32, letterSpacing: -.8, marginTop: 26, textAlign: 'center' },
  addedCountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 },
  addedCount: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 30, letterSpacing: -1 },
  addedUnit: { color: '#FFFFFFB3', fontFamily: fonts.medium, fontSize: 15 },
  shelf: { alignSelf: 'stretch', marginTop: 34, alignItems: 'center' },
  shelfRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, minHeight: 96 },
  shelfSlot: { width: 46, alignItems: 'center' },
  shelfBottle: { transform: [{ scale: .82 }] },
  shelfLabels: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 8 },
  shelfLabel: { width: 46, color: '#FFFFFFB3', fontFamily: fonts.semibold, fontSize: 9.5, textAlign: 'center' },
  shelfMore: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  shelfMoreText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 13 },
  shelfGlass: { alignSelf: 'stretch', height: 3, borderRadius: 2, marginTop: 2, marginHorizontal: 6, overflow: 'hidden' },
  addedBreakdown: { color: '#FFFFFF99', fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 30 },
  addedAi: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  addedAiText: { color: AI, fontFamily: fonts.semibold, fontSize: 12.5 },
  doneButton: { minHeight: 56, borderRadius: 999, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginHorizontal: 24 },
  doneButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15.5 },
  sheet: { flex: 1, marginTop: 14, marginHorizontal: SHEET_EDGE, borderRadius: 34, overflow: 'hidden', backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  sheetGrip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 14 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 21, lineHeight: 27, letterSpacing: -.6 },
  sheetSub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 3 },
  center: { textAlign: 'center' },
  lineList: { flex: 1, marginTop: 12 },
  lineListContent: { gap: 8, paddingBottom: 8 },
  row: { minHeight: 80, borderRadius: 18, backgroundColor: colors.surface, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  rowFocused: { borderColor: AI, backgroundColor: '#EEF5FF' },
  rowOff: { opacity: .45 },
  rowBottle: { width: 46, height: 72, alignItems: 'center', justifyContent: 'center', transform: [{ scale: .76 }] },
  rowCopy: { flex: 1, marginLeft: 6, marginRight: 10 },
  rowName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14.5, lineHeight: 19 },
  rowSub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 15, marginTop: 1 },
  rowAmountLine: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  rowAmount: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  rowAmountAi: { color: AI },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  addButton: { minHeight: 56, borderRadius: 999, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, alignSelf: 'stretch' },
  addButtonOff: { opacity: .45 },
  addText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15.5 },
  retake: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 18 },
  retakeText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 13 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: 20 },
});

