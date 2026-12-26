import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SpringPressable } from './Motion';
import { MotionSurface } from './MotionSurface';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileFlag } from './ProfileFlag';
import { ProfileFriendButton } from './ProfileFriendButton';
import { SOFT_LINE } from './RoleAvatar';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { getProfile, getProfileStats, type Profile } from '../lib/profile';
import type { LeaderboardBartender } from '../lib/leaderboard';
import { divisionFromServes } from '../lib/rank';
import { colors, fonts } from '../theme';

type Stats = { events: number; friends: number };
type Props = {
  person: LeaderboardBartender | null;
  /** The signed-in person's own row: no friend button. */
  self: boolean;
  verified: boolean;
  onClose: () => void;
  /** Runs once the sheet has gone, so the next page never opens underneath it. */
  onProfile: (profileId: string) => void;
  onSignIn: () => void;
};

/** Someone from the leaderboard at a glance. Their photo opens the full profile. */
export function ProfilePreviewSheet({ person, self, verified, onClose, onProfile, onSignIn }: Props) {
  const insets = useSafeAreaInsets();
  const next = useRef<(() => void) | null>(null);
  const leave = (action: () => void) => { next.current = action; onClose(); };
  return <Modal onDismiss={() => { const action = next.current; next.current = null; action?.(); }} onRequestClose={onClose} transparent visible={Boolean(person)}>
    <Pressable accessible={false} onPress={onClose} style={[styles.backdrop, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <MotionSurface pressable style={styles.sheet}>
        <SheetGrip style={styles.grip} />
        {person ? <Preview key={person.profileId} onProfile={() => leave(() => onProfile(person.profileId))} onSignIn={() => leave(onSignIn)} person={person} self={self} verified={verified} /> : null}
      </MotionSurface>
    </Pressable>
  </Modal>;
}

function Preview({ person, self, verified, onProfile, onSignIn }: { person: LeaderboardBartender; self: boolean; verified: boolean; onProfile: () => void; onSignIn: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  // The leaderboard row already has the name, photo and count; the rest fills in, and is simply left out if it can't load.
  useEffect(() => {
    let current = true;
    void getProfile(person.profileId).then((result) => { if (current) setProfile(result.profile); }).catch(() => undefined);
    void getProfileStats(person.profileId).then((result) => { if (current) setStats(result); }).catch(() => undefined);
    return () => { current = false; };
  }, [person.profileId]);
  const division = divisionFromServes(person.profileId, person.serves, person.isElite)?.division_name;
  const line = [person.handle ? `@${person.handle}` : null, division].filter(Boolean).join(' · ');
  const bio = profile?.bio?.trim();
  return <View style={styles.body}>
    <SpringPressable accessibilityLabel={`Open ${person.displayName}’s full profile`} accessibilityRole="button" containerStyle={styles.photo} onPress={onProfile} scaleTo={.95}>
      <ProfileAvatar name={person.displayName} size={92} uri={person.avatarUrl} />
      <View style={styles.open}><Ionicons color={colors.inverse} name="arrow-forward" size={13} /></View>
    </SpringPressable>
    <View style={styles.nameRow}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.name}>{person.displayName}</Text>
      <ProfileFlag profileId={person.profileId} size={15} verifiedSize={verified ? 19 : undefined} />
    </View>
    {line ? <Text numberOfLines={1} style={styles.line}>{line}</Text> : null}
    {bio ? <Text numberOfLines={3} style={styles.bio}>{bio}</Text> : null}
    <View style={styles.stats}>
      <Stat label="Rank" value={`#${person.rank}`} />
      <Stat label="Poured" value={person.serves.toLocaleString('en-US')} />
      <Stat label="Events" value={stats ? stats.events.toLocaleString('en-US') : '–'} />
      <Stat label="Friends" value={stats ? stats.friends.toLocaleString('en-US') : '–'} />
    </View>
    {self ? null : <ProfileFriendButton onSignIn={onSignIn} profileId={person.profileId} wide />}
  </View>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <View accessible accessibilityLabel={`${label}: ${value === '–' ? 'not available' : value}`} style={styles.stat}>
    <Text adjustsFontSizeToFit numberOfLines={1} style={styles.value}>{value}</Text>
    <Text numberOfLines={1} style={styles.label}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, backgroundColor: '#11110F40' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 34, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 },
  grip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#E9E9E7', alignSelf: 'center' },
  body: { alignItems: 'center', paddingTop: 22 },
  // Buttons fill their row by default; this one is only as wide as the photo, in the middle.
  photo: { alignSelf: 'center' },
  open: { position: 'absolute', right: -5, bottom: -5, width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: colors.canvas, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  nameRow: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16 },
  name: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 22, lineHeight: 30, letterSpacing: -.7 },
  line: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, marginTop: 1 },
  bio: { maxWidth: 290, color: colors.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 12 },
  stats: { alignSelf: 'stretch', flexDirection: 'row', borderRadius: 22, borderWidth: 1, borderColor: SOFT_LINE, paddingVertical: 14, paddingHorizontal: 6, marginTop: 20 },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 3 },
  value: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23, letterSpacing: -.4 },
  label: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 15, marginTop: 1 },
});
