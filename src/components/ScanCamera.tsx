import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  cancelAnimation, Easing, FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { SmoothModal } from './SmoothModal';
import { SpringPressable } from './Motion';
import { ShelfArtwork } from './ShelfArtwork';
import { isLiquidBottle, LiquidBottle } from './LiquidBottle';
import { SelectTick } from './SelectTick';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { prepareScanPhoto, scanBarPhoto } from '../lib/barScan';
import { MY_BAR_ITEMS, setInMyBar, useMyBar } from '../lib/myBar';
import { wash } from '../lib/cocktails';
import { SHEET_EDGE, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

type Stage = 'camera' | 'reading' | 'found';
const CORNER = 34;
const STROKE = 4;

/**
 * Scan your bar with AI, all in one screen: a live camera framed by four corners, a shutter, and the gallery.
 * On capture the photo freezes inside the corners while a line of light sweeps it; what the AI found slides up
 * from the bottom as cards, ready to add to your bar in one tap.
 */
export function ScanCamera({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { bar } = useMyBar();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [stage, setStage] = useState<Stage>('camera');
  const [photo, setPhoto] = useState<string | null>(null);
  const [found, setFound] = useState<string[]>([]);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (visible) { setStage('camera'); setPhoto(null); setFound([]); setSkip(new Set()); setBusy(false); } }, [visible]);
  useEffect(() => { if (visible && permission && !permission.granted && permission.canAskAgain) void requestPermission(); }, [visible, permission, requestPermission]);

  // The frame the corners sit on: most of the width, a little taller than wide, centred above the shutter.
  const frameWidth = Math.min(width - 56, 420);
  const frameHeight = Math.min(frameWidth * 1.3, height - insets.top - insets.bottom - 260);
  const frameTop = insets.top + 76;

  // Corners: glide in on open, breathe while aiming, tighten on capture, pulse while reading.
  const spread = useSharedValue(reduced ? 0 : 1);
  const breathe = useSharedValue(0);
  const sweep = useSharedValue(0);
  const flash = useSharedValue(0);
  useEffect(() => {
    if (!visible) return;
    if (reduced) { spread.value = 0; return; }
    spread.value = 1;
    spread.value = withTiming(0, { duration: 620, easing: Easing.out(Easing.cubic) });
    breathe.value = withRepeat(withSequence(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.sin) })), -1);
    return () => { cancelAnimation(breathe); cancelAnimation(sweep); };
  }, [breathe, reduced, spread, sweep, visible]);
  useEffect(() => {
    if (stage !== 'reading' || reduced) { cancelAnimation(sweep); sweep.value = 0; return; }
    sweep.value = 0;
    sweep.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [reduced, stage, sweep]);

  const corner = (dx: number, dy: number) => useAnimatedStyle(() => {
    const push = spread.value * 26 + (stage === 'camera' ? breathe.value * 4 : -breathe.value * 3);
    return { opacity: 1 - spread.value * .9, transform: [{ translateX: dx * push }, { translateY: dy * push }] };
  });
  const topLeft = corner(-1, -1), topRight = corner(1, -1), bottomLeft = corner(-1, 1), bottomRight = corner(1, 1);
  const line = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.value * (frameHeight - 70) }] }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));

  const read = async (uri: string, w?: number, h?: number) => {
    setPhoto(uri); setStage('reading');
    try {
      const prepared = await prepareScanPhoto(uri, w, h);
      const result = await scanBarPhoto(null, prepared.base64);
      if (!alive.current) return;
      const keys = [...new Set(result.items.map((item) => item.key).filter((key) => MY_BAR_ITEMS.has(key)))];
      if (!keys.length) {
        Alert.alert('Nothing found', 'The AI couldn’t spot any bottles it knows. Try a closer, brighter photo.');
        setStage('camera'); setPhoto(null); return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setFound(keys); setStage('found');
    } catch (error) {
      if (!alive.current) return;
      setStage('camera'); setPhoto(null);
      Alert.alert('Couldn’t scan', error instanceof Error ? error.message : 'Please try again.');
    }
  };
  const shoot = async () => {
    if (!camera.current || busy) return;
    setBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (!reduced) flash.value = withSequence(withTiming(.85, { duration: 70 }), withTiming(0, { duration: 380, easing: Easing.out(Easing.quad) }));
    try {
      const shot = await camera.current.takePictureAsync({ quality: .85, exif: false, shutterSound: false });
      if (shot?.uri) void read(shot.uri, shot.width, shot.height);
    } catch {
      Alert.alert('Camera', 'The photo could not be taken. Try again.');
    } finally { if (alive.current) setBusy(false); }
  };
  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: .9 });
    const asset = result.canceled ? null : result.assets[0];
    if (asset) void read(asset.uri, asset.width, asset.height);
  };
  const chosen = found.filter((key) => !skip.has(key));
  const add = () => {
    if (!chosen.length) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setInMyBar(chosen, true);
    onClose();
  };
  const granted = permission?.granted === true;
  const tile = (width - SHEET_EDGE * 2 - 40 - 20) / 3;

  return <SmoothModal visible={visible} motion="screen" onRequestClose={stage === 'reading' ? () => undefined : onClose}>
    <View style={s.screen}>
      <StatusBar style="light" />
      {stage === 'camera' && granted ? <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" /> : null}
      {photo && stage !== 'camera' ? <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.dim, stage === 'camera' && s.dimLight]} />

      {/* The frame: four corners, and the line of light while reading. */}
      <View pointerEvents="none" style={[s.frame, { top: frameTop, width: frameWidth, height: frameHeight, left: (width - frameWidth) / 2 }]}>
        {stage === 'reading' && !reduced ? <Reanimated.View style={[s.sweep, line]}>
          <LinearGradient colors={['#FFFFFF00', '#FFFFFF40', '#FFFFFF00']} style={StyleSheet.absoluteFill} />
          <View style={s.sweepLine} />
        </Reanimated.View> : null}
        <Reanimated.View style={[s.corner, s.topLeft, topLeft]} />
        <Reanimated.View style={[s.corner, s.topRight, topRight]} />
        <Reanimated.View style={[s.corner, s.bottomLeft, bottomLeft]} />
        <Reanimated.View style={[s.corner, s.bottomRight, bottomRight]} />
      </View>

      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" disabled={stage === 'reading'} hitSlop={10} onPress={onClose} style={s.round}>
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </Pressable>
        <Text style={s.title}>{stage === 'reading' ? 'Reading your bottles' : 'Scan your bar'}</Text>
        <View style={s.round} />
      </View>

      {stage === 'camera' ? <View style={[s.controls, { paddingBottom: insets.bottom + 26 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose a photo" hitSlop={8} onPress={() => void pick()} style={s.side}>
          <Ionicons name="images-outline" size={22} color="#FFFFFF" />
        </Pressable>
        {granted ? <Pressable accessibilityRole="button" accessibilityLabel="Take photo" disabled={busy} onPress={() => void shoot()} style={({ pressed }) => [s.shutter, pressed && s.shutterPressed]}>
          <View style={s.shutterCore} />
        </Pressable> : <SpringPressable accessibilityRole="button" onPress={() => permission?.canAskAgain === false ? void Linking.openSettings() : void requestPermission()} style={s.allow}>
          <Text style={s.allowText}>{permission?.canAskAgain === false ? 'Open Settings' : 'Allow camera'}</Text>
        </SpringPressable>}
        <View style={s.side} />
      </View> : null}

      {stage === 'reading' ? <View style={[s.readingDot, { top: frameTop + frameHeight + 22 }]}><ActivityIndicator color="#FFFFFF" /></View> : null}
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.flash, flashStyle]} />

      {stage === 'found' ? <Reanimated.View entering={reduced ? FadeIn.duration(160) : SlideInDown.duration(420).easing(Easing.out(Easing.cubic))} exiting={FadeOut.duration(140)}
        style={[s.panel, { bottom: sheetGap(insets.bottom) }]}>
        <View style={s.panelHead}>
          <Text style={s.panelTitle}>Found {found.length} {found.length === 1 ? 'thing' : 'things'}</Text>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => { setStage('camera'); setPhoto(null); setFound([]); setSkip(new Set()); }}>
            <Text style={s.retake}>Retake</Text>
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: tile * 2.75 }} contentContainerStyle={s.grid} showsVerticalScrollIndicator={false}>
          {found.map((key) => {
            const item = MY_BAR_ITEMS.get(key)!;
            const on = !skip.has(key);
            return <SpringPressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={item.name} scaleTo={.95}
              onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setSkip((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; }); }}
              containerStyle={{ width: tile }} style={[s.card, { minHeight: tile * 1.26 }, on ? { backgroundColor: wash(item.tint, .3) } : s.cardOff]}>
              <View style={[s.art, { minHeight: tile * (isLiquidBottle(key) ? .76 : .7) }, !on && s.artOff]}>
                {isLiquidBottle(key) ? <LiquidBottle itemKey={key} tint={item.tint} height={tile * .76} full={on || bar.has(key)} /> : <ShelfArtwork itemKey={key} tint={item.tint} height={tile * .7} />}
              </View>
              <Text style={[s.name, !on && s.nameOff]}>{item.name}</Text>
              <SelectTick on={on} />
            </SpringPressable>;
          })}
        </ScrollView>
        <SpringPressable accessibilityRole="button" disabled={!chosen.length} onPress={add} style={[s.add, !chosen.length && { opacity: .4 }]}>
          <Text style={s.addText}>Add {chosen.length} to my bar</Text>
        </SpringPressable>
      </Reanimated.View> : null}
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B0B0A' },
  dim: { backgroundColor: '#0B0B0A73' },
  dimLight: { backgroundColor: '#0B0B0A26' },
  frame: { position: 'absolute' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#FFFFFF' },
  topLeft: { top: 0, left: 0, borderTopWidth: STROKE, borderLeftWidth: STROKE, borderTopLeftRadius: 22 },
  topRight: { top: 0, right: 0, borderTopWidth: STROKE, borderRightWidth: STROKE, borderTopRightRadius: 22 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: STROKE, borderLeftWidth: STROKE, borderBottomLeftRadius: 22 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: STROKE, borderRightWidth: STROKE, borderBottomRightRadius: 22 },
  sweep: { position: 'absolute', left: 10, right: 10, top: 0, height: 70, justifyContent: 'center' },
  sweepLine: { height: 2, borderRadius: 1, backgroundColor: '#FFFFFFE6' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF1F' },
  title: { flex: 1, marginHorizontal: 8, color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15, textAlign: 'center' },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 40 },
  side: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF1F' },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  shutterPressed: { transform: [{ scale: .94 }] },
  shutterCore: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFFFFF' },
  allow: { minHeight: 52, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  allowText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15 },
  readingDot: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  flash: { backgroundColor: '#FFFFFF' },
  panel: { position: 'absolute', left: SHEET_EDGE, right: SHEET_EDGE, paddingTop: 22, paddingHorizontal: 20, paddingBottom: 20, borderRadius: 34, backgroundColor: colors.canvas },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 16 },
  panelTitle: { flexShrink: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -.6 },
  retake: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexGrow: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'flex-end', paddingTop: 6, paddingBottom: 12, paddingHorizontal: 6, overflow: 'hidden' },
  cardOff: { backgroundColor: colors.surface },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  artOff: { opacity: .38 },
  name: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5, letterSpacing: -.1, textAlign: 'center' },
  nameOff: { color: colors.muted },
  add: { marginTop: 18, minHeight: 56, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  addText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 16, textAlign: 'center' },
});
