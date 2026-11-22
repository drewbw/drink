import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import Reanimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { usePresenceLabel } from '../lib/presence';
import { useReducedMotion } from '../lib/motionPreferences';

const ONLINE = '#2E9E5B';

/**
 * Chat header subtitle: "Online" (green, with a dot), "Last seen …", or the @handle fallback.
 * Crossfades in place when the label changes; the @handle is always in the accessibility label.
 */
export function PresenceSubtitle({ peerId, handle, style }: { peerId: string; handle: string; style?: StyleProp<TextStyle> }) {
  const label = usePresenceLabel(peerId, handle);
  const reduced = useReducedMotion();
  const online = label.kind === 'online';
  const a11y = label.kind === 'handle' ? `@${handle}` : `@${handle}, ${label.text}`;
  return <View accessible accessibilityLabel={a11y}>
    <Reanimated.View key={label.text} style={s.row}
      entering={reduced ? undefined : FadeIn.duration(220)} exiting={reduced ? undefined : FadeOut.duration(160)}>
      {online ? <View style={s.dot} /> : null}
      <Reanimated.Text numberOfLines={1} style={[style, online && s.online]}>{label.text}</Reanimated.Text>
    </Reanimated.View>
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: ONLINE, marginRight: 5 },
  online: { color: ONLINE },
});
