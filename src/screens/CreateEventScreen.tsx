import { useEffect, useState } from 'react';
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
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { createEvent, EVENT_TYPES, ROLE_LABELS, type DraftPerson, type EventRole, type EventType } from '../lib/events';
import { getFriends, type FriendProfile } from '../lib/friends';
import { copyInviteLink, createInviteUrl, getEventInvites, requestBartender } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateEvent'>;
type Schedule = 'now' | 'tonight' | 'tomorrow' | 'weekend';

const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
const SCHEDULES: Array<{ value: Schedule; label: string; caption: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'tonight', label: 'Tonight', caption: '7:00 PM', icon: 'moon-outline' },
  { value: 'tomorrow', label: 'Tomorrow', caption: '6:00 PM', icon: 'sunny-outline' },
  { value: 'weekend', label: 'Weekend', caption: 'Saturday', icon: 'calendar-outline' },
];
const ROLE_OPTIONS: Array<{ value: EventRole; caption: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'host', caption: 'Run the room', icon: 'sparkles-outline' },
  { value: 'bartender', caption: 'Own the bar', icon: 'wine-outline' },
  { value: 'guest', caption: 'Enjoy the night', icon: 'happy-outline' },
];

function scheduleDate(schedule: Schedule) {
  if (schedule === 'now') return new Date().toISOString();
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
  const [schedule, setSchedule] = useState<Schedule>('now');
  const [scheduling, setScheduling] = useState(false);
  const [ownRole, setOwnRole] = useState<EventRole>('host');
  const [people, setPeople] = useState<DraftPerson[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [pickerRole, setPickerRole] = useState<EventRole | null>(null);
  const [actionRole, setActionRole] = useState<EventRole | null>(null);
  const [instantQr, setInstantQr] = useState<{ eventId: string; eventTitle: string; role: EventRole; url: string } | null>(null);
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

  const createNow = async () => {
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
    return { event, failed: bartenderResults.filter((result) => result.status === 'rejected').length };
  };

  const submit = async () => {
    setSaving(true);
    try {
      const { event, failed } = await createNow();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.replace('EventDetails', { eventId: event.id });
      if (failed) Alert.alert('Event created', `${failed} bartender invitation${failed === 1 ? '' : 's'} could not be sent.`);
    } catch {
      Alert.alert('Could not create event', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const showQrNow = async (role: EventRole) => {
    if (saving) return;
    setActionRole(null);
    setSaving(true);
    let createdEventId: string | null = null;
    try {
      const { event, failed } = await createNow();
      createdEventId = event.id;
      const invites = await getEventInvites(event.id);
      const invite = invites.find((item) => item.role === role);
      if (!invite) throw new Error('Role invite unavailable.');
      setInstantQr({ eventId: event.id, eventTitle: event.title, role, url: createInviteUrl(invite.token, role) });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (failed) Alert.alert('Event created', `${failed} bartender invitation${failed === 1 ? '' : 's'} could not be sent.`);
    } catch {
      if (createdEventId) navigation.replace('EventDetails', { eventId: createdEventId, showInviteRole: role });
      else Alert.alert('Could not create QR', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <InstantInviteSheet invite={instantQr} onClose={() => {
        if (!instantQr) return;
        const eventId = instantQr.eventId;
        setInstantQr(null);
        navigation.replace('EventDetails', { eventId });
      }} />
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
        onQr={() => { if (actionRole) void showQrNow(actionRole); }}
        role={actionRole}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Entrance delay={25}><View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
          <Text style={styles.wordmark}>NEW EVENT</Text>
          <View style={styles.headerButton} />
        </View></Entrance>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Entrance delay={60}><Text style={styles.eyebrow}>THE OCCASION</Text><Text accessibilityRole="header" style={styles.title}>Make it yours.</Text><Text style={styles.optional}>Everything below is optional. DRINK will choose clean defaults.</Text></Entrance>

          <Entrance delay={105}><Text style={styles.label}>EVENT NAME</Text><TextInput maxLength={80} onChangeText={setTitle} placeholder="Untitled event" placeholderTextColor={colors.faint} style={styles.titleInput} value={title} /></Entrance>

          <Entrance delay={145}><Text style={styles.label}>EVENT TYPE</Text><View style={styles.typeGrid}>
            {EVENT_TYPES.map((type) => {
              const selected = eventType === type.value;
              return (
                <SpringPressable accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={styles.typeContainer} key={type.value} onPress={() => { void Haptics.selectionAsync(); setEventType(selected ? null : type.value); }} style={[styles.typeButton, selected && styles.typeButtonSelected]}>
                  <WiggleIcon color={selected ? colors.inverse : colors.ink} name={type.icon as keyof typeof Ionicons.glyphMap} size={18} />
                  <Text style={[styles.typeText, selected && styles.typeTextSelected]}>{type.label}</Text>
                </SpringPressable>
              );
            })}
          </View></Entrance>

          <Entrance delay={190}>
            <View style={styles.selectionHead}><Text style={styles.label}>WHEN</Text><Text style={styles.selectionHint}>{schedule === 'now' ? 'Starts the moment you create it' : 'Scheduled'}</Text></View>
            {schedule === 'now' && !scheduling ? <SpringPressable onPress={() => { void Haptics.selectionAsync(); setScheduling(true); }} style={styles.scheduleToggle}>
              <View style={styles.nowMark}><WiggleIcon color={colors.inverse} name="flash" size={17} /></View>
              <View style={styles.scheduleCopy}><Text style={styles.scheduleTitle}>Starting now</Text><Text style={styles.scheduleCaption}>Doors open as soon as you hit create</Text></View>
              <Text style={styles.scheduleLink}>Schedule</Text>
            </SpringPressable> : <>
              <View style={styles.choiceGrid}>{SCHEDULES.map((option) => <ChoiceCard caption={option.caption} icon={option.icon} key={option.value} label={option.label} onPress={() => setSchedule(option.value)} selected={schedule === option.value} />)}</View>
              <WigglePressable onPress={() => { void Haptics.selectionAsync(); setSchedule('now'); setScheduling(false); }} style={styles.scheduleBack}><WiggleIcon color={colors.muted} name="flash-outline" size={14} /><Text style={styles.scheduleBackText}>Start it now instead</Text></WigglePressable>
            </>}
          </Entrance>

          <Entrance delay={235}><View style={styles.selectionHead}><Text style={styles.label}>YOUR ROLE</Text><Text style={styles.selectionHint}>How you show up</Text></View><View style={styles.choiceGrid}>{ROLE_OPTIONS.map((role) => <ChoiceCard caption={role.caption} icon={role.icon} key={role.value} label={ROLE_LABELS[role.value].singular} onPress={() => setOwnRole(role.value)} selected={ownRole === role.value} />)}</View></Entrance>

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

          <SpringPressable disabled={saving} onPress={() => void submit()} style={[styles.createButton, saving && styles.pressed]}>
            <Text style={styles.createText}>{saving ? 'Creating event' : 'Create event'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function InstantInviteSheet({ invite, onClose }: { invite: { eventId: string; eventTitle: string; role: EventRole; url: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1900);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (url: string) => {
    copyInviteLink(url);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
  };
  return <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(invite)}><View style={styles.modalBackdrop}><View style={styles.qrSheet}>
    <View style={styles.pickerHeader}><View><Text style={styles.pickerEyebrow}>{invite ? ROLE_LABELS[invite.role].singular.toUpperCase() : ''} INVITE</Text><Text style={styles.pickerTitle}>Scan to join.</Text></View><IconButton accessibilityLabel="Close QR" color={colors.ink} name="close" onPress={onClose} size={20} style={styles.pickerClose} /></View>
    {invite ? <><Text numberOfLines={1} style={styles.qrEventTitle}>{invite.eventTitle}</Text><View style={styles.qrCode}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={220} value={invite.url} /></View><Text style={styles.qrHint}>Joins immediately as {invite.role}. The link keeps working for as long as the event is running.</Text><View style={styles.qrActions}><SpringPressable containerStyle={styles.qrActionWrap} onPress={() => copy(invite.url)} style={styles.copyQr}><WiggleIcon color={colors.ink} name={copied ? 'checkmark' : 'link-outline'} size={17} /><Text style={styles.copyQrText}>{copied ? 'Copied' : 'Copy link'}</Text></SpringPressable><SpringPressable containerStyle={styles.qrActionWrap} onPress={() => void Share.share({ message: `Join ${invite.eventTitle} as ${invite.role}: ${invite.url}` })} style={styles.shareQr}><WiggleIcon color={colors.inverse} name="share-outline" size={17} /><Text style={styles.shareQrText}>Share</Text></SpringPressable></View><Pressable onPress={onClose} style={styles.openEvent}><Text style={styles.openEventText}>Open event</Text></Pressable></> : null}
  </View></View></Modal>;
}

function ChoiceCard({ caption, icon, label, onPress, selected }: { caption: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; selected: boolean }) {
  return <SpringPressable accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={styles.choiceContainer} onPress={() => { void Haptics.selectionAsync(); onPress(); }} scaleTo={.95} style={[styles.choiceCard, selected && styles.choiceCardSelected]}>
    <View style={[styles.choiceIcon, selected && styles.choiceIconSelected]}><WiggleIcon color={selected ? colors.ink : colors.inverse} name={icon} size={17} /></View>
    <Text numberOfLines={1} style={[styles.choiceTitle, selected && styles.choiceTitleSelected]}>{label}</Text>
    <Text numberOfLines={1} style={[styles.choiceCaption, selected && styles.choiceCaptionSelected]}>{caption}</Text>
    {selected ? <Entrance distance={5} duration={220} style={styles.choiceCheck}><WiggleIcon color={colors.ink} name="checkmark" size={11} /></Entrance> : null}
  </SpringPressable>;
}

function RolePeople({ onAdd, onRemove, people, role }: { onAdd: () => void; onRemove: (id: string) => void; people: DraftPerson[]; role: EventRole }) {
  return (
    <View style={styles.roleBlock}>
      <View style={styles.roleHeader}>
        <View><Text style={styles.roleTitle}>{ROLE_LABELS[role].plural}</Text><Text style={styles.roleCaption}>{role === 'bartender' ? 'Friends receive an approval request.' : 'Selected friends can open the event anytime.'}</Text></View>
        <WigglePressable accessibilityLabel={`Add ${ROLE_LABELS[role].plural.toLowerCase()}`} onPress={onAdd} style={styles.plusButton}><WiggleIcon color={colors.inverse} name="add" size={20} /><WiggleIcon color="#A9AAA5" name="qr-code-outline" size={9} style={styles.plusQr} /></WigglePressable>
      </View>
      {people.length ? <View style={styles.selectedList}>{people.map((person) => <WigglePressable key={person.id} onPress={() => onRemove(person.id)} style={styles.personChip}><Text style={styles.personChipText}>{person.name}</Text><WiggleIcon color={colors.muted} name="close" size={14} /></WigglePressable>)}</View> : null}
    </View>
  );
}

function RoleActionSheet({ onClose, onFriends, onQr, role }: { onClose: () => void; onFriends: () => void; onQr: () => void; role: EventRole | null }) {
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><Pressable onPress={onClose} style={styles.actionBackdrop}><Pressable style={styles.actionSheet}>
    <Text style={styles.actionKicker}>ADD {role ? ROLE_LABELS[role].singular.toUpperCase() : ''}</Text><Text style={styles.actionTitle}>Choose how.</Text>
    <WigglePressable onPress={onFriends} style={styles.actionRow}><View style={styles.actionIcon}><WiggleIcon color={colors.inverse} name="people-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Select friends</Text><Text style={styles.actionRowCaption}>Choose from your friends list</Text></View><WiggleIcon color={colors.ink} name="chevron-forward" size={17} /></WigglePressable>
    <WigglePressable onPress={onQr} style={styles.actionRow}><View style={styles.actionIcon}><WiggleIcon color={colors.inverse} name="qr-code-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Role QR code</Text><Text style={styles.actionRowCaption}>Scanning joins directly as {role}</Text></View><WiggleIcon color={colors.ink} name="chevron-forward" size={17} /></WigglePressable>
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
            <IconButton accessibilityLabel="Close friend picker" color={colors.ink} name="close" onPress={onClose} size={20} style={styles.pickerClose} />
          </View>
          {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : (
            <ScrollView contentContainerStyle={styles.friendList}>
              {friends.length ? friends.map((friend) => {
                const selected = selectedIds.has(friend.profile_id);
                return (
                  <Pressable key={friend.profile_id} onPress={() => onToggle(friend)} style={styles.friendRow}>
                    <View style={styles.friendAvatar}>{friend.avatar_url ? <Image source={{ uri: friend.avatar_url }} style={styles.friendImage} /> : <Text style={styles.friendInitial}>{friend.display_name.charAt(0).toUpperCase()}</Text>}</View>
                    <View style={styles.friendCopy}><Text style={styles.friendName}>{friend.display_name}</Text><Text style={styles.friendHandle}>@{friend.handle}</Text></View>
                    <View style={[styles.selectCircle, selected && styles.selectCircleSelected]}>{selected ? <WiggleIcon color={colors.inverse} name="checkmark" size={16} /> : null}</View>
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
  typeContainer: { width: '31.5%' },
  typeButton: { minHeight: 70, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 7 },
  typeButtonSelected: { backgroundColor: colors.ink }, typeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 }, typeTextSelected: { color: colors.inverse },
  selectionHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  selectionHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 8, marginBottom: 10 },
  choiceGrid: { flexDirection: 'row', gap: 8 },
  scheduleToggle: { minHeight: 76, borderRadius: 22, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  nowMark: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  scheduleCopy: { flex: 1, marginLeft: 13, marginRight: 10 },
  scheduleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  scheduleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  scheduleLink: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, textDecorationLine: 'underline' },
  scheduleBack: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 4 },
  scheduleBackText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 },
  choiceContainer: { flex: 1 },
  choiceCard: { minHeight: 116, borderRadius: 22, backgroundColor: colors.surface, padding: 12, justifyContent: 'flex-end', overflow: 'hidden' },
  choiceCardSelected: { backgroundColor: colors.ink },
  choiceIcon: { position: 'absolute', left: 12, top: 12, width: 34, height: 34, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  choiceIconSelected: { backgroundColor: colors.inverse },
  choiceTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  choiceTitleSelected: { color: colors.inverse },
  choiceCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 3 },
  choiceCaptionSelected: { color: '#A9AAA5' },
  choiceCheck: { position: 'absolute', right: 11, top: 11, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  peopleHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }, peopleHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10 }, peopleCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  roleBlock: { backgroundColor: colors.surface, borderRadius: 22, padding: 16, marginTop: 10 }, roleHeader: { flexDirection: 'row', alignItems: 'center' }, roleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, roleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, maxWidth: 245 },
  plusButton: { marginLeft: 'auto', width: 40, height: 40, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, plusQr: { position: 'absolute', right: 5, bottom: 5 }, selectedList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 13 },
  personChip: { backgroundColor: colors.canvas, paddingHorizontal: 11, height: 34, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, personChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  createButton: { height: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26 }, createText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, pressed: { opacity: 0.62 },
  qrSheet: { minHeight: 590, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 }, qrEventTitle: { color: colors.muted, fontFamily: fonts.medium, fontSize: 10, textAlign: 'center', marginTop: 24 }, qrCode: { alignSelf: 'center', borderRadius: 22, overflow: 'hidden', marginTop: 14 }, qrHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, lineHeight: 15, textAlign: 'center', marginTop: 13, paddingHorizontal: 12 }, qrActions: { flexDirection: 'row', gap: 9, marginTop: 20 }, qrActionWrap: { flex: 1 }, copyQr: { height: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, copyQrText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 }, shareQr: { height: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, shareQrText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 }, openEvent: { height: 45, alignItems: 'center', justifyContent: 'center' }, openEventText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  actionBackdrop: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#00000066' }, actionSheet: { borderRadius: 28, padding: 22, backgroundColor: colors.canvas }, actionKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 }, actionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, letterSpacing: -1.2, marginTop: 6, marginBottom: 15 }, actionRow: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', marginTop: 8 }, actionIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, actionCopy: { flex: 1, marginLeft: 12 }, actionRowTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, actionRowCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  modalBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }, pickerSheet: { maxHeight: '78%', minHeight: 420, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pickerEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 }, pickerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, letterSpacing: -1.2, marginTop: 4 }, pickerClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
