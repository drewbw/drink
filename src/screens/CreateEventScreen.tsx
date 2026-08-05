import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createEvent, EVENT_TYPES, ROLE_LABELS, type DraftPerson, type EventRole, type EventType } from '../lib/events';
import { getFriends, type FriendProfile } from '../lib/friends';
import { requestBartender } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateEvent'>;
type Schedule = 'tonight' | 'tomorrow' | 'weekend';

const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
const SCHEDULES: Array<{ value: Schedule; label: string }> = [
  { value: 'tonight', label: 'Tonight' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'weekend', label: 'This weekend' },
];

function scheduleDate(schedule: Schedule) {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  if (schedule === 'tomorrow') date.setDate(date.getDate() + 1);
  if (schedule === 'weekend') date.setDate(date.getDate() + ((6 - date.getDay() + 7) % 7 || 7));
  date.setHours(schedule === 'tonight' ? 19 : 18);
  return date.toISOString();
}

export function CreateEventScreen({ navigation }: Props) {
  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<EventType | null>(null);
  const [schedule, setSchedule] = useState<Schedule>('tonight');
  const [ownRole, setOwnRole] = useState<EventRole>('host');
  const [people, setPeople] = useState<DraftPerson[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [pickerRole, setPickerRole] = useState<EventRole | null>(null);
  const [actionRole, setActionRole] = useState<EventRole | null>(null);
  const [inviteRoleAfterCreate, setInviteRoleAfterCreate] = useState<EventRole | null>(null);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [saving, setSaving] = useState(false);

  const openFriendPicker = async (role: EventRole) => {
    setPickerRole(role);
    setLoadingFriends(true);
    try {
      setFriends(await getFriends());
    } catch {
      Alert.alert('Could not load friends', 'Check your connection and try again.');
    } finally {
      setLoadingFriends(false);
    }
  };

  const toggleFriend = (friend: FriendProfile) => {
    if (!pickerRole) return;
    setPeople((current) => {
      const existing = current.find((person) => person.role === pickerRole && person.userId === friend.profile_id);
      if (existing) return current.filter((person) => person.id !== existing.id);
      return [...current, {
        id: `${pickerRole}-${friend.profile_id}`,
        name: friend.display_name,
        handle: friend.handle,
        role: pickerRole,
        userId: friend.profile_id,
      }];
    });
    void Haptics.selectionAsync();
  };

  const submit = async () => {
    setSaving(true);
    try {
      const event = await createEvent({
        title,
        eventType,
        startsAt: scheduleDate(schedule),
        ownRole,
        people: people.filter((person) => person.role !== 'bartender'),
      });
      const bartenderResults = await Promise.allSettled(
        people.filter((person) => person.role === 'bartender' && person.handle)
          .map((person) => requestBartender(event.id, person.handle!)),
      );
      const failed = bartenderResults.filter((result) => result.status === 'rejected').length;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.replace('EventDetails', { eventId: event.id, showInviteRole: inviteRoleAfterCreate ?? undefined });
      if (failed) Alert.alert('Event created', `${failed} bartender invitation${failed === 1 ? '' : 's'} could not be sent.`);
    } catch {
      Alert.alert('Could not create event', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <RoleFriendPicker
        friends={friends}
        loading={loadingFriends}
        onClose={() => setPickerRole(null)}
        onToggle={toggleFriend}
        role={pickerRole}
        selectedIds={new Set(people.filter((person) => person.role === pickerRole).map((person) => person.userId))}
      />
      <RoleActionSheet
        onClose={() => setActionRole(null)}
        onFriends={() => {
          if (!actionRole) return;
          const role = actionRole;
          setActionRole(null);
          void openFriendPicker(role);
        }}
        onQr={() => {
          if (!actionRole) return;
          setInviteRoleAfterCreate(actionRole);
          setActionRole(null);
          void Haptics.selectionAsync();
          Alert.alert(`${ROLE_LABELS[actionRole].singular} QR ready`, 'Create the event and its role QR will open immediately.');
        }}
        role={actionRole}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.header}>
          <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => navigation.goBack()} style={styles.headerButton}>
            <Ionicons color={colors.ink} name="arrow-back" size={21} />
          </Pressable>
          <Text style={styles.wordmark}>NEW EVENT</Text>
          <View style={styles.headerButton} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.eyebrow}>THE OCCASION</Text>
          <Text accessibilityRole="header" style={styles.title}>Make it yours.</Text>
          <Text style={styles.optional}>Everything below is optional. DRINK will choose clean defaults.</Text>

          <Text style={styles.label}>EVENT NAME</Text>
          <TextInput maxLength={80} onChangeText={setTitle} placeholder="Untitled event" placeholderTextColor={colors.faint} style={styles.titleInput} value={title} />

          <Text style={styles.label}>EVENT TYPE</Text>
          <View style={styles.typeGrid}>
            {EVENT_TYPES.map((type) => {
              const selected = eventType === type.value;
              return (
                <Pressable accessibilityRole="radio" accessibilityState={{ selected }} key={type.value} onPress={() => setEventType(selected ? null : type.value)} style={[styles.typeButton, selected && styles.typeButtonSelected]}>
                  <Ionicons color={selected ? colors.inverse : colors.ink} name={type.icon as keyof typeof Ionicons.glyphMap} size={18} />
                  <Text style={[styles.typeText, selected && styles.typeTextSelected]}>{type.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>WHEN</Text>
          <View style={styles.chipRow}>{SCHEDULES.map((option) => <ChoiceChip key={option.value} label={option.label} onPress={() => setSchedule(option.value)} selected={schedule === option.value} />)}</View>

          <Text style={styles.label}>YOUR ROLE</Text>
          <View style={styles.chipRow}>{ROLES.map((role) => <ChoiceChip key={role} label={ROLE_LABELS[role].singular} onPress={() => setOwnRole(role)} selected={ownRole === role} />)}</View>

          <View style={styles.peopleHeading}>
            <View><Text style={styles.label}>YOUR PEOPLE</Text><Text style={styles.peopleHint}>Choose friends now, or add everyone later.</Text></View>
            <Text style={styles.peopleCount}>{people.length}</Text>
          </View>

          {ROLES.map((role) => (
            <RolePeople
              key={role}
              onAdd={() => setActionRole(role)}
              onRemove={(id) => setPeople((current) => current.filter((person) => person.id !== id))}
              people={people.filter((person) => person.role === role)}
              role={role}
            />
          ))}

          {inviteRoleAfterCreate ? <View style={styles.qrReady}><Ionicons color={colors.ink} name="qr-code-outline" size={16} /><Text style={styles.qrReadyText}>{ROLE_LABELS[inviteRoleAfterCreate].singular} QR will open after creation</Text><Pressable onPress={() => setInviteRoleAfterCreate(null)}><Ionicons color={colors.muted} name="close" size={16} /></Pressable></View> : null}

          <Pressable disabled={saving} onPress={() => void submit()} style={[styles.createButton, saving && styles.pressed]}>
            <Text style={styles.createText}>{saving ? 'Creating event' : 'Create event'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <Ionicons color={colors.inverse} name="arrow-forward" size={20} />}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ChoiceChip({ label, onPress, selected }: { label: string; onPress: () => void; selected: boolean }) {
  return <Pressable onPress={onPress} style={[styles.choiceChip, selected && styles.choiceChipSelected]}><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text></Pressable>;
}

function RolePeople({ onAdd, onRemove, people, role }: { onAdd: () => void; onRemove: (id: string) => void; people: DraftPerson[]; role: EventRole }) {
  return (
    <View style={styles.roleBlock}>
      <View style={styles.roleHeader}>
        <View><Text style={styles.roleTitle}>{ROLE_LABELS[role].plural}</Text><Text style={styles.roleCaption}>{role === 'bartender' ? 'Friends receive an approval request.' : 'Selected friends can open the event anytime.'}</Text></View>
        <Pressable accessibilityLabel={`Add ${ROLE_LABELS[role].plural.toLowerCase()}`} onPress={onAdd} style={styles.plusButton}><Ionicons color={colors.inverse} name="add" size={20} /><Ionicons color="#A9AAA5" name="qr-code-outline" size={9} style={styles.plusQr} /></Pressable>
      </View>
      {people.length ? <View style={styles.selectedList}>{people.map((person) => <Pressable key={person.id} onPress={() => onRemove(person.id)} style={styles.personChip}><Text style={styles.personChipText}>{person.name}</Text><Ionicons color={colors.muted} name="close" size={14} /></Pressable>)}</View> : null}
    </View>
  );
}

function RoleActionSheet({ onClose, onFriends, onQr, role }: { onClose: () => void; onFriends: () => void; onQr: () => void; role: EventRole | null }) {
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><Pressable onPress={onClose} style={styles.actionBackdrop}><Pressable style={styles.actionSheet}>
    <Text style={styles.actionKicker}>ADD {role ? ROLE_LABELS[role].singular.toUpperCase() : ''}</Text><Text style={styles.actionTitle}>Choose how.</Text>
    <Pressable onPress={onFriends} style={styles.actionRow}><View style={styles.actionIcon}><Ionicons color={colors.inverse} name="people-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Select friends</Text><Text style={styles.actionRowCaption}>Choose from your friends list</Text></View><Ionicons color={colors.ink} name="chevron-forward" size={17} /></Pressable>
    <Pressable onPress={onQr} style={styles.actionRow}><View style={styles.actionIcon}><Ionicons color={colors.inverse} name="qr-code-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Role QR code</Text><Text style={styles.actionRowCaption}>Scanning joins directly as {role}</Text></View><Ionicons color={colors.ink} name="chevron-forward" size={17} /></Pressable>
  </Pressable></Pressable></Modal>;
}

function RoleFriendPicker({ friends, loading, onClose, onToggle, role, selectedIds }: {
  friends: FriendProfile[];
  loading: boolean;
  onClose: () => void;
  onToggle: (friend: FriendProfile) => void;
  role: EventRole | null;
  selectedIds: Set<string | undefined>;
}) {
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(role)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.pickerSheet}>
          <View style={styles.pickerHeader}>
            <View><Text style={styles.pickerEyebrow}>SELECT FRIENDS</Text><Text style={styles.pickerTitle}>{role ? ROLE_LABELS[role].plural : ''}</Text></View>
            <Pressable accessibilityLabel="Close friend picker" onPress={onClose} style={styles.pickerClose}><Ionicons color={colors.ink} name="close" size={20} /></Pressable>
          </View>
          {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : (
            <ScrollView contentContainerStyle={styles.friendList}>
              {friends.length ? friends.map((friend) => {
                const selected = selectedIds.has(friend.profile_id);
                return (
                  <Pressable key={friend.profile_id} onPress={() => onToggle(friend)} style={styles.friendRow}>
                    <View style={styles.friendAvatar}>{friend.avatar_url ? <Image source={{ uri: friend.avatar_url }} style={styles.friendImage} /> : <Text style={styles.friendInitial}>{friend.display_name.charAt(0).toUpperCase()}</Text>}</View>
                    <View style={styles.friendCopy}><Text style={styles.friendName}>{friend.display_name}</Text><Text style={styles.friendHandle}>@{friend.handle}</Text></View>
                    <View style={[styles.selectCircle, selected && styles.selectCircleSelected]}>{selected ? <Ionicons color={colors.inverse} name="checkmark" size={16} /> : null}</View>
                  </Pressable>
                );
              }) : <Text style={styles.emptyFriends}>No friends yet. Add friends from your profile, then they will appear here.</Text>}
            </ScrollView>
          )}
          <Pressable onPress={onClose} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 },
  content: { paddingHorizontal: 24, paddingBottom: 40 },
  eyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.5, marginTop: 20 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, letterSpacing: -1.8, marginTop: 12 },
  optional: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8, marginBottom: 12 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 10, marginTop: 22 },
  titleInput: { minHeight: 58, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 18, paddingVertical: 12 },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeButton: { width: '31.5%', minHeight: 70, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 7 },
  typeButtonSelected: { backgroundColor: colors.ink }, typeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 }, typeTextSelected: { color: colors.inverse },
  chipRow: { flexDirection: 'row', gap: 8 }, choiceChip: { flex: 1, minHeight: 44, borderRadius: 15, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  choiceChipSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, choiceText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 }, choiceTextSelected: { color: colors.inverse },
  peopleHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }, peopleHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10 }, peopleCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  roleBlock: { backgroundColor: colors.surface, borderRadius: 22, padding: 16, marginTop: 10 }, roleHeader: { flexDirection: 'row', alignItems: 'center' }, roleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, roleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, maxWidth: 245 },
  plusButton: { marginLeft: 'auto', width: 40, height: 40, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, plusQr: { position: 'absolute', right: 5, bottom: 5 }, selectedList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 13 },
  personChip: { backgroundColor: colors.canvas, paddingHorizontal: 11, height: 34, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, personChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  createButton: { height: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26 }, createText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, pressed: { opacity: 0.62 },
  qrReady: { minHeight: 46, borderRadius: 16, marginTop: 10, paddingHorizontal: 13, backgroundColor: '#E9FFD0', flexDirection: 'row', alignItems: 'center', gap: 9 }, qrReadyText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9 },
  actionBackdrop: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#00000066' }, actionSheet: { borderRadius: 28, padding: 22, backgroundColor: colors.canvas }, actionKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 }, actionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, letterSpacing: -1.2, marginTop: 6, marginBottom: 15 }, actionRow: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', marginTop: 8 }, actionIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, actionCopy: { flex: 1, marginLeft: 12 }, actionRowTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, actionRowCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  modalBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }, pickerSheet: { maxHeight: '78%', minHeight: 420, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pickerEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 }, pickerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, letterSpacing: -1.2, marginTop: 4 }, pickerClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
