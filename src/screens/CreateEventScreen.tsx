import { useRef, useState } from 'react';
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

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { createEvent, EVENT_TYPES, ROLE_LABELS, type DraftPerson, type EventRole, type EventType } from '../lib/events';
import { getFriends, type FriendProfile } from '../lib/friends';
import { requestBartender } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { getPreferences } from '../lib/preferences';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateEvent'>;
type Schedule = 'now' | 'tonight' | 'custom';

const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
/** Three ways to answer "when": right now, later tonight, or pick a day. */
const SCHEDULES: Array<{ value: Schedule; label: string; caption: string }> = [
  { value: 'now', label: 'Now', caption: 'Start live' },
  { value: 'tonight', label: 'Tonight', caption: '7:00 PM' },
  { value: 'custom', label: 'Schedule', caption: 'Pick date + time' },
];
const ROLE_OPTIONS: Array<{ value: EventRole; caption: string }> = [
  { value: 'host', caption: 'Manage event' },
  { value: 'bartender', caption: 'Serve drinks' },
  { value: 'guest', caption: 'Attend event' },
];
const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' });
const MONTH_FORMATTER = new Intl.DateTimeFormat('en-NZ', { month: 'long', year: 'numeric' });
const DAY_LABEL_FORMATTER = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
const TIME_FORMATTER = new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit' });

export function scheduleDate(schedule: Schedule, selectedDate: Date) {
  if (schedule === 'now') return new Date().toISOString();
  return selectedDate.toISOString();
}

function tomorrowAtSix() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(18, 0, 0, 0);
  return date;
}

function nextTonight() {
  const date = new Date();
  date.setHours(19, 0, 0, 0);
  if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
  return date;
}

function shortDate(date: Date) {
  return SHORT_DATE_FORMATTER.format(date);
}

