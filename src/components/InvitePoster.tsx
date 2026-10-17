import { AppAlert as Alert } from '../lib/dialogs';
import { useRef, useState } from 'react';
import * as MediaLibrary from 'expo-media-library/legacy';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon } from './Motion';
import type { DrinkEvent } from '../lib/events';
import { colors, fonts } from '../theme';

// A4 at 150dpi. The art is authored at DESIGN_WIDTH and every measurement scales off it, so the
// on-screen preview and the exported file are the same drawing at two sizes.
const A4_RATIO = 1.4142;
const DESIGN_WIDTH = 620;
const EXPORT_WIDTH = 1240;
const EXPORT_HEIGHT = Math.round(EXPORT_WIDTH * A4_RATIO);

type Props = {
  code: string;
  event: DrinkEvent;
  onClose: () => void;
  url: string | null;
  visible: boolean;
};

export function InvitePoster({ code, event, onClose, url, visible }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const printRef = useRef<View>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const previewWidth = Math.min(screenWidth - 88, 330);

  const save = async () => {
    if (!printRef.current || saving) return;
    setSaving(true);
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) {
          Alert.alert('Save access needed', 'Allow drink2 to add the sign to your camera roll.');
          return;
        }
      }
      const uri = await captureRef(printRef, { format: 'png', quality: 1, result: 'tmpfile', width: EXPORT_WIDTH, height: EXPORT_HEIGHT });
      await MediaLibrary.saveToLibraryAsync(uri);
      setSaved(true);
    } catch {
      Alert.alert('Could not save the sign', 'Try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent visible={visible}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={22} style={styles.headerButton} />
          <Text style={styles.wordmark}>PRINTABLE SIGN</Text>
          <View style={styles.headerButton} />
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Entrance delay={40}>
            <Text style={styles.title}>Stick it on the bar.</Text>
            <Text style={styles.body}>Anyone can scan it and order without finding you first. Prints clean on any black-and-white printer.</Text>
          </Entrance>

          <Entrance delay={110} distance={20}>
            <View style={styles.paper}>
              {url ? <PosterArt code={code} event={event} url={url} width={previewWidth} /> : <View style={[styles.placeholder, { width: previewWidth, height: previewWidth * A4_RATIO }]}><ActivityIndicator color={colors.ink} /></View>}
            </View>
          </Entrance>
        </ScrollView>

        <View style={styles.footer}>
          <SpringPressable disabled={!url || saving} onPress={() => void save()} style={[styles.save, (!url || saving) && styles.saveOff]}>
            <Text style={styles.saveText}>{saving ? 'Saving' : saved ? 'Saved to your photos' : 'Save for printing'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name={saved ? 'checkmark' : 'download-outline'} size={19} />}
          </SpringPressable>
          <Text style={styles.hint}>{saved ? 'Open Photos, then Share to print or AirDrop it to a computer.' : 'Saves an A4 image to your camera roll.'}</Text>
        </View>

        {/* Drawn at print scale off-screen. collapsable={false} keeps Android from folding it away. */}
        {url ? <View collapsable={false} pointerEvents="none" ref={printRef} style={styles.offscreen}>
          <PosterArt code={code} event={event} url={url} width={DESIGN_WIDTH} />
        </View> : null}
      </SafeAreaView>
    </Modal>
  );
}

function PosterArt({ code, event, url, width }: { code: string; event: DrinkEvent; url: string; width: number }) {
  const u = width / DESIGN_WIDTH;
  const when = new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(event.starts_at));
  return (
    <View style={[styles.sheet, { width, height: Math.round(width * A4_RATIO), padding: 52 * u }]}>
      <View>
        <Text style={{ color: colors.ink, fontFamily: fonts.medium, fontSize: 15 * u, letterSpacing: 5 * u }}>DRINK2</Text>
        <View style={{ height: Math.max(StyleSheet.hairlineWidth, 1 * u), backgroundColor: colors.ink, marginTop: 16 * u }} />
      </View>

      <View style={{ marginTop: 46 * u }}>
        <Text style={{ color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 * u, letterSpacing: 3 * u }}>YOU ARE INVITED</Text>
        <Text numberOfLines={2} style={{ color: colors.ink, fontFamily: fonts.regular, fontSize: 42 * u, lineHeight: 47 * u, letterSpacing: -1.8 * u, marginTop: 12 * u }}>{event.title}</Text>
        <Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 16 * u, marginTop: 12 * u }}>{when}</Text>
      </View>

      <View style={styles.stage}>
        <View style={{ borderWidth: Math.max(StyleSheet.hairlineWidth, 1 * u), borderColor: colors.line, borderRadius: 22 * u, padding: 20 * u }}>
          <QRCode backgroundColor={colors.canvas} color={colors.ink} ecl="H" quietZone={6 * u} size={310 * u} value={url} />
        </View>
        <Text style={{ color: colors.ink, fontFamily: fonts.semibold, fontSize: 20 * u, letterSpacing: -.4 * u, textAlign: 'center', marginTop: 26 * u }}>Scan to order from the bar</Text>
        <Text style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 13 * u, textAlign: 'center', marginTop: 8 * u }}>Point your camera here. Just add your name.</Text>
      </View>

      <View>
        <View style={{ height: Math.max(StyleSheet.hairlineWidth, 1 * u), backgroundColor: colors.line }} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 18 * u }}>
          <Text style={{ color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 * u, letterSpacing: 2 * u, paddingBottom: 4 * u }}>NO CAMERA? ENTER</Text>
          <Text style={{ color: colors.ink, fontFamily: fonts.bold, fontSize: 30 * u, letterSpacing: 5 * u }}>{code}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 60, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8 },
  content: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 30, alignItems: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 37, letterSpacing: -1.4, textAlign: 'center' },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', maxWidth: 300, marginTop: 10, marginBottom: 26 },
  paper: { borderRadius: 4, backgroundColor: colors.canvas, shadowColor: colors.ink, shadowOpacity: .16, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 7 },
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  sheet: { backgroundColor: colors.canvas, overflow: 'hidden' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 16 },
  save: { height: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveOff: { opacity: .45 },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  hint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 9, textAlign: 'center', marginTop: 12 },
  offscreen: { position: 'absolute', left: -20000, top: 0 },
});
