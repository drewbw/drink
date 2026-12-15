import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { IconButton, WiggleIcon } from './Motion';
import { MotionSurface } from './MotionSurface';
import { ProfileAvatar } from './ProfileAvatar';
import { SmoothModal as Modal } from './SmoothModal';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import type { FriendProfile } from '../lib/friends';
import { colors, fonts } from '../theme';

/** A bottom sheet listing your friends with a tick each: used to pick people for a role when creating an event, and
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
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}>
      <View style={styles.modalBackdrop}>
        <MotionSurface style={styles.pickerSheet}>
          <View style={styles.pickerHeader}>
            <View><Text style={styles.pickerEyebrow}>SELECT FRIENDS</Text><Text style={styles.pickerTitle}>{role ? ROLE_LABELS[role].plural : ''}</Text></View>
            <IconButton accessibilityLabel="Close friend picker" color={colors.ink} name="close" onPress={onClose} size={20} style={styles.pickerClose} />
          </View>
          {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.friendList}>
              {friends.length ? friends.map((friend) => {
                const selected = selectedIds.has(friend.profile_id);
                return (
                  <Pressable key={friend.profile_id} onPress={() => onToggle(friend)} style={styles.friendRow}>
                    <View style={styles.friendAvatar}><ProfileAvatar name={friend.display_name} uri={friend.avatar_url} size={36} /></View>
                    <View style={styles.friendCopy}><Text style={styles.friendName}>{friend.display_name}</Text><Text style={styles.friendHandle}>@{friend.handle}</Text></View>
                    <View style={[styles.selectCircle, selected && styles.selectCircleSelected]}>{selected ? <WiggleIcon color={colors.inverse} name="checkmark" size={16} /> : null}</View>
                  </Pressable>
                );
              }) : <Text style={styles.emptyFriends}>{emptyText ?? 'No friends yet. Add friends from your profile, then they will appear here.'}</Text>}
            </ScrollView>
          )}
          <Pressable onPress={onClose} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
        </MotionSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }, pickerSheet: { maxHeight: '78%', minHeight: 420, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pickerEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 }, pickerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 42, letterSpacing: -1.2, marginTop: 4 }, pickerClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { minHeight: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
