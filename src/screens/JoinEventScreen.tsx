import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { extractJoinCode } from '../lib/events';
import { extractInviteRole, extractInviteToken } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'JoinEvent'>;

export function JoinEventScreen({ navigation }: Props) {
  const [code, setCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const join = (value = code) => {
    const normalized = extractJoinCode(value);
    if (!normalized) {
      Alert.alert('Check the code', 'Enter the eight-character code from the invitation.');
      return;
    }
    navigation.navigate('JoinRole', { code: normalized });
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        Alert.alert('Camera access needed', 'Allow camera access to scan an event QR code.');
        return;
      }
    }
    setScannerOpen(true);
  };

  const joinInvite = (token: string, scannedValue: string) => {
    const role = extractInviteRole(scannedValue);
    navigation.navigate('JoinRole', { token, role: role ?? undefined, autoJoin: Boolean(role) });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.header}>
          <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => navigation.goBack()} style={styles.headerButton}>
            <Ionicons color={colors.ink} name="arrow-back" size={21} />
          </Pressable>
          <Text style={styles.wordmark}>JOIN EVENT</Text>
          <View style={styles.headerButton} />
        </View>

        <View style={styles.content}>
          <Text style={styles.eyebrow}>YOUR INVITATION</Text>
          <Text accessibilityRole="header" style={styles.title}>Enter a code{`\n`}or scan the QR.</Text>
          <Text style={styles.intro}>The host's eight-character code brings you straight into their event.</Text>

          {scannerOpen ? (
            <View style={styles.cameraWrap}>
              <CameraView
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  const inviteToken = extractInviteToken(data);
                  if (inviteToken) {
                    setScannerOpen(false);
                    joinInvite(inviteToken, data);
                    return;
                  }
                  const scannedCode = extractJoinCode(data);
                  if (!scannedCode) return;
                  setCode(scannedCode);
                  setScannerOpen(false);
                  join(scannedCode);
                }}
                style={styles.camera}
              />
              <View pointerEvents="none" style={styles.scanFrame} />
              <Pressable accessibilityLabel="Close scanner" onPress={() => setScannerOpen(false)} style={styles.closeScanner}>
                <Ionicons color={colors.inverse} name="close" size={21} />
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={() => void openScanner()} style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}>
              <View style={styles.scanIcon}><Ionicons color={colors.inverse} name="qr-code-outline" size={24} /></View>
              <View style={styles.scanCopy}>
                <Text style={styles.scanTitle}>Scan QR code</Text>
                <Text style={styles.scanCaption}>Use your camera</Text>
              </View>
              <Ionicons color={colors.ink} name="arrow-forward" size={18} />
            </Pressable>
          )}

          <View style={styles.dividerRow}><View style={styles.divider} /><Text style={styles.or}>OR ENTER CODE</Text><View style={styles.divider} /></View>

          <TextInput
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            onChangeText={(value) => setCode(value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
            onSubmitEditing={() => join()}
            placeholder="AB12CD34"
            placeholderTextColor={colors.faint}
            returnKeyType="go"
            selectionColor={colors.ink}
            style={styles.codeInput}
            value={code}
          />

          <Pressable onPress={() => join()} style={({ pressed }) => [styles.joinButton, pressed && styles.pressed]}>
            <Text style={styles.joinText}>Choose your role</Text>
            <Ionicons color={colors.inverse} name="arrow-forward" size={20} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 },
  content: { flex: 1, paddingHorizontal: 24, paddingTop: 38 },
  eyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.5 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 46, letterSpacing: -1.8, marginTop: 14 },
  intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, maxWidth: 300, marginTop: 14, marginBottom: 30 },
  scanButton: { minHeight: 82, borderRadius: 23, backgroundColor: colors.surface, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' },
  scanIcon: { width: 50, height: 50, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  scanCopy: { flex: 1, marginLeft: 14 },
  scanTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  scanCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 3 },
  cameraWrap: { height: 270, borderRadius: 24, overflow: 'hidden', backgroundColor: colors.ink },
  camera: { flex: 1 },
  scanFrame: { position: 'absolute', width: 160, height: 160, left: '50%', top: '50%', marginLeft: -80, marginTop: -80, borderWidth: 2, borderColor: colors.inverse, borderRadius: 22 },
  closeScanner: { position: 'absolute', right: 12, top: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: '#00000088', alignItems: 'center', justifyContent: 'center' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 28 },
  divider: { flex: 1, height: 1, backgroundColor: colors.line },
  or: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 },
  codeInput: { height: 68, borderRadius: 20, backgroundColor: colors.surface, color: colors.ink, textAlign: 'center', fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: 5 },
  joinButton: { height: 60, marginTop: 14, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  joinText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  pressed: { opacity: 0.64, transform: [{ scale: 0.994 }] },
});
