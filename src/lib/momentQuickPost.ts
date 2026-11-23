import * as ImagePicker from 'expo-image-picker';
import { Linking } from 'react-native';
import { AppAlert as Alert } from './dialogs';
import { errorText } from './errors';
import type { RootStackParamList } from '../navigation/types';

/**
 * Deep links from the Android "Moments quick post" widget (plugins/moments):
 * drink2://moments/camera opens the Moments camera, drink2://moments/upload opens
 * the photo library and hands the pick to the camera screen as a draft, the same
 * as Upload in Moments.
 */
export type MomentQuickPost = 'camera' | 'upload';

export function parseMomentQuickPostLink(url: string): MomentQuickPost | null {
  const match = /^drink2:\/\/moments\/(camera|upload)\/?(?:\?.*)?$/i.exec(url);
  return match ? (match[1].toLowerCase() as MomentQuickPost) : null;
}

let picking = false;

export async function openMomentQuickPost(action: MomentQuickPost, openCamera: (params?: RootStackParamList['MomentCamera']) => void) {
  if (action === 'camera') { openCamera(); return; }
  if (picking) return;
  picking = true;
  try {
    const response = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: .9, allowsMultipleSelection: false, videoMaxDuration: 30, exif: false });
    const asset = response.canceled ? undefined : response.assets[0];
    if (!asset?.uri) return;
    openCamera({ shared: { uri: asset.uri, kind: asset.type === 'video' ? 'video' : 'photo', mimeType: asset.mimeType ?? undefined } });
  } catch (error) {
    const permission = await ImagePicker.getMediaLibraryPermissionsAsync().catch(() => null);
    if (permission && !permission.granted && !permission.canAskAgain) Alert.alert('Photos access is off', 'Allow drink2 to use your photos in Settings to upload a moment.', [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) }]);
    else Alert.alert('Couldn’t open photos', errorText(error));
  } finally { picking = false; }
}
