import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, NativeModules, Platform, Pressable, ScrollView, StyleSheet, Text, TurboModuleRegistry, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { SpringPressable } from './Motion';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

type RNShareModule = typeof import('react-native-share').default;
type Target = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** A flat colour, or a gradient for brands that use one. */
  fill: string | readonly [string, string, ...string[]];
  tint: string;
  social?: 'whatsapp' | 'instagram' | 'snapchat' | 'messenger';
  androidPackage?: string;
};

const APPS: Target[] = [
  { key: 'whatsapp', label: 'WhatsApp', icon: 'logo-whatsapp', fill: '#25D366', tint: '#FFFFFF', social: 'whatsapp', androidPackage: 'com.whatsapp' },
  { key: 'instagram', label: 'Instagram', icon: 'logo-instagram', fill: ['#FEDA75', '#FA7E1E', '#D62976', '#962FBF', '#4F5BD5'], tint: '#FFFFFF', social: 'instagram', androidPackage: 'com.instagram.android' },
  { key: 'snapchat', label: 'Snapchat', icon: 'logo-snapchat', fill: '#FFFC00', tint: '#111111', social: 'snapchat', androidPackage: 'com.snapchat.android' },
  { key: 'messenger', label: 'Messenger', icon: 'chatbubble-ellipses', fill: ['#00C6FF', '#0068FF', '#A033FF'], tint: '#FFFFFF', social: 'messenger', androidPackage: 'com.facebook.orca' },
];

/**
 * react-native-share is a native module: present in real builds, absent in Expo Go. It is loaded on first
 * use so a missing module never crashes the screen; without it, app targets open the system share sheet.
 */
let shareModule: RNShareModule | null | undefined;
function nativeShare(): RNShareModule | null {
  if (shareModule !== undefined) return shareModule;
  // Ask first, without loading the package: requiring it in a binary that lacks RNShare (Expo Go) makes
  // React Native report "not found in the native binary", even when the require is caught.
  let present = false;
  try { present = Boolean(TurboModuleRegistry.get('RNShare') ?? NativeModules.RNShare); } catch { present = false; }
  if (!present) { shareModule = null; return null; }
  try { shareModule = (require('react-native-share') as { default: RNShareModule }).default; } catch { shareModule = null; }
  return shareModule;
}

/**
 * A Spotify-style share sheet for an image: a preview of exactly what will be sent, then one row of
 * destinations (save to photos, the apps people actually use, and More for everything else).
 */
