import { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { uploadEventPhoto } from '../lib/gallery';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventCamera'>;

export function EventCameraScreen({ navigation, route }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  const takePhoto = async () => {
    if (!cameraRef.current || saving) return;
    setSaving(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setFlash(true);
      setTimeout(() => setFlash(false), 90);
      const photo = await cameraRef.current.takePictureAsync({ quality: .82, shutterSound: true });
      if (!photo?.uri) throw new Error('No photo was captured.');
      await uploadEventPhoto(route.params.eventId, photo.uri);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.goBack();
    } catch {
      Alert.alert('Photo not saved', 'The photo could not be added to the event gallery. Try again.');
      setSaving(false);
    }
  };

  if (!permission) {
    return <View style={styles.permission}><ActivityIndicator color={colors.ink} /></View>;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permission}>
        <Ionicons color={colors.ink} name="camera-outline" size={32} />
        <Text accessibilityRole="header" style={styles.permissionTitle}>Use the DRINK camera.</Text>
        <Text style={styles.permissionText}>Camera access lets hosts and bartenders add photos directly to the shared gallery.</Text>
        <Pressable onPress={() => void requestPermission()} style={styles.permissionButton}><Text style={styles.permissionButtonText}>Allow camera</Text></Pressable>
        <Pressable onPress={() => navigation.goBack()} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView facing={facing} mode="picture" ref={cameraRef} style={StyleSheet.absoluteFill} />
      {flash ? <View pointerEvents="none" style={styles.flash} /> : null}
      <SafeAreaView edges={['top', 'bottom']} style={styles.controls}>
        <View style={styles.topRow}>
          <Pressable accessibilityLabel="Close camera" onPress={() => navigation.goBack()} style={styles.roundButton}>
            <Ionicons color={colors.inverse} name="close" size={24} />
          </Pressable>
          <Text style={styles.wordmark}>DRINK CAMERA</Text>
          <Pressable accessibilityLabel="Switch camera" onPress={() => setFacing((value) => value === 'back' ? 'front' : 'back')} style={styles.roundButton}>
            <Ionicons color={colors.inverse} name="camera-reverse-outline" size={23} />
          </Pressable>
        </View>
        <View style={styles.bottomRow}>
          <Text style={styles.caption}>Photos go straight to the shared gallery.</Text>
          <Pressable accessibilityLabel="Take photo" disabled={saving} onPress={() => void takePhoto()} style={({ pressed }) => [styles.shutterOuter, pressed && styles.shutterPressed]}>
            {saving ? <ActivityIndicator color={colors.ink} /> : <View style={styles.shutterInner} />}
          </Pressable>
          <View style={styles.balance} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  flash: { ...StyleSheet.absoluteFillObject, backgroundColor: '#FFFFFF', zIndex: 2 },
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
  permissionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, letterSpacing: -1.2, marginTop: 20 },
  permissionText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, textAlign: 'center', marginTop: 10 },
  permissionButton: { width: '100%', height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginTop: 28 },
  permissionButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  cancelButton: { padding: 18 },
  cancelText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
});
