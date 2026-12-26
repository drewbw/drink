import { StyleSheet, Text, View } from 'react-native';
import { ProfileAvatar } from './ProfileAvatar';
import type { EventRole } from '../lib/events';
import { colors, fonts } from '../theme';

/** One soft color per role, shared by the people panel and the sheets that fill it. */
export const ROLE_TONES: Record<EventRole, { tile: string; card: string; soft: string; strong: string }> = {
  host: { tile: '#FFEDC2', card: '#FFF6E0', soft: '#F3CD85', strong: '#DDA23A' },
  bartender: { tile: '#D5ECE6', card: '#EAF6F3', soft: '#A3D3C8', strong: '#5BA797' },
  guest: { tile: '#FADDE5', card: '#FDEFF3', soft: '#EDB4C5', strong: '#CF7393' },
};
/** Barely there: enough to hold a panel together on white. */
export const SOFT_LINE = '#F2F2F0';

/** A round photo, or the person's initial on their role's color. */
export function RoleAvatar({ name, role, size, uri }: { name: string; role: EventRole; size: number; uri?: string | null }) {
  if (uri) return <ProfileAvatar name={name} round size={size} uri={uri} />;
  return <View style={[styles.initial, { width: size, height: size, borderRadius: size / 2, backgroundColor: ROLE_TONES[role].tile }]}>
    <Text allowFontScaling={false} style={[styles.text, { fontSize: Math.round(size * .32) }]}>{Array.from(name.trim() || '?')[0].toLocaleUpperCase()}</Text>
  </View>;
}

const styles = StyleSheet.create({ initial: { alignItems: 'center', justifyContent: 'center' }, text: { color: colors.ink, fontFamily: fonts.semibold } });