export function ShareImageSheet({ visible, onClose, title, capture, aspectRatio, dialogTitle }: {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Renders the image to a local PNG file and returns its uri. Called each time the sheet opens. */
  capture: () => Promise<string>;
  /** width / height of the image, for the preview frame. */
  aspectRatio: number;
  dialogTitle?: string;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [targets, setTargets] = useState<Target[]>(APPS);
  const captureRef = useRef(capture);
  captureRef.current = capture;

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setUri(null); setFailed(false); setSaved(false);
    // Lets the sheet start rising before the capture work runs.
    const timer = setTimeout(() => {
      captureRef.current().then((next) => { if (alive) setUri(next); }).catch(() => { if (alive) setFailed(true); });
    }, 120);
    // Only offer apps that are installed (needs the native module; Expo Go shows them all).
    const share = Platform.OS === 'android' ? nativeShare() : null;
    if (share) {
      void Promise.all(APPS.map(async (app) => {
        try { return (await share.isPackageInstalled(app.androidPackage!)).isInstalled ? app : null; } catch { return app; }
      })).then((found) => { if (alive) setTargets(found.filter((app): app is Target => app !== null)); });
    }
    return () => { alive = false; clearTimeout(timer); };
  }, [visible]);

  const systemShare = async (file: string) => {
    if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'Save the image to your photos instead.'); return; }
    await Sharing.shareAsync(file, { dialogTitle: dialogTitle ?? title, mimeType: 'image/png', UTI: 'public.png' });
  };

  const run = async (key: string, action: (file: string) => Promise<void>) => {
    if (!uri || busy) return;
    setBusy(key);
    try { await action(uri); }
    finally { setBusy(null); }
  };

  const save = () => run('save', async (file) => {
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) { Alert.alert('Photo access needed', 'Allow drink2 to save images to your photos.'); return; }
      }
      await MediaLibrary.saveToLibraryAsync(file);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSaved(true);
    } catch { Alert.alert('Could not save', 'Try again in a moment.'); }
  });

  const sendTo = (target: Target) => run(target.key, async (file) => {
    const share = nativeShare();
    try {
      if (share && target.social) {
        await share.shareSingle({ social: target.social as never, url: file, type: 'image/png', filename: 'drink2.png' });
      } else await systemShare(file);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/cancel|dismiss/i.test(message)) return;
      // Not installed, or the app refused the file: hand over to the system sheet instead of failing.
      try { await systemShare(file); } catch { Alert.alert('Could not share', 'Try again in a moment.'); }
    }
  });

  const more = () => run('more', async (file) => {
    try { await systemShare(file); } catch { Alert.alert('Could not share', 'Try again in a moment.'); }
  });

  const previewWidth = Math.min(width * .62, (height * .42) * aspectRatio, 300);

  return <SmoothModal visible={visible} onRequestClose={onClose} transparent motion="sheet">
    <View style={s.scrim}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={[s.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <Text accessibilityRole="header" style={s.title}>{title}</Text>

        <View style={[s.preview, { width: previewWidth, height: previewWidth / aspectRatio }]}>
          {uri ? <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}>
            <Image accessibilityLabel="Preview of the image you will share" source={{ uri }} style={s.previewImage} resizeMode="cover" />
          </Animated.View>
            : failed ? <Text style={s.previewText}>Could not prepare the image.</Text>
              : <ActivityIndicator color={colors.muted} />}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.targets}>
          <TargetButton index={0} label={saved ? 'Saved' : 'Save'} busy={busy === 'save'} disabled={!uri} onPress={() => void save()}>
            <View style={[s.circle, s.plain]}><Ionicons name={saved ? 'checkmark' : 'arrow-down'} size={24} color={colors.ink} /></View>
          </TargetButton>
          {targets.map((target, index) => <TargetButton key={target.key} index={index + 1} label={target.label} busy={busy === target.key} disabled={!uri} onPress={() => void sendTo(target)}>
            {typeof target.fill === 'string'
              ? <View style={[s.circle, { backgroundColor: target.fill }]}><Ionicons name={target.icon} size={26} color={target.tint} /></View>
              : <LinearGradient colors={target.fill} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={s.circle}><Ionicons name={target.icon} size={26} color={target.tint} /></LinearGradient>}
          </TargetButton>)}
          <TargetButton index={targets.length + 1} label="More" busy={busy === 'more'} disabled={!uri} onPress={() => void more()}>
            <View style={[s.circle, s.plain]}><Ionicons name="ellipsis-horizontal" size={24} color={colors.ink} /></View>
          </TargetButton>
        </ScrollView>
      </View>
    </View>
  </SmoothModal>;
}

function TargetButton({ index, label, busy, disabled, onPress, children }: { index: number; label: string; busy: boolean; disabled: boolean; onPress: () => void; children: React.ReactNode }) {
  return <Animated.View entering={FadeInDown.delay(120 + index * 40).duration(320)}>
    <SpringPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} scaleTo={.92} style={[s.target, disabled && { opacity: .45 }]}>
      <View>
        {children}
        {busy ? <View style={s.busy}><ActivityIndicator color="#FFFFFF" size="small" /></View> : null}
      </View>
      <Text numberOfLines={1} style={s.targetLabel}>{label}</Text>
    </SpringPressable>
  </Animated.View>;
}

const s = StyleSheet.create({
  scrim: { ...FLOATING_HOST, backgroundColor: colors.scrim },
  sheet: { ...FLOATING_SHEET, backgroundColor: colors.canvas, paddingTop: 10, paddingBottom: 8, overflow: 'hidden' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: 12 },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3, textAlign: 'center' },
  preview: { alignSelf: 'center', marginTop: 18, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: '#11110F', shadowOpacity: .12, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  previewImage: { width: '100%', height: '100%' },
  previewText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5 },
  targets: { gap: 6, paddingHorizontal: 18, paddingTop: 26, paddingBottom: 14 },
  target: { width: 72, alignItems: 'center', gap: 8 },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  plain: { backgroundColor: colors.surface },
  busy: { ...StyleSheet.absoluteFill, borderRadius: 28, backgroundColor: '#11110F80', alignItems: 'center', justifyContent: 'center' },
  targetLabel: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11.5 },
});
