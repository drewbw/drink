import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, SpringPressable } from './Motion';
import { MotionSurface } from './MotionSurface';
import { ROLE_TONES, RoleAvatar, SOFT_LINE } from './RoleAvatar';
import { SelectTick } from './SelectTick';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { useKeyboardInset } from './useKeyboardInset';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import type { FriendProfile } from '../lib/friends';
import { colors, fonts } from '../theme';

/** Past this many friends, scrolling to find someone is slower than typing. */
const SEARCH_FROM = 8;

/** A floating sheet listing your friends with a tick each: used to pick people for a role when creating an event, and
 *  to add friends to an event that has already started. */
export function RoleFriendPicker({ friends, loading, onClose, onToggle, role, selectedIds, emptyText }: {
  friends: FriendProfile[];
  loading: boolean;
  onClose: () => void;
  onToggle: (friend: FriendProfile) => void;
  role: EventRole | null;
  selectedIds: Set<string | undefined>;
  /** Shown when there is nobody to list. */
  emptyText?: string;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');
  useEffect(() => { if (role) setQuery(''); }, [role]);
  const tone = ROLE_TONES[role ?? 'guest'];
  const bottom = keyboard ? keyboard + 12 : Math.max(insets.bottom, 12);
  const maxHeight = Math.min(height * .76, height - bottom - insets.top - 12);
  const searchable = friends.length >= SEARCH_FROM;
  const needle = searchable ? query.trim().replace(/^@/, '').toLocaleLowerCase() : '';
  const shown = needle ? friends.filter((friend) => friend.display_name.toLocaleLowerCase().includes(needle) || friend.handle.toLocaleLowerCase().includes(needle)) : friends;
  const count = friends.filter((friend) => selectedIds.has(friend.profile_id)).length;
  // The search field scrolls away with the list. A long list holds its height, so typing never resizes the sheet.
  return (
    <Modal onRequestClose={onClose} transparent visible={Boolean(role)}>
      <View style={[styles.backdrop, { paddingBottom: bottom }]}>
        <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
        <MotionSurface style={[styles.sheet, { maxHeight, minHeight: searchable ? maxHeight : 340 }]}>
          <SheetGrip style={styles.grip} />
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>{role ? ROLE_LABELS[role].plural : ''}</Text>
            <IconButton accessibilityLabel="Close friend picker" color={colors.ink} name="close" onPress={onClose} size={18} style={styles.close} />
          </View>
          {loading ? <View style={styles.middle}><ActivityIndicator color={colors.ink} /></View> : (
            <ScrollView contentContainerStyle={styles.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.scroller}>
              {searchable ? <View style={styles.search}>
                <Ionicons color={colors.muted} name="search" size={16} />
                <TextInput accessibilityLabel="Search friends" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" onChangeText={setQuery} placeholder="Search friends" placeholderTextColor={colors.muted} returnKeyType="done" selectionColor={colors.ink} style={styles.searchInput} value={query} />
              </View> : null}
              {shown.map((friend) => {
                const selected = selectedIds.has(friend.profile_id);
                return (
                  <SpringPressable accessibilityLabel={`${friend.display_name}, @${friend.handle}`} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} key={friend.profile_id} onPress={() => onToggle(friend)} scaleTo={.98} style={[styles.row, selected && { backgroundColor: tone.card }]}>
                    <RoleAvatar name={friend.display_name} role={role ?? 'guest'} size={46} uri={friend.avatar_url} />
                    <View style={styles.copy}>
                      <Text numberOfLines={1} style={styles.name}>{friend.display_name}</Text>
                      <Text numberOfLines={1} style={styles.handle}>@{friend.handle}</Text>
                    </View>
                    <View style={styles.tick}><View style={styles.tickRing} /><SelectTick on={selected} /></View>
                  </SpringPressable>
                );
              })}
              {shown.length ? null : (
              <View style={styles.middle}>
                <View style={[styles.emptyMark, { backgroundColor: tone.tile }]}><Ionicons color={tone.strong} name={needle ? 'search' : 'people'} size={24} /></View>
                <Text style={styles.empty}>{needle ? `No friends match “${query.trim()}”.` : emptyText ?? 'No friends yet. Add friends from your profile, then they will appear here.'}</Text>
              </View>
              )}
            </ScrollView>
          )}
          <SpringPressable containerStyle={styles.doneWrap} onPress={onClose} style={styles.done}><Text style={styles.doneText}>{count ? `Done · ${count} selected` : 'Done'}</Text></SpringPressable>
        </MotionSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, backgroundColor: '#11110F40' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 34, backgroundColor: colors.canvas, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, overflow: 'hidden' },
  grip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#E9E9E7', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, marginBottom: 8, paddingLeft: 12, paddingRight: 8 },
  title: { flexShrink: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2 },
  close: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: SOFT_LINE, alignItems: 'center', justifyContent: 'center' },
  search: { minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: '#E9E9E7', marginHorizontal: 8, marginTop: 2, marginBottom: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, minWidth: 0, color: colors.ink, fontFamily: fonts.medium, fontSize: 14, paddingVertical: 10 },
  scroller: { flexGrow: 1, flexShrink: 1 }, list: { flexGrow: 1, gap: 4, paddingBottom: 12 },
  row: { minHeight: 66, borderRadius: 22, paddingLeft: 12, paddingRight: 6, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 14 },
  copy: { flex: 1, minWidth: 0 },
  name: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
  handle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  // SelectTick draws itself 9pt in from the top right, so a 40pt box centers it on the ring.
  tick: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  tickRing: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#DEDEDB' },
  middle: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 32, paddingVertical: 28 },
  emptyMark: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center' },
  doneWrap: { marginTop: 'auto' },
  done: { minHeight: 56, borderRadius: 24, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
