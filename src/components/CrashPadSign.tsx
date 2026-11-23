import { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { GreatVibes_400Regular, useFonts } from '@expo-google-fonts/great-vibes';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { ActivityIndicator, PixelRatio, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BRAND_GLASS } from './BootScreen';
import { LiquidSwitch } from './CoffeeMenu';
import { Entrance, IconButton, SpringPressable, WiggleIcon } from './Motion';
import { SmoothModal as Modal } from './SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { colors, fonts } from '../theme';

// Portrait A4 (1 : 1.4142). The art is authored at DESIGN_WIDTH and every measurement scales off it, so the
// preview, the saved image and the printed page are the same drawing (printing prints the captured image).
const RATIO = 1.4142;
const DESIGN_WIDTH = 620;
const EXPORT_WIDTH = 2480;
const EXPORT_HEIGHT = Math.round(EXPORT_WIDTH * RATIO);
const INK = '#2B2A2F';
const LAVENDER = '#ABA5B6';
const QR_BADGE = '#3550A6';
const SCRIPT = 'GreatVibes_400Regular';

// expo-print ships in Expo Go, but stay graceful on any host without the native module.
let Print: typeof import('expo-print') | null = null;
try { Print = require('expo-print') as typeof import('expo-print'); } catch { Print = null; }

export type SignContact = { name: string; phone: string };
type Props = {
  visible: boolean; onClose: () => void; title: string; hostName?: string; code: string; url: string | null; wifiName: string | null;
  /** Host first, then the emergency contact; rows without a number are left off. */
  contacts?: SignContact[];
  address?: string | null;
};

const firstName = (name?: string | null) => name?.trim().split(/\s+/)[0] ?? '';
/** The host's name for the line under "Be our Guest!", or the Stayover's title when only the generic fallback is known. */
const signNames = (hostName: string | undefined, title: string) => { const clean = hostName?.trim(); return clean && !/^your host$/i.test(clean) ? clean : title; };

export function CrashPadSign({ visible, onClose, title, hostName, code, url, wifiName, contacts = [], address = null }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const [fontsLoaded] = useFonts({ GreatVibes_400Regular });
  const captureView = useRef<ViewInstance>(null);
  const [showWifi, setShowWifi] = useState(true);
  const [showContacts, setShowContacts] = useState(true);
  const [busy, setBusy] = useState<'print' | 'share' | 'save' | null>(null);
  const [saved, setSaved] = useState(false);
  // "Saved" describes this sign as shown now: reopening it or changing what it shows makes a new image.
  useEffect(() => { if (visible) setSaved(false); }, [visible]);
  const previewWidth = Math.min(screenWidth - 56, 340);
  // Drawn off-screen at the export's native pixel size, so the image is sharp rather than upscaled.
  const captureWidth = Math.round(EXPORT_WIDTH / PixelRatio.get());
  const usable = contacts.filter((contact) => contact.name.trim() && contact.phone.trim());
  const hasDetails = usable.length > 0 || Boolean(address?.trim());
  const art = { url: url ?? '', names: signNames(hostName, title), wifiName: showWifi ? wifiName : null, contacts: showContacts ? usable : [], address: showContacts ? address : null };
  const ready = Boolean(url) && fontsLoaded;

  const capture = (result: 'tmpfile' | 'base64', format: 'png' | 'jpg' = 'png') => captureRef(captureView, { format, quality: format === 'jpg' ? .95 : 1, result, width: EXPORT_WIDTH, height: EXPORT_HEIGHT });

  const print = async () => {
    if (!ready || busy) return;
    if (!Print) { Alert.alert('Printing isn’t available here', 'Share the sign or save it to Photos, then print it from there.'); return; }
    setBusy('print');
    try {
      // Print the very image the preview shows, full bleed on one A4 page.
      const image = await capture('base64', 'jpg');
      await Print.printAsync({ html: `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:210mm;height:297mm;object-fit:contain}</style></head><body><img src="data:image/jpeg;base64,${image}"/></body></html>` });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel/i.test(message)) Alert.alert('Couldn’t open printing', 'Share the sign or save it to Photos and print it from there.');
    } finally { setBusy(null); }
  };

  const share = async () => {
    if (!ready || busy) return;
    setBusy('share');
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'Save the sign to Photos instead.'); return; }
      await Sharing.shareAsync(await capture('tmpfile'), { dialogTitle: `Share the ${title} sign`, mimeType: 'image/png', UTI: 'public.png' });
    } catch { Alert.alert('Couldn’t share the sign', 'Try again in a moment.'); }
    finally { setBusy(null); }
  };

  const save = async () => {
    if (!ready || busy) return;
    setBusy('save');
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) { Alert.alert('Save access needed', 'Allow drink2 to add the sign to your photo library.'); return; }
      }
      await MediaLibrary.saveToLibraryAsync(await capture('tmpfile'));
      setSaved(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch { Alert.alert('Couldn’t save the sign', 'Try again in a moment.'); }
    finally { setBusy(null); }
  };

  const toggle = (set: (value: boolean) => void) => (value: boolean) => { void Haptics.selectionAsync().catch(() => undefined); set(value); setSaved(false); };

  return <Modal motion="screen" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={22} style={styles.headerButton} />
        <Text style={styles.wordmark}>PRINTABLE SIGN</Text>
        <View style={styles.headerButton} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Entrance delay={30}>
          <Text style={styles.title}>Pop it by the door.</Text>
          <Text style={styles.body}>Guests scan to join your Stayover and see the Wi-Fi and house details.</Text>
        </Entrance>
        <Entrance delay={90} distance={18}>
          <View style={styles.paper}>
            {ready ? <SignArt {...art} width={previewWidth} /> : <View style={[styles.placeholder, { width: previewWidth, height: previewWidth * RATIO }]}><ActivityIndicator color={colors.ink} /></View>}
          </View>
        </Entrance>
        {wifiName || hasDetails ? <Entrance delay={150} distance={12}><View style={[styles.toggle, { width: previewWidth }]}>
          {wifiName ? <LiquidSwitch description="The password stays in the app." icon="wifi-outline" label="Show Wi-Fi name" onChange={toggle(setShowWifi)} value={showWifi} /> : null}
          {hasDetails ? <LiquidSwitch description="Phone numbers and the address." icon="call-outline" label="Show contact details" onChange={toggle(setShowContacts)} value={showContacts} /> : null}
        </View></Entrance> : null}
      </ScrollView>
      <View style={styles.footer}>
        <SpringPressable disabled={!ready || Boolean(busy)} onPress={() => void print()} style={[styles.print, (!ready || busy) && styles.off]}>
          <Text style={styles.printText}>{busy === 'print' ? 'Opening printer' : 'Print sign'}</Text>
          {busy === 'print' ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="print-outline" size={19} />}
        </SpringPressable>
        <View style={styles.row}>
          <SpringPressable containerStyle={{ flex: 1 }} disabled={!ready || Boolean(busy)} onPress={() => void share()} style={[styles.secondary, (!ready || busy) && styles.off]}>
            {busy === 'share' ? <ActivityIndicator color={colors.ink} /> : <Ionicons color={colors.ink} name="share-outline" size={17} />}
            <Text style={styles.secondaryText}>Share</Text>
          </SpringPressable>
          <SpringPressable containerStyle={{ flex: 1 }} disabled={!ready || Boolean(busy)} onPress={() => void save()} style={[styles.secondary, (!ready || busy) && styles.off]}>
            {busy === 'save' ? <ActivityIndicator color={colors.ink} /> : <Ionicons color={colors.ink} name={saved ? 'checkmark' : 'download-outline'} size={17} />}
            <Text style={styles.secondaryText}>{saved ? 'Saved' : 'Save image'}</Text>
          </SpringPressable>
        </View>
      </View>
      {/* collapsable={false} keeps Android from folding the off-screen capture view away. */}
      {ready ? <View collapsable={false} pointerEvents="none" ref={captureView} style={styles.offscreen}>
        <SignArt {...art} width={captureWidth} />
      </View> : null}
    </SafeAreaView>
  </Modal>;
}

