import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { SpringPressable, WiggleIcon } from './Motion';
import { ROLE_TONES, RoleAvatar, SOFT_LINE } from './RoleAvatar';
import { useReducedMotion } from '../lib/motionPreferences';
import { ROLE_LABELS, type DraftPerson, type EventRole } from '../lib/events';
import { colors, fonts } from '../theme';


const ART: Record<EventRole, ReactNode> = {
  // A crown.
  host: <>
    <Path d="M14 54L8 26Q8 22 12 24L26 35L37 16Q40 12 43 16L54 35L68 24Q72 22 72 26L66 54Z" fill="#E3A93C" />
    <Path d="M14 54L8 26Q8 22 12 24L26 35L37 16Q38.500 13.500 40 13.500V54Z" fill="#F0C063" />
    <Rect x={14} y={59} width={52} height={9} rx={4.5} fill="#C98F28" />
  </>,
  // A shaker.
  bartender: <>
    <Path d="M31 14Q31 7 40 7T49 14V20H31Z" fill="#3F8C7D" />
    <Path d="M21 36Q22 20 31 20H49Q58 20 59 36Z" fill="#5BA797" />
    <Path d="M20 40H60L55 69Q54.500 74 49 74H31Q25.500 74 25 69Z" fill="#5BA797" />
    <Path d="M20 40H33L36 74H31Q25.500 74 25 69Z" fill="#83C2B5" />
  </>,
  // Two people.
  guest: <>
    <Circle cx={54} cy={29} r={11} fill="#E7A3B7" />
    <Path d="M36 68C36 52 43 45 54 45S73 52 73 64Q73 68 69 68Z" fill="#E7A3B7" />
    <Circle cx={30} cy={26} r={14} fill="#C9688A" />
    <Path d="M7 68C7 52 16 45 30 45S53 52 53 68Q53 72 49 72H11Q7 72 7 68Z" fill="#C9688A" />
  </>,
};

export function RoleMark({ role, size }: { role: EventRole; size: number }) {
  return <Svg height={size} viewBox="0 0 80 80" width={size}>{ART[role]}</Svg>;
}

/** One added person: their face pops into the card, and a tap takes them back out. */
function Face({ avatar, onRemove, person }: { avatar?: string | null; onRemove: () => void; person: DraftPerson }) {
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { pop.setValue(1); return; }
    const motion = Animated.spring(pop, { toValue: 1, damping: 18, stiffness: 220, mass: .7, useNativeDriver: true, isInteraction: false });
    motion.start();
    return () => motion.stop();
  }, [pop, reduced]);
  const motion = useMemo(() => ({ transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [.8, 1] }) }] }), [pop]);
  return <Animated.View style={[styles.face, motion]}>
    <SpringPressable accessibilityLabel={`Remove ${person.name}`} hitSlop={4} onPress={onRemove} scaleTo={.9} style={styles.faceButton}>
      <View style={styles.ring}>
        <RoleAvatar name={person.name} role={person.role} size={50} uri={avatar} />
        <View style={styles.remove}><Ionicons color={colors.muted} name="close" size={11} /></View>
      </View>
      <Text numberOfLines={1} style={styles.faceName}>{person.name.trim().split(/\s+/)[0]}</Text>
    </SpringPressable>
  </Animated.View>;
}

/** One role in the people panel: who it is, a way to add them, and everyone added so far. */
export function EventPeopleCard({ avatars, divided, onAdd, onRemove, people, role }: { avatars: ReadonlyMap<string, string | null>; /** A hairline above, for every row after the first. */ divided?: boolean; onAdd: () => void; onRemove: (id: string) => void; people: DraftPerson[]; role: EventRole }) {
  const label = ROLE_LABELS[role].plural;
  return <View style={divided ? styles.divided : null}>
    <SpringPressable accessibilityLabel={`Add ${label.toLowerCase()}`} onPress={onAdd} scaleTo={.97} style={styles.header}>
      <View style={[styles.tile, { backgroundColor: ROLE_TONES[role].tile }]}><RoleMark role={role} size={26} /></View>
      <View style={styles.copy}>
        <Text style={styles.title}>{label}</Text>
      </View>
      <View style={styles.add}><WiggleIcon color={colors.inverse} name="add" size={16} /><Text style={styles.addText}>Add</Text></View>
    </SpringPressable>
    {people.length ? <View style={styles.faces}>{people.map((person) => <Face avatar={person.userId ? avatars.get(person.userId) : null} key={person.id} onRemove={() => onRemove(person.id)} person={person} />)}</View> : null}
  </View>;
}

const styles = StyleSheet.create({
  divided: { borderTopWidth: 1, borderTopColor: SOFT_LINE },
  tile: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  header: { minHeight: 78, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  copy: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
  add: { minHeight: 40, borderRadius: 20, backgroundColor: colors.ink, paddingLeft: 11, paddingRight: 15, flexDirection: 'row', alignItems: 'center', gap: 4 },
  addText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  faces: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 12, paddingTop: 2, paddingBottom: 16 },
  face: { width: 58 }, faceButton: { alignItems: 'center' },
  ring: { width: 50, height: 50 },
  remove: { backgroundColor: colors.canvas, position: 'absolute', right: -4, top: -4, width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: SOFT_LINE, alignItems: 'center', justifyContent: 'center' },
  faceName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11, marginTop: 6, textAlign: 'center' },
});