export function CreateEventScreen({ navigation }: Props) {
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>(() => getPreferences().private_events ? 'private' : 'public');
  const [eventType, setEventType] = useState<EventType | null>(null);
  const [schedule, setSchedule] = useState<Schedule>('now');
  const [selectedDate, setSelectedDate] = useState(tomorrowAtSix);
  const [ownRole, setOwnRole] = useState<EventRole>('host');
  const [people, setPeople] = useState<DraftPerson[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [pickerRole, setPickerRole] = useState<EventRole | null>(null);
  const [actionRole, setActionRole] = useState<EventRole | null>(null);
  const [qrPreviewRole, setQrPreviewRole] = useState<EventRole | null>(null);
  const [pendingQrRole, setPendingQrRole] = useState<EventRole | null>(null);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);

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
      return [...current.filter((person) => person.userId !== friend.profile_id), {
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
        visibility,
        eventType,
        startsAt: scheduleDate(schedule, selectedDate),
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
    if (submitting.current) return;
    if (schedule !== 'now' && selectedDate.getTime() <= Date.now()) {
      Alert.alert('Choose a future time', 'Scheduled events need to start after the current time.');
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      const { event, failed } = await createNow();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.replace('EventDetails', { eventId: event.id, showInviteRole: pendingQrRole ?? undefined });
      if (failed) Alert.alert('Event created', `${failed} bartender invitation${failed === 1 ? '' : 's'} could not be sent.`);
    } catch {
      Alert.alert('Could not create event', 'Check your connection and try again.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <PendingInviteSheet
        onClose={() => setQrPreviewRole(null)}
        onQueue={() => {
          setPendingQrRole(qrPreviewRole);
          setQrPreviewRole(null);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
        role={qrPreviewRole}
      />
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
          setQrPreviewRole(actionRole);
          setActionRole(null);
        }}
        role={actionRole}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Entrance delay={25}><View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
          <Text style={styles.wordmark}>NEW EVENT</Text>
          <View style={styles.headerButton} />
        </View></Entrance>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Entrance delay={60}><Text style={styles.eyebrow}>THE OCCASION</Text><Text accessibilityRole="header" style={styles.title}>Make it yours.</Text></Entrance>

          <Entrance delay={105}><Text style={styles.label}>EVENT NAME</Text><TextInput maxLength={80} onChangeText={setTitle} placeholder="Untitled event" placeholderTextColor={colors.faint} style={styles.titleInput} value={title} /></Entrance>
          <SpringPressable accessibilityLabel="Change event visibility" onPress={() => setVisibility((value) => value === 'private' ? 'public' : 'private')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 20 }}><WiggleIcon name={visibility === 'private' ? 'lock-closed-outline' : 'globe-outline'} color={colors.ink} size={20} /><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>{visibility === 'private' ? 'Private event' : 'Public event'}</Text></SpringPressable>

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
            <Text style={styles.label}>WHEN</Text>
            <View style={styles.choiceGrid}>{SCHEDULES.map((option) => {
              const on = schedule === option.value;
              return <ChoiceCard
                caption={on && option.value !== 'now' ? `${option.value === 'custom' ? `${shortDate(selectedDate)} · ` : ''}${TIME_FORMATTER.format(selectedDate)}` : option.caption}
                key={option.value}
                label={option.label}
                onPress={() => {
                  setSchedule(option.value);
                  if (option.value === 'tonight') setSelectedDate(nextTonight());
                  if (option.value === 'custom' && selectedDate.getTime() <= Date.now()) setSelectedDate(tomorrowAtSix());
                }}
                selected={on}
              />;
            })}</View>
            {schedule === 'custom' ? <MiniCalendar onSelect={setSelectedDate} selected={selectedDate} /> : null}
            {schedule !== 'now' ? <TimePicker onChange={setSelectedDate} selected={selectedDate} /> : null}
          </Entrance>

          <Entrance delay={235}><Text style={styles.label}>YOUR ROLE</Text><View style={styles.choiceGrid}>{ROLE_OPTIONS.map((role) => <ChoiceCard caption={role.caption} key={role.value} label={ROLE_LABELS[role.value].singular} onPress={() => setOwnRole(role.value)} selected={ownRole === role.value} />)}</View></Entrance>

          <View style={styles.peopleHeading}>
            <Text style={styles.label}>YOUR PEOPLE</Text>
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
            <Text style={styles.createText}>{saving ? 'Creating event' : pendingQrRole ? `Create + open ${pendingQrRole} QR` : 'Create event'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PendingInviteSheet({ onClose, onQueue, role }: { onClose: () => void; onQueue: () => void; role: EventRole | null }) {
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={styles.modalBackdrop}><View style={styles.pendingQrSheet}>
    <View style={styles.pickerHeader}><View><Text style={styles.pickerEyebrow}>{role ? ROLE_LABELS[role].singular.toUpperCase() : ''} INVITE</Text><Text style={styles.pickerTitle}>Create first.</Text></View><IconButton accessibilityLabel="Close QR setup" color={colors.ink} name="close" onPress={onClose} size={20} style={styles.pickerClose} /></View>
    <View style={styles.pendingQrMark}><WiggleIcon color={colors.inverse} name="qr-code-outline" size={34} /></View>
    <Text style={styles.pendingQrCopy}>The invite becomes active only after you press Create event.</Text>
    <SpringPressable onPress={onQueue} style={styles.pendingQrButton}><Text style={styles.pendingQrButtonText}>Open QR after creating</Text><WiggleIcon color={colors.inverse} name="arrow-forward" size={18} /></SpringPressable>
  </View></View></Modal>;
}

function ChoiceCard({ caption, label, onPress, selected }: { caption: string; label: string; onPress: () => void; selected: boolean }) {
  return <SpringPressable accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={styles.choiceContainer} onPress={() => { void Haptics.selectionAsync(); onPress(); }} scaleTo={.95} style={[styles.choiceCard, selected && styles.choiceCardSelected]}>
    <View style={styles.choiceCopy}>
      <Text numberOfLines={1} style={[styles.choiceTitle, selected && styles.choiceTitleSelected]}>{label}</Text>
      <Text numberOfLines={1} style={[styles.choiceCaption, selected && styles.choiceCaptionSelected]}>{caption}</Text>
    </View>
    <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioCore} /> : null}</View>
  </SpringPressable>;
}

function MiniCalendar({ onSelect, selected }: { onSelect: (date: Date) => void; selected: Date }) {
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const firstDay = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, index) => {
    const day = index - firstDay + 1;
    return day > 0 && day <= daysInMonth ? day : null;
  });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const canGoBack = month.getTime() > monthStart.getTime();

  const moveMonth = (amount: number) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));

  return <View style={styles.calendar}>
    <View style={styles.calendarHead}>
      <Text style={styles.calendarMonth}>{MONTH_FORMATTER.format(month)}</Text>
      <View style={styles.calendarNav}>
        <IconButton accessibilityLabel="Previous month" color={canGoBack ? colors.ink : colors.faint} name="chevron-back" onPress={() => { if (canGoBack) moveMonth(-1); }} size={17} style={styles.calendarNavButton} />
        <IconButton accessibilityLabel="Next month" color={colors.ink} name="chevron-forward" onPress={() => moveMonth(1)} size={17} style={styles.calendarNavButton} />
      </View>
    </View>
    <View style={styles.weekdays}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>)}</View>
    <View style={styles.calendarGrid}>{cells.map((day, index) => {
      if (!day) return <View key={`empty-${index}`} style={styles.dayCell} />;
      const date = new Date(month.getFullYear(), month.getMonth(), day, selected.getHours(), selected.getMinutes(), 0, 0);
      const disabled = date.getTime() < today.getTime();
      const active = selected.getFullYear() === date.getFullYear() && selected.getMonth() === date.getMonth() && selected.getDate() === day;
      return <Pressable
        accessibilityLabel={DAY_LABEL_FORMATTER.format(date)}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: active }}
        disabled={disabled}
        key={date.toISOString()}
        onPress={() => { void Haptics.selectionAsync(); onSelect(date); }}
        style={styles.dayCell}
      ><View style={[styles.day, active && styles.dayActive]}><Text style={[styles.dayText, disabled && styles.dayDisabled, active && styles.dayTextActive]}>{day}</Text></View></Pressable>;
    })}</View>
  </View>;
}

