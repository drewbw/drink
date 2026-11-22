import { useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { ActivityIndicator, PixelRatio, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiquidSwitch } from './CoffeeMenu';
import { Entrance, IconButton, SpringPressable, WiggleIcon } from './Motion';
import { SmoothModal as Modal } from './SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { colors, fonts } from '../theme';

// Portrait A4 (1 : 1.4142); letter prints the same drawing with a touch more margin. The art is
// authored at DESIGN_WIDTH and every measurement scales off it, so the preview and export match.
const RATIO = 1.4142;
const DESIGN_WIDTH = 620;
const EXPORT_WIDTH = 2480;
const EXPORT_HEIGHT = Math.round(EXPORT_WIDTH * RATIO);
const INK = '#11110F';
const MUTED = '#6F706B';

// expo-print ships in Expo Go, but stay graceful on any host without the native module.
let Print: typeof import('expo-print') | null = null;
try { Print = require('expo-print') as typeof import('expo-print'); } catch { Print = null; }

type Props = { visible: boolean; onClose: () => void; title: string; hostName?: string; code: string; url: string | null; wifiName: string | null };

export function CrashPadSign({ visible, onClose, title, code, url, wifiName }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const captureView = useRef<ViewInstance>(null);
  const [showWifi, setShowWifi] = useState(false);
  const [busy, setBusy] = useState<'print' | 'share' | 'save' | null>(null);
  const [saved, setSaved] = useState(false);
  const previewWidth = Math.min(screenWidth - 56, 340);
  // Drawn off-screen at the export's native pixel size, so the PNG is sharp rather than upscaled.
  const captureWidth = Math.round(EXPORT_WIDTH / PixelRatio.get());
  const wifi = showWifi ? wifiName : null;
  const ready = Boolean(url);

  const capture = () => captureRef(captureView, { format: 'png', quality: 1, result: 'tmpfile', width: EXPORT_WIDTH, height: EXPORT_HEIGHT });

  const print = async () => {
    if (!url || busy) return;
    if (!Print) { Alert.alert('Printing isn’t available here', 'Share the sign or save it to Photos, then print it from there.'); return; }
    setBusy('print');
    try {
      await Print.printAsync({ html: signHtml({ title, code, url, wifiName: wifi }) });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel/i.test(message)) Alert.alert('Couldn’t open printing', 'Share the sign or save it to Photos and print it from there.');
    } finally { setBusy(null); }
  };

  const share = async () => {
    if (!url || busy) return;
    setBusy('share');
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'Save the sign to Photos instead.'); return; }
      await Sharing.shareAsync(await capture(), { dialogTitle: `Share the ${title} sign`, mimeType: 'image/png', UTI: 'public.png' });
    } catch { Alert.alert('Couldn’t share the sign', 'Try again in a moment.'); }
    finally { setBusy(null); }
  };

  const save = async () => {
    if (!url || busy) return;
    setBusy('save');
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) { Alert.alert('Save access needed', 'Allow drink2 to add the sign to your photo library.'); return; }
      }
      await MediaLibrary.saveToLibraryAsync(await capture());
      setSaved(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch { Alert.alert('Couldn’t save the sign', 'Try again in a moment.'); }
    finally { setBusy(null); }
  };

  return <Modal motion="screen" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={22} style={styles.headerButton} />
        <Text style={styles.wordmark}>PRINTABLE SIGN</Text>
        <View style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Entrance delay={30}>
          <Text style={styles.title}>Pop it by the door.</Text>
          <Text style={styles.body}>Guests scan to join. Prints crisp in black and white.</Text>
        </Entrance>
        <Entrance delay={90} distance={18}>
          <View style={styles.paper}>
            {url ? <SignArt code={code} title={title} url={url} width={previewWidth} wifiName={wifi} /> : <View style={[styles.placeholder, { width: previewWidth, height: previewWidth * RATIO }]}><ActivityIndicator color={colors.ink} /></View>}
          </View>
        </Entrance>
        {wifiName ? <Entrance delay={150} distance={12}><View style={[styles.toggle, { width: previewWidth }]}>
          <LiquidSwitch description="The password stays in the app." icon="wifi-outline" label="Show Wi-Fi name" onChange={(value) => { void Haptics.selectionAsync().catch(() => undefined); setShowWifi(value); }} value={showWifi} />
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
      {url ? <View collapsable={false} pointerEvents="none" ref={captureView} style={styles.offscreen}>
        <SignArt code={code} title={title} url={url} width={captureWidth} wifiName={wifi} />
      </View> : null}
    </SafeAreaView>
  </Modal>;
}

/**
 * The sign itself, deliberately bare: a small wordmark, the Stayover's name, a big QR, one line and
 * the join code. Square corners, opaque white, black ink only.
 */
