import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { StyleSheet, Text, View } from 'react-native';

import { SpringPressable } from './Motion';
import type { NearbyEvent } from '../lib/nearbyEvents';
import { colors, fonts } from '../theme';

/** Home: a public event happening right where you are, with one tap to join it. */
export function NearbyEventCard({ event, onJoin }: { event: NearbyEvent; onJoin: () => void }) {
  const live = event.status === 'live';
  return <SpringPressable
    accessibilityRole="button"
    accessibilityLabel={`${event.title}, hosted by ${event.host_name}, ${live ? 'happening' : 'starting soon'} near you. Join.`}
    onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onJoin(); }}
    style={styles.card}
  >
    <View style={styles.pin}><Ionicons name="navigate" size={15} color={colors.ink} /></View>
    <View style={styles.copy}>
      <Text numberOfLines={1} style={styles.kicker}>{live ? 'HAPPENING NEAR YOU' : 'STARTING SOON NEAR YOU'}</Text>
      <Text numberOfLines={1} style={styles.title}>{event.title}</Text>
      <Text numberOfLines={1} style={styles.host}>Hosted by {event.host_name}</Text>
    </View>
    <View style={styles.join}><Text style={styles.joinText}>Join</Text></View>
  </SpringPressable>;
}

const styles = StyleSheet.create({
  card: { minHeight: 72, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingLeft: 14, paddingRight: 12, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pin: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  kicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.2 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 16, lineHeight: 21, letterSpacing: -.4, marginTop: 2 },
  host: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 15 },
  join: { height: 36, borderRadius: 18, paddingHorizontal: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  joinText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});