function TimePicker({ onChange, selected }: { onChange: (date: Date) => void; selected: Date }) {
  const hour24 = selected.getHours();
  const hour12 = hour24 % 12 || 12;
  const period: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM';
  const setTime = (nextHour = hour12, nextMinute = selected.getMinutes(), nextPeriod = period) => {
    const date = new Date(selected);
    date.setHours((nextHour % 12) + (nextPeriod === 'PM' ? 12 : 0), nextMinute, 0, 0);
    onChange(date);
    void Haptics.selectionAsync();
  };
  return <View style={styles.timePicker}>
    <View style={styles.timeHead}><Text style={styles.timeLabel}>START TIME</Text><Text style={styles.timeValue}>{TIME_FORMATTER.format(selected)}</Text></View>
    <ScrollView contentContainerStyle={styles.timeTrack} horizontal showsHorizontalScrollIndicator={false}>
      {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: hour === hour12 }} key={hour} onPress={() => setTime(hour)} style={[styles.timeChip, hour === hour12 && styles.timeChipOn]}><Text style={[styles.timeChipText, hour === hour12 && styles.timeChipTextOn]}>{hour}</Text></Pressable>)}
    </ScrollView>
    <View style={styles.minuteRow}>
      <ScrollView contentContainerStyle={styles.minuteTrack} horizontal showsHorizontalScrollIndicator={false}>
        {Array.from({ length: 12 }, (_, index) => index * 5).map((minute) => <Pressable accessibilityLabel={`${minute} minutes`} accessibilityRole="radio" accessibilityState={{ selected: minute === selected.getMinutes() }} key={minute} onPress={() => setTime(hour12, minute)} style={[styles.minuteChip, minute === selected.getMinutes() && styles.timeChipOn]}><Text style={[styles.minuteText, minute === selected.getMinutes() && styles.timeChipTextOn]}>{String(minute).padStart(2, '0')}</Text></Pressable>)}
      </ScrollView>
      <View style={styles.periodPicker}>{(['AM', 'PM'] as const).map((value) => <Pressable key={value} onPress={() => setTime(hour12, selected.getMinutes(), value)} style={[styles.period, value === period && styles.periodOn]}><Text style={[styles.periodText, value === period && styles.periodTextOn]}>{value}</Text></Pressable>)}</View>
    </View>
  </View>;
}