export function SignArt({ code, title, url, width, wifiName }: { code: string; title: string; url: string; width: number; wifiName: string | null }) {
  const u = width / DESIGN_WIDTH;
  const t = (size: number) => size * u;
  return <View style={{ width, height: Math.round(width * RATIO), backgroundColor: '#FFFFFF', paddingHorizontal: t(64), paddingTop: t(56), paddingBottom: t(60), alignItems: 'center' }}>
    <Text allowFontScaling={false} style={{ color: INK, fontFamily: fonts.extraBold, fontSize: t(17), letterSpacing: t(-0.8) }}>drink2</Text>
    <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
      <Text adjustsFontSizeToFit allowFontScaling={false} minimumFontScale={.6} numberOfLines={2} style={{ color: INK, fontFamily: fonts.regular, fontSize: t(40), lineHeight: t(48), letterSpacing: t(-1.6), textAlign: 'center' }}>{title}</Text>
      <View style={{ marginTop: t(44) }}>
        <QRCode backgroundColor="#FFFFFF" color="#000000" ecl="M" quietZone={0} size={t(320)} value={url} />
      </View>
      <Text allowFontScaling={false} style={{ color: INK, fontFamily: fonts.medium, fontSize: t(17), marginTop: t(36) }}>Scan to join</Text>
    </View>
    <Text adjustsFontSizeToFit allowFontScaling={false} numberOfLines={1} style={{ color: INK, fontFamily: fonts.semibold, fontSize: t(20), letterSpacing: t(6) }}>{code}</Text>
    {wifiName ? <Text allowFontScaling={false} numberOfLines={1} style={{ color: MUTED, fontFamily: fonts.regular, fontSize: t(11), marginTop: t(10) }}>Wi-Fi  {wifiName}</Text> : null}
  </View>;
}

// ---- Print (HTML). The QR is drawn as an inline SVG so it stays razor sharp on paper. -------------

type QrLib = { create: (value: string, options: { errorCorrectionLevel: string }) => { modules: { size: number; data: ArrayLike<number> } } };

function qrSvg(value: string, quiet = 2) {
  const qr = (require('qrcode') as QrLib).create(value, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  let path = '';
  for (let y = 0; y < size; y++) {
    let run = 0;
    for (let x = 0; x <= size; x++) {
      const dark = x < size && Boolean(qr.modules.data[y * size + x]);
      if (dark) run++;
      if ((!dark || x === size) && run) { path += `M${x - run + quiet} ${y + quiet}h${run}v1h-${run}z`; run = 0; }
    }
  }
  const box = size + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges"><rect width="${box}" height="${box}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

// One "vh" here is 1% of a 270mm page: a box that fits both A4 (210x297) and Letter (216x279).
// Physical units, because print WebViews disagree about what the viewport is.
// Only the <style> block is converted, never the guest-facing text or the QR path.
const toPage = (html: string) => {
  const [head, rest] = html.split('</style>');
  return `${head.replace(/(-?\d*\.?\d+)vh/g, (_, value: string) => `${(Number(value) * 2.7).toFixed(2)}mm`)}</style>${rest}`;
};

export function signHtml({ title, code, url, wifiName }: { title: string; code: string; url: string; wifiName: string | null }) {
  return toPage(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;800&display=swap" rel="stylesheet">
<style>
@page { margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; }
body { font-family: Manrope, -apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif; color: ${INK}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 200mm; height: 270mm; margin: 0 auto; padding: 8vh 20mm 8vh; display: flex; flex-direction: column; align-items: center; overflow: hidden; page-break-inside: avoid; }
.brand { font-weight: 800; font-size: 2.4vh; letter-spacing: -0.1vh; }
.stage { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 0; width: 100%; }
h1 { font-weight: 400; font-size: 5.4vh; line-height: 1.2; letter-spacing: -0.22vh; text-align: center; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.qr { margin-top: 6vh; }
.qr svg { display: block; width: 42vh; height: 42vh; }
.long .qr svg { width: 38vh; height: 38vh; }
.scan { font-weight: 500; font-size: 2.3vh; margin-top: 4.6vh; }
.code { font-weight: 600; font-size: 2.8vh; letter-spacing: 0.8vh; padding-left: 0.8vh; white-space: nowrap; }
.wifi { color: ${MUTED}; font-size: 1.5vh; margin-top: 1.3vh; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
</style></head><body><div class="page${title.length > 24 ? ' long' : ''}">
<div class="brand">drink2</div>
<div class="stage"><h1>${escapeHtml(title)}</h1><div class="qr">${qrSvg(url, 0)}</div><div class="scan">Scan to join</div></div>
<div class="code">${escapeHtml(code)}</div>
${wifiName ? `<div class="wifi">Wi-Fi&nbsp;&nbsp;${escapeHtml(wifiName)}</div>` : ''}
</div></body></html>`);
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
