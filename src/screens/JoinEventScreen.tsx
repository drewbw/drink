import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { extractJoinCode } from '../lib/events';
import { allowLocation, getNearbyEvents, type NearbyEvent } from '../lib/nearbyEvents';
import { extractInviteRole, extractInviteToken } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'JoinEvent'>;

export function JoinEventScreen({ navigation }: Props) {
  const [code, setCode] = useState('');
  // Events near you: looked up straight away if location is already allowed, otherwise on a tap (which asks).
  const [nearby, setNearby] = useState<NearbyEvent[] | null>(null);
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    let live = true;
    void getNearbyEvents().then((found) => { if (live && found.length) setNearby(found); });
    return () => { live = false; };
  }, []);
  const lookNearby = async () => {
    if (looking) return;
    setLooking(true);
    try {
      if (!(await allowLocation())) {
        Alert.alert('Location is off', 'Allow location for drink2 to find events happening right where you are.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(() => undefined); } },
        ]);
        return;
      }
      setNearby(await getNearbyEvents(true));
    } catch (error) {
      Alert.alert('Couldn’t look nearby', error instanceof Error && error.message ? error.message : 'Check your connection and try again.');
    } finally { setLooking(false); }
  };
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  // The camera reports the same QR several times before it closes; only the first read opens the invite.
  const scanned = useRef(false);

  const join = (value = code) => {
    const normalized = extractJoinCode(value);
    if (!normalized) {
      Alert.alert('Check the code', 'Enter the code from the invitation.');
      return;
    }
    navigation.navigate('JoinRole', { code: normalized });
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        // Once the phone stops asking, the request fails silently: offer Settings instead of a dead end.
        if (!result.canAskAgain) Alert.alert('Camera access needed', 'Turn on camera access for drink2 in Settings to scan an event QR code, or enter the code below.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(() => undefined); } },
        ]);
        else Alert.alert('Camera access needed', 'Allow camera access to scan an event QR code.');
        return;
      }
    }
    scanned.current = false;
    setScannerOpen(true);
  };

  const joinInvite = (token: string, scannedValue: string) => {
    const role = extractInviteRole(scannedValue);
    navigation.navigate('JoinRole', { token, role: role ?? undefined, autoJoin: Boolean(role) });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0} style={styles.flex}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        </View>

        <ScrollView
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.content}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text accessibilityRole="header" style={styles.title}>Join event</Text>

          {scannerOpen ? (
            <View style={styles.cameraWrap}>
              <CameraView
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  if (scanned.current) return;
                  const inviteToken = extractInviteToken(data);
                  if (inviteToken) {
                    scanned.current = true;
                    setScannerOpen(false);
                    joinInvite(inviteToken, data);
                    return;
                  }
                  const scannedCode = extractJoinCode(data);
                  if (!scannedCode) return;
                  scanned.current = true;
                  setCode(scannedCode);
                  setScannerOpen(false);
                  join(scannedCode);
                }}
                style={styles.camera}
              />
              <View pointerEvents="none" style={styles.scanFrame} />
              <IconButton accessibilityLabel="Close scanner" color={colors.inverse} name="close" onPress={() => setScannerOpen(false)} size={21} style={styles.closeScanner} />
            </View>
          ) : (
            <SpringPressable onPress={() => void openScanner()} style={styles.scanButton}>
              <View style={styles.scanIcon}><WiggleIcon color={colors.ink} name="qr-code-outline" size={24} /></View>
              <View style={styles.scanCopy}>
                <Text style={styles.scanTitle}>Scan QR code</Text>
              </View>
              <WiggleIcon color={colors.ink} name="arrow-forward" size={18} />
            </SpringPressable>
          )}

          {nearby?.length ? nearby.map((event) => <SpringPressable key={event.event_id} accessibilityRole="button" accessibilityLabel={`Join ${event.title}, hosted by ${event.host_name}, near you`} onPress={() => navigation.navigate('JoinRole', { code: event.join_code })} style={[styles.scanButton, styles.nearbyButton]}>
            <View style={styles.scanIcon}><WiggleIcon color={colors.ink} name="navigate-outline" size={22} /></View>
            <View style={styles.scanCopy}><Text numberOfLines={1} style={styles.scanTitle}>{event.title}</Text><Text numberOfLines={1} style={styles.nearbyMeta}>Near you · hosted by {event.host_name}</Text></View>
            <WiggleIcon color={colors.ink} name="arrow-forward" size={18} />
          </SpringPressable>) : <SpringPressable accessibilityRole="button" disabled={looking} onPress={() => void lookNearby()} style={[styles.scanButton, styles.nearbyButton]}>
            <View style={styles.scanIcon}><WiggleIcon color={colors.ink} name="navigate-outline" size={22} /></View>
            <View style={styles.scanCopy}><Text style={styles.scanTitle}>{looking ? 'Looking nearby…' : 'Find events near you'}</Text>{nearby ? <Text style={styles.nearbyMeta}>Nothing nearby right now</Text> : null}</View>
            <WiggleIcon color={colors.ink} name={nearby ? 'refresh' : 'arrow-forward'} size={18} />
          </SpringPressable>}

          <View style={styles.dividerRow}><View style={styles.divider} /><Text style={styles.or}>OR ENTER CODE</Text><View style={styles.divider} /></View>

          <TextInput
            autoCapitalize="characters"
            autoComplete="sms-otp"
            autoCorrect={false}
            enablesReturnKeyAutomatically
            importantForAutofill="yes"
            inputMode="text"
            keyboardAppearance="light"
            keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'visible-password'}
            maxLength={8}
            onChangeText={(value) => setCode(value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
            onSubmitEditing={() => join()}
            placeholder="K7QM4"
            placeholderTextColor={colors.faint}
            returnKeyType="go"
            selectionColor={colors.ink}
            spellCheck={false}
            style={styles.codeInput}
            textContentType="oneTimeCode"
            value={code}
          />

          <SpringPressable containerStyle={styles.joinWrap} onPress={() => join()} style={styles.joinButton}>
            <Text style={styles.joinText}>Join</Text>
            <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />
          </SpringPressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 28 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 50, letterSpacing: -1.8 },
  scanButton: { minHeight: 68, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', marginTop: 24 },
  scanIcon: { width: 26, alignItems: 'center', justifyContent: 'center' },
  scanCopy: { flex: 1, minWidth: 0, marginLeft: 14 },
  nearbyButton: { marginTop: 12 },
  nearbyMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 15, marginTop: 3 },
  scanTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17 },
  cameraWrap: { height: 270, marginTop: 24, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.ink },
  camera: { flex: 1 },
  scanFrame: { position: 'absolute', width: 160, height: 160, left: '50%', top: '50%', marginLeft: -80, marginTop: -80, borderWidth: 2, borderColor: colors.inverse, borderRadius: 22 },
  closeScanner: { position: 'absolute', right: 12, top: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: '#00000088', alignItems: 'center', justifyContent: 'center' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginVertical: 24 },
  divider: { flex: 1, height: 1, backgroundColor: colors.line },
  or: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: 1.2 },
  codeInput: { minHeight: 68, borderRadius: 20, backgroundColor: colors.surface, color: colors.ink, textAlign: 'center', fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: 5 },
  joinWrap: { marginTop: 12 },
  joinButton: { minHeight: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  joinText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 17 },
});