function RolePeople({ onAdd, onRemove, people, role }: { onAdd: () => void; onRemove: (id: string) => void; people: DraftPerson[]; role: EventRole }) {
  return (
    <View style={styles.roleBlock}>
      <View style={styles.roleHeader}>
        <Text style={styles.roleTitle}>{ROLE_LABELS[role].plural}</Text>
        <WigglePressable accessibilityLabel={`Add ${ROLE_LABELS[role].plural.toLowerCase()}`} onPress={onAdd} style={styles.plusButton}><WiggleIcon color={colors.inverse} name="add" size={20} /></WigglePressable>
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
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 49, letterSpacing: -1.8, marginTop: 12 },
  optional: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8, marginBottom: 12 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 10, marginTop: 22 },
  titleInput: { minHeight: 58, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 18, paddingVertical: 12 },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeContainer: { width: '31.5%' },
  typeButton: { minHeight: 70, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 7 },
  typeButtonSelected: { backgroundColor: colors.ink }, typeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 }, typeTextSelected: { color: colors.inverse },
  choiceGrid: { flexDirection: 'row', gap: 8 },
  choiceContainer: { flex: 1 },
  choiceCard: { minHeight: 82, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 13, paddingVertical: 14, flexDirection: 'row', alignItems: 'center' },
  choiceCardSelected: { backgroundColor: colors.ink, borderColor: colors.ink },
  choiceCopy: { flex: 1, minWidth: 0 },
  choiceTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: -.15 },
  choiceTitleSelected: { color: colors.inverse },
  choiceCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 5 },
  choiceCaptionSelected: { color: colors.onInk },
  radio: { width: 15, height: 15, borderRadius: 8, borderWidth: 1, borderColor: colors.faint, marginLeft: 7, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: colors.inverse },
  radioCore: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.inverse },
  calendar: { borderRadius: 22, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingTop: 15, paddingBottom: 12, marginTop: 12 },
  calendarHead: { height: 34, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarMonth: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: -.2 },
  calendarNav: { flexDirection: 'row', gap: 5 },
  calendarNavButton: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  weekdays: { flexDirection: 'row', marginTop: 9, marginBottom: 3 },
  weekday: { width: '14.285%', color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, textAlign: 'center' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  timePicker: { borderRadius: 22, backgroundColor: colors.surface, paddingVertical: 16, marginTop: 12, overflow: 'hidden' },
  timeHead: { paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  timeLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 },
  timeValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16 },
  timeTrack: { paddingHorizontal: 13, gap: 7, paddingTop: 15 },
  timeChip: { width: 39, height: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  timeChipOn: { backgroundColor: colors.ink },
  timeChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  timeChipTextOn: { color: colors.inverse },
  minuteRow: { flexDirection: 'row', alignItems: 'center', marginTop: 9 },
  minuteTrack: { paddingLeft: 13, gap: 6, paddingRight: 10 },
  minuteChip: { width: 36, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  minuteText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 10 },
  periodPicker: { flexDirection: 'row', marginRight: 13, borderRadius: 11, padding: 3, backgroundColor: colors.canvas },
  period: { width: 38, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  periodOn: { backgroundColor: colors.ink },
  periodText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8 },
  periodTextOn: { color: colors.inverse },
  dayCell: { width: '14.285%', height: 38, alignItems: 'center', justifyContent: 'center' },
  day: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dayActive: { backgroundColor: colors.ink },
  dayText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  dayDisabled: { color: colors.line },
  dayTextActive: { color: colors.inverse, fontFamily: fonts.semibold },
  peopleHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }, peopleHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10 }, peopleCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  roleBlock: { backgroundColor: colors.surface, borderRadius: 22, padding: 16, marginTop: 10 }, roleHeader: { flexDirection: 'row', alignItems: 'center' }, roleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, roleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, maxWidth: 245 },
  plusButton: { marginLeft: 'auto', width: 40, height: 40, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, plusQr: { position: 'absolute', right: 5, bottom: 5 }, selectedList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 13 },
  personChip: { backgroundColor: colors.canvas, paddingHorizontal: 11, height: 34, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, personChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  createButton: { height: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26 }, createText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, pressed: { opacity: 0.62 },
  pendingQrSheet: { marginHorizontal: 2, borderRadius: 30, backgroundColor: colors.canvas, padding: 22 }, pendingQrMark: { width: 76, height: 76, borderRadius: 25, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginTop: 26 }, pendingQrCopy: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 19, textAlign: 'center', marginTop: 18, paddingHorizontal: 18 }, pendingQrButton: { height: 58, borderRadius: 20, paddingHorizontal: 19, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink, marginTop: 24 }, pendingQrButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  actionBackdrop: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#00000066' }, actionSheet: { borderRadius: 28, padding: 22, backgroundColor: colors.canvas }, actionKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 }, actionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 35, letterSpacing: -1.2, marginTop: 6, marginBottom: 15 }, actionRow: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', marginTop: 8 }, actionIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, actionCopy: { flex: 1, marginLeft: 12 }, actionRowTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, actionRowCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  modalBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }, pickerSheet: { maxHeight: '78%', minHeight: 420, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pickerEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 }, pickerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 37, letterSpacing: -1.2, marginTop: 4 }, pickerClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
