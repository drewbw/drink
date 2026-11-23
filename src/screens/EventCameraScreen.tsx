import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton } from '../components/Motion';
import { uploadEventPhoto } from '../lib/gallery';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { errorText } from '../lib/errors';

type Props = NativeStackScreenProps<RootStackParamList, 'EventCamera'>;

export function EventCameraScreen({ navigation, route }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // Back from the phone's Settings with camera access turned on: re-check, or the screen kept saying "Open settings".
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void getPermission().catch(() => undefined); });
    return () => subscription.remove();
  }, [getPermission]);
  const [facing, setFacing] = useState<CameraType>('back');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);
  const active = useRef(true);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { active.current = true; return () => {
    active.current = false;
    if (flashTimer.current) clearTimeout(flashTimer.current);
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
  }; }, []);

  const takePhoto = async () => {
    if (!cameraRef.current || !ready || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setFlash(true);
      flashTimer.current = setTimeout(() => setFlash(false), 90);
      const takenAt = new Date();
      const exifStamp = formatExifDate(takenAt);
      const photo = await cameraRef.current.takePictureAsync({
        quality: .82,
        shutterSound: true,
        exif: true,
        additionalExif: { DateTime: exifStamp, DateTimeOriginal: exifStamp, DateTimeDigitized: exifStamp },
      });
      if (!photo?.uri) throw new Error('No photo was captured.');
      await uploadEventPhoto(route.params.eventId, photo.uri, takenAt.toISOString());
      if (!active.current) return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSaved(true);
      navigationTimer.current = setTimeout(() => navigation.popTo('EventDetails', {
          eventId: route.params.eventId,
          openTab: 'gallery',
          galleryRefreshKey: Date.now(),
        }), 620);
    } catch (error) {
      if (active.current) { Alert.alert('Photo not saved', errorText(error)); setSaving(false); }
      busy.current = false;
    }
  };

  if (!permission) {
    return <View style={styles.permission}><ActivityIndicator color={colors.ink} /></View>;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permission}>
        <Ionicons color={colors.ink} name="camera-outline" size={32} />
        <Text accessibilityRole="header" style={styles.permissionTitle}>Use the drink2 camera.</Text>
        <Text style={styles.permissionText}>Camera access lets everyone at the event add photos directly to the shared gallery.</Text>
        {/* Once Android stops asking (denied twice), the request resolves silently: send them to Settings instead. */}
        <Pressable onPress={() => { if (permission.canAskAgain) void requestPermission(); else void Linking.openSettings().catch(() => undefined); }} style={styles.permissionButton}><Text style={styles.permissionButtonText}>{permission.canAskAgain ? 'Allow camera' : 'Open settings'}</Text></Pressable>
        <Pressable onPress={() => goBackSafely(navigation)} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView facing={facing} mode="picture" ref={cameraRef} onCameraReady={() => setReady(true)} onMountError={({ message }) => { setReady(false); Alert.alert('Camera unavailable', message); }} style={StyleSheet.absoluteFill} />
      {flash ? <View pointerEvents="none" style={styles.flash} /> : null}
      {saved ? <View pointerEvents="none" style={styles.savedLayer}><Entrance distance={18} duration={300} style={styles.savedPill}><View style={styles.savedCheck}><Ionicons color={colors.inverse} name="checkmark" size={18} /></View><View><Text style={styles.savedTitle}>Added to gallery</Text><Text style={styles.savedCaption}>Everyone can see it now</Text></View></Entrance></View> : null}
      <SafeAreaView edges={['top', 'bottom']} style={styles.controls}>
        <View style={styles.topRow}>
          <IconButton accessibilityLabel="Close camera" color={colors.inverse} name="close" onPress={() => { if (!saving) goBackSafely(navigation); }} size={24} style={styles.roundButton} />
          <Text style={styles.wordmark}>drink2 CAMERA</Text>
          <IconButton accessibilityLabel="Switch camera" color={colors.inverse} name="camera-reverse-outline" onPress={() => { if (!saving) setFacing((value) => value === 'back' ? 'front' : 'back'); }} size={23} style={styles.roundButton} />
        </View>
        <View style={styles.bottomRow}>
          <Text style={styles.caption}>Photos go straight to the shared gallery.</Text>
          <Pressable accessibilityLabel="Take photo" disabled={saving || !ready} onPress={() => void takePhoto()} style={({ pressed }) => [styles.shutterOuter, pressed && styles.shutterPressed]}>
            {saving ? <ActivityIndicator color={colors.ink} /> : <View style={styles.shutterInner} />}
          </Pressable>
          <View style={styles.balance} />
        </View>
      </SafeAreaView>
    </View>
  );
}

function formatExifDate(date: Date) {
  const part = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}:${part(date.getMonth() + 1)}:${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  flash: { ...StyleSheet.absoluteFill, backgroundColor: '#FFFFFF', zIndex: 2 },
  savedLayer: { ...StyleSheet.absoluteFill, zIndex: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000044' },
  savedPill: { minWidth: 238, minHeight: 78, borderRadius: 24, backgroundColor: colors.inverse, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  savedCheck: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  savedTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  savedCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 3 },
  controls: { flex: 1, justifyContent: 'space-between', backgroundColor: 'transparent' },
  topRow: { paddingHorizontal: 18, paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' },
  wordmark: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.8 },
  bottomRow: { paddingHorizontal: 26, paddingBottom: 22, alignItems: 'center' },
  caption: { color: colors.inverse, fontFamily: fonts.medium, fontSize: 10, marginBottom: 18, textShadowColor: '#000', textShadowRadius: 5 },
  shutterOuter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: colors.inverse, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF44' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.inverse },
  shutterPressed: { transform: [{ scale: .94 }] },
  balance: { height: 4 },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, backgroundColor: colors.canvas },
  permissionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 42, letterSpacing: -1.2, marginTop: 20 },
  permissionText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, textAlign: 'center', marginTop: 10 },
  permissionButton: { width: '100%', minHeight: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginTop: 28 },
  permissionButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  cancelButton: { padding: 18 },
  cancelText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
});
