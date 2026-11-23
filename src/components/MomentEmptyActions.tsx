import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { SpringPressable } from './Motion';
import { colors, fonts } from '../theme';

type Props = {
  /** The feed empty state sits on ink; the archive sits on white. */
  dark: boolean;
  reduced: boolean;
  busy?: boolean;
  onUpload: () => void;
  onCamera: () => void;
};

/** Empty Moments: a calm line and two equal pills, Upload (quiet) and Take a photo (primary). */
export function MomentEmptyActions({ dark, reduced, busy, onUpload, onCamera }: Props) {
  return <Reanimated.View entering={reduced ? undefined : FadeIn.duration(240)} style={s.wrap}>
    <Text style={[s.copy, { color: dark ? colors.onInk : colors.muted }]}>Share a moment with your friends.</Text>
    <View style={s.row}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Upload a photo or video" disabled={busy} onPress={onUpload} containerStyle={s.cell} style={[s.pill, dark ? s.quietDark : s.quietLight]}>
        <Ionicons name="images-outline" size={18} color={dark ? colors.inverse : colors.ink} />
        <Text numberOfLines={1} style={[s.label, { color: dark ? colors.inverse : colors.ink }]}>Upload</Text>
      </SpringPressable>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Take a photo" disabled={busy} onPress={onCamera} containerStyle={s.cell} style={[s.pill, { backgroundColor: dark ? colors.inverse : colors.ink }]}>
        <Ionicons name="camera-outline" size={18} color={dark ? colors.ink : colors.inverse} />
        <Text numberOfLines={1} style={[s.label, { color: dark ? colors.ink : colors.inverse }]}>Take a photo</Text>
      </SpringPressable>
    </View>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 340, alignItems: 'center' },
  copy: { fontFamily: fonts.medium, fontSize: 15, letterSpacing: -.2, textAlign: 'center', marginBottom: 18 },
  row: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  cell: { flex: 1 },
  pill: { minHeight: 48, borderRadius: 999, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  quietLight: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  quietDark: { backgroundColor: '#FFFFFF14', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF33' },
  label: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 14 },
});