/**
 * The sign: a tall script "Welcome" running up the left side in soft lavender; on the right "Be our Guest!", the
 * host's name, phone and address rows, the Wi-Fi network name, a dotted QR card and "please scan above".
 */
export function SignArt({ url, width, names, wifiName, contacts, address }: { url: string; width: number; names: string; wifiName: string | null; contacts: SignContact[]; address: string | null }) {
  const u = width / DESIGN_WIDTH;
  const t = (size: number) => size * u;
  const height = Math.round(width * RATIO);
  // "Welcome" is set horizontally in a box, then turned to read bottom-to-top; RN rotates about the box's centre.
  // Generous box: Android clips text to its own bounds, and the script's swashes reach well past each letter.
  const run = { width: t(640), height: t(260) };
  const centre = { x: t(140), y: t(470) };
  const text = { color: INK, fontFamily: fonts.regular, fontSize: t(16.5), lineHeight: t(23) };
  const lines = address?.split(/\s*,\s*|\n+/).map((line) => line.trim()).filter(Boolean) ?? [];
  const addressText = lines.length > 1 ? `${lines.slice(0, -1).join(', ')},\n${lines[lines.length - 1]}` : lines[0] ?? '';
  return <View style={{ width, height, backgroundColor: '#FFFFFF', overflow: 'hidden' }}>
    <View style={{ position: 'absolute', left: centre.x - run.width / 2, top: centre.y - run.height / 2, width: run.width, height: run.height, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-90deg' }] }}>
      {/* Android's TextView clips its drawing to the area inside its padding, so the swashes get room from a fixed
          width much wider than the word (centred), never from padding. No numberOfLines/auto-shrink either. */}
      <Text allowFontScaling={false} style={{ width: run.width, color: LAVENDER, fontFamily: SCRIPT, fontSize: t(150), lineHeight: run.height, textAlign: 'center', includeFontPadding: false }}>Welcome</Text>
    </View>
    <View style={{ position: 'absolute', left: t(228), width: t(372), top: t(112) }}>
      <Text allowFontScaling={false} style={{ width: t(420), marginHorizontal: t(-24), color: INK, fontFamily: SCRIPT, fontSize: t(52), lineHeight: t(86), textAlign: 'center', includeFontPadding: false }}>Be our Guest!</Text>
      <Text allowFontScaling={false} numberOfLines={1} style={{ ...text, fontSize: t(16), textAlign: 'center', marginTop: t(-10) }}>{names}</Text>
      {contacts.length || addressText ? <View style={{ marginTop: t(40), gap: t(18), paddingLeft: t(8) }}>
        {contacts.map((contact) => <View key={`${contact.name}:${contact.phone}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t(14) }}>
          <View style={{ width: t(26), height: t(26), borderRadius: t(13), borderWidth: t(1.2), borderColor: INK, alignItems: 'center', justifyContent: 'center' }}><Ionicons color={INK} name="call-outline" size={t(14)} /></View>
          <Text allowFontScaling={false} numberOfLines={2} style={[text, { flex: 1 }]}>{`${firstName(contact.name)}: ${contact.phone.trim()}`}</Text>
        </View>)}
        {addressText ? <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t(14) }}>
          <View style={{ width: t(26), alignItems: 'center', marginTop: t(-2) }}><Ionicons color={INK} name="home-outline" size={t(23)} /></View>
          <Text allowFontScaling={false} numberOfLines={3} style={[text, { flex: 1 }]}>{addressText}</Text>
        </View> : null}
      </View> : null}
      {wifiName ? <Text allowFontScaling={false} numberOfLines={1} style={{ ...text, textAlign: 'center', marginTop: t(34) }}>{wifiName}</Text> : null}
      <View style={{ alignSelf: 'center', marginTop: t(wifiName ? 12 : 34), padding: t(14), borderRadius: t(20), backgroundColor: '#F3F3F5' }}>
        <DotQr size={t(300)} value={url} />
      </View>
      <Text allowFontScaling={false} style={{ ...text, fontSize: t(14), lineHeight: t(18), textAlign: 'center', marginTop: t(16) }}>{wifiName ? 'Wi-Fi & house details:' : 'Your stay details:'}{'\n'}please scan above</Text>
    </View>
  </View>;
}

type QrLib = { create: (value: string, options: { errorCorrectionLevel: string }) => { modules: { size: number; data: ArrayLike<number> } } };

/**
 * A dotted QR: round modules, ring-and-dot finder eyes, and a blue badge with the drink2 glass in the middle
 * (error correction H, so the badge costs nothing to scanning).
 */
function DotQr({ value, size }: { value: string; size: number }) {
  const shape = useMemo(() => {
    const qr = (require('qrcode') as QrLib).create(value, { errorCorrectionLevel: 'H' });
    const n = qr.modules.size;
    const badge = Math.max(5, Math.round(n * .26)) | 1; // odd, so it centres on a module
    const lo = (n - badge) / 2;
    const inEye = (x: number, y: number) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
    const inBadge = (x: number, y: number) => x >= lo - .5 && x < lo + badge + .5 && y >= lo - .5 && y < lo + badge + .5;
    let dots = '';
    const r = .42;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (!qr.modules.data[y * n + x] || inEye(x, y) || inBadge(x, y)) continue;
      const cx = x + .5; const cy = y + .5;
      dots += `M${(cx - r).toFixed(2)} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    return { n, dots, badge };
  }, [value]);
  const { n, dots, badge } = shape;
  const eyes = [[0, 0], [n - 7, 0], [0, n - 7]];
  const glassHeight = badge * .52;
  const glassScale = glassHeight / BRAND_GLASS.height;
  return <Svg height={size} viewBox={`0 0 ${n} ${n}`} width={size}>
    <Path d={dots} fill="#111114" />
    {eyes.map(([x, y]) => <G key={`${x}:${y}`}>
      <Circle cx={x + 3.5} cy={y + 3.5} fill="none" r={3} stroke="#111114" strokeWidth={1} />
      <Circle cx={x + 3.5} cy={y + 3.5} fill="#111114" r={1.5} />
    </G>)}
    <Circle cx={n / 2} cy={n / 2} fill={QR_BADGE} r={badge / 2} />
    {/* Centred on the glass's stem (x ~696 of 1640), not its box: the garnish hangs off to the right. */}
    <Path d={BRAND_GLASS.path} fill="#FFFFFF" transform={`translate(${n / 2 - 696 * glassScale} ${n / 2 - glassHeight / 2}) scale(${glassScale})`} />
  </Svg>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 58, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.8 },
  content: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 22, alignItems: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 40, letterSpacing: -1.3, textAlign: 'center' },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', maxWidth: 300, marginTop: 8, marginBottom: 22, alignSelf: 'center' },
  paper: { backgroundColor: colors.canvas, shadowColor: colors.ink, shadowOpacity: .16, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  toggle: { borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 4, marginTop: 22 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 12, gap: 8 },
  print: { minHeight: 58, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  printText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  row: { flexDirection: 'row', gap: 8 },
  secondary: { minHeight: 50, borderRadius: 17, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondaryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  off: { opacity: .45 },
  offscreen: { position: 'absolute', left: -30000, top: 0 },
});
