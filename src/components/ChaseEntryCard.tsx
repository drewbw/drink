import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from './Motion';
import { CHASE_TINT, freeRobbers, type ChaseRoom } from '../lib/chase';
import { getChaseSnapshot } from '../lib/chaseApi';
import { colors, fonts } from '../theme';

/** The way into the real-world chase from the games room, with a line about any chase already on. */
export function ChaseEntryCard({ eventId, focused, onPress }: { eventId: string; focused: boolean; onPress: () => void }) {
  const [room, setRoom] = useState<ChaseRoom | null>(null);
  useEffect(() => {
    if (!focused) return;
    let current = true;
    getChaseSnapshot(eventId).then(next => { if (current) setRoom(next.room); }).catch(() => undefined);
    return () => { current = false; };
  }, [eventId, focused]);
  const status = room?.phase === 'lobby' ? `Lobby open · ${room.players.length} in` : room?.phase === 'live' ? `Chase on now · ${freeRobbers(room).length} on the run` : null;
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Cops & Robbers, the real-world chase.${status ? ` ${status}.` : ''}`} onPress={onPress} style={styles.card}>
    <View style={styles.art}>
      <View style={[styles.half, { backgroundColor: CHASE_TINT.cop }]}><Ionicons name="shield-half-outline" size={26} color={colors.ink} /></View>
      <View style={[styles.half, { backgroundColor: CHASE_TINT.robber }]}><Ionicons name="walk-outline" size={26} color={colors.ink} /></View>
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.eyebrow}>{status ?? 'New · played outside'}</Text>
      <Text style={styles.title}>Cops & Robbers</Text>
      <Text style={styles.detail}>A real chase. Robbers run, cops get a location ping.</Text>
    </View>
    <Ionicons name="chevron-forward" size={16} color={colors.muted} />
  </SpringPressable>;
}
const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface, borderRadius: 19, padding: 12, paddingRight: 14 },
  art: { width: 84, height: 84, borderRadius: 13, overflow: 'hidden' },
  half: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 17, color: colors.muted },
  title: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24, color: colors.ink },
  detail: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, color: colors.muted, marginTop: 2 },
});
