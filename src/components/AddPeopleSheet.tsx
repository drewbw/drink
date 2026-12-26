import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { SpringPressable } from './Motion';
import { MotionSurface } from './MotionSurface';
import { ROLE_TONES } from './RoleAvatar';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import { colors, fonts } from '../theme';

const friendsArt = (soft: string, strong: string) => <>
  <Circle cx={55} cy={29} r={11} fill={soft} />
  <Path d="M37 68C37 52 44 45 55 45S74 52 74 64Q74 68 70 68Z" fill={soft} />
  <Circle cx={30} cy={26} r={14} fill={strong} />
  <Path d="M6 68C6 52 16 45 30 45S54 52 54 68Q54 72 50 72H10Q6 72 6 68Z" fill={strong} />
</>;

const qrArt = (soft: string, strong: string) => <>
  {[[10, 10], [46, 10], [10, 46]].map(([x, y]) => <Rect fill="none" height={20} key={`${x}-${y}`} rx={6} stroke={strong} strokeWidth={5} width={20} x={x + 2} y={y + 2} />)}
  {[[22, 22], [58, 22], [22, 58]].map(([x, y]) => <Circle cx={x} cy={y} fill={soft} key={`${x}-${y}`} r={4.5} />)}
  <Rect fill={strong} height={10} rx={3.5} width={10} x={45} y={45} />
  <Rect fill={soft} height={10} rx={3.5} width={10} x={60} y={45} />
  <Rect fill={soft} height={10} rx={3.5} width={10} x={45} y={60} />
  <Rect fill={strong} height={10} rx={3.5} width={10} x={60} y={60} />
</>;

function Choice({ accessibilityLabel, art, color, label, onPress }: { accessibilityLabel: string; art: ReactNode; color: string; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityLabel={accessibilityLabel} containerStyle={styles.choiceWrap} onPress={onPress} scaleTo={.96} style={[styles.choice, { backgroundColor: color }]}>
    <Svg height={54} viewBox="0 0 80 80" width={54}>{art}</Svg>
    <Text style={styles.choiceLabel}>{label}</Text>
  </SpringPressable>;
}

/** How to add someone to a role: from your friends, or by letting them scan in. */
export function AddPeopleSheet({ onClose, onFriends, onQr, role }: { onClose: () => void; onFriends: () => void; onQr: () => void; role: EventRole | null }) {
  const insets = useSafeAreaInsets();
  const tone = ROLE_TONES[role ?? 'guest'];
  const name = ROLE_LABELS[role ?? 'guest'];
  return <Modal onRequestClose={onClose} transparent visible={Boolean(role)}>
    <Pressable accessible={false} onPress={onClose} style={[styles.backdrop, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <MotionSurface pressable style={styles.sheet}>
        <SheetGrip style={styles.grip} />
        <Text accessibilityRole="header" style={styles.title}>Choose how.</Text>
        <View style={styles.choices}>
          <Choice accessibilityLabel={`Pick ${name.plural.toLowerCase()} from your friends`} art={friendsArt(tone.soft, tone.strong)} color={tone.card} label="Pick friends" onPress={onFriends} />
          <Choice accessibilityLabel={`Show a QR code. Scanning it joins as ${name.singular.toLowerCase()}`} art={qrArt(tone.soft, tone.strong)} color={tone.card} label="QR code" onPress={onQr} />
        </View>
      </MotionSurface>
    </Pressable>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, backgroundColor: '#11110F40' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 34, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 },
  grip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#E9E9E7', alignSelf: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2, marginTop: 14, marginBottom: 16, paddingHorizontal: 4 },
  choices: { flexDirection: 'row', gap: 10 },
  choiceWrap: { flex: 1, minWidth: 0 },
  choice: { flexGrow: 1, minHeight: 148, borderRadius: 24, padding: 18, justifyContent: 'space-between', gap: 18 },
  choiceLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
});
