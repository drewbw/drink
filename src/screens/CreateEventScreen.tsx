import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { AddPeopleSheet } from '../components/AddPeopleSheet';
import { InviteQrSheet } from '../components/InviteQrSheet';
import { OwnRoleBar, WhenBar, type Schedule } from '../components/EventChoiceBars';
import { EventPeopleCard } from '../components/EventPeopleCard';
import { EventTypePicker } from '../components/EventTypePicker';
import { SOFT_LINE } from '../components/RoleAvatar';
import { RoleFriendPicker } from '../components/RoleFriendPicker';
import { addRegisteredEventPerson, createEvent, getEvent, removeEventPerson, CRASH_PAD, ROLE_LABELS, type DraftPerson, type DrinkEvent, type EventRole, type EventType } from '../lib/events';
import { defaultStayDraft, saveStayDetails, type StayDraft } from '../lib/crashPad';
import { CrashPadForm } from '../components/CrashPadForm';
import { RoomEditorSheet, RoomPicker, useMyRooms } from '../components/CrashPadRooms';
import { setCrashPadRooms } from '../lib/crashPadRooms';
import { getFriends, type FriendProfile } from '../lib/friends';
import { getEventInvites, requestBartender, type EventInvite } from '../lib/invites';
import { supabase } from '../lib/supabase';
import { errorText } from '../lib/errors';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LiquidSwitch } from '../components/CoffeeMenu';
import { applyStockPreset, DEFAULT_STOCK_PRESET } from '../lib/stockPresets';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateEvent'>;

const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
// Nobody pours drinks at a sleepover: a Stayover only has hosts and guests.
const CRASH_PAD_ROLES: EventRole[] = ['host', 'guest'];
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
  if (date.getTime() > Date.now()) return date;
  // Already past 7 PM: "Tonight" is the next quarter hour, not 7 PM tomorrow.
  const soon = new Date(Date.now() + 5 * 60_000);
  soon.setMinutes(Math.ceil(soon.getMinutes() / 15) * 15, 0, 0);
  return soon;
}

/** "Tonight" at the picked clock time: today, or after midnight when that time has already passed. */
function tonightAt(time: Date) {
  const date = new Date();
  date.setHours(time.getHours(), time.getMinutes(), 0, 0);
  if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
  return date;
}

function shortDate(date: Date) {
  return SHORT_DATE_FORMATTER.format(date);
}

export function CreateEventScreen({ navigation }: Props) {
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  // On by default: new events open with the house bar already stocked at full.
  const [autoStock, setAutoStock] = useState(true);
  const stocked = useRef(false);
  const stockFailed = useRef(false);
  const [eventType, setEventType] = useState<EventType | null>(null);
  const crashPad = eventType === CRASH_PAD;
  const [stayDraft, setStayDraft] = useState<StayDraft>(() => defaultStayDraft());
  const [stayRoomIds, setStayRoomIds] = useState<string[]>([]);
  const [newStayRoom, setNewStayRoom] = useState(false);
  const stayRooms = useMyRooms(crashPad);
  const [schedule, setSchedule] = useState<Schedule>('now');
  const [selectedDate, setSelectedDate] = useState(tomorrowAtSix);
  const [ownRole, setOwnRole] = useState<EventRole>('host');
  const [people, setPeople] = useState<DraftPerson[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const avatars = useMemo(() => new Map(friends.map((friend) => [friend.profile_id, friend.avatar_url])), [friends]);
  const [pickerRole, setPickerRole] = useState<EventRole | null>(null);
  const [actionRole, setActionRole] = useState<EventRole | null>(null);
  const [qrPreviewRole, setQrPreviewRole] = useState<EventRole | null>(null);
  const savedEvent = useRef<DrinkEvent | null>(null);
  const syncedPeople = useRef<DraftPerson[]>([]);
  const [invites, setInvites] = useState<EventInvite[]>([]);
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
    let event = savedEvent.current;
    if (!event) {
      event = await createEvent({
        title: crashPad && !title.trim() ? 'Stayover' : title,
        // Overnight stays are always private (the database enforces this too).
        visibility: crashPad ? 'private' : visibility,
        eventType,
        startsAt: crashPad && stayDraft.check_in_at ? stayDraft.check_in_at : scheduleDate(schedule, selectedDate),
        ownRole,
        people: people.filter((person) => person.role !== 'bartender'),
      });
      // Store the ID before invitations: retries must never create another event.
      savedEvent.current = event;
      if (autoStock && !crashPad && !stocked.current) {
        // A stocking hiccup never blocks the event; the bar team can apply the preset from Stock.
        try { await applyStockPreset(event.id, DEFAULT_STOCK_PRESET.items); stocked.current = true; }
        catch { stockFailed.current = true; }
      }
      syncedPeople.current = people.filter((person) => person.role !== 'bartender');
    } else {
      if (!supabase) throw new Error('Supabase is not configured.');
      const startsAt = crashPad && stayDraft.check_in_at ? stayDraft.check_in_at : scheduleDate(schedule, selectedDate);
      const { data, error } = await supabase.from('events').update({
        title: title.trim() || (crashPad ? 'Stayover' : 'Untitled event'), visibility: crashPad ? 'private' : visibility, event_type: eventType ?? 'other',
        starts_at: startsAt, status: new Date(startsAt).getTime() > Date.now() ? 'upcoming' : 'live',
      }).eq('id', event.id).select('*').single();
      if (error) throw error;
      event = data as DrinkEvent;
      savedEvent.current = event;
      const roster = await getEvent(event.id);
      const own = roster.people.find((person) => person.user_id === roster.currentUserId);
      if (own && own.role !== ownRole) {
        const { error: roleError } = await supabase.from('event_people').update({ role: ownRole }).eq('id', own.id);
        if (roleError) throw roleError;
      }
      // Only remove people selected in this form; preserve anyone who joined by QR.
      for (const previous of [...syncedPeople.current]) {
        if (people.some((person) => person.userId === previous.userId && person.role === previous.role)) continue;
        const member = roster.people.find((person) => person.user_id === previous.userId);
        if (member) await removeEventPerson(member.id);
        syncedPeople.current = syncedPeople.current.filter((person) => person.id !== previous.id);
      }
      for (const person of people.filter((person) => person.role !== 'bartender' && person.userId)) {
        if (syncedPeople.current.some((previous) => previous.userId === person.userId && previous.role === person.role)) continue;
        await addRegisteredEventPerson(event.id, { profileId: person.userId!, displayName: person.name }, person.role);
        syncedPeople.current = [...syncedPeople.current, person];
      }
    }
    const eventId = event.id;
    // Saved on every submit, so a retry after a dropped connection still lands the stay details.
    if (crashPad) {
      await saveStayDetails(eventId, stayDraft);
      // Rooms never block opening the Stayover: they can be re-picked from its screen.
      try { await setCrashPadRooms(eventId, stayRooms.rooms.map((room) => room.id).filter((id) => stayRoomIds.includes(id))); } catch { /* Re-pick from Stay details. */ }
    }
    const bartenderResults = await Promise.allSettled(
        people.filter((person) => person.role === 'bartender' && person.handle && !syncedPeople.current.some((previous) => previous.id === person.id))
          .map(async (person) => {
            await requestBartender(eventId, person.handle!);
            syncedPeople.current = [...syncedPeople.current, person];
          }),
    );
    return { event, failed: bartenderResults.filter((result) => result.status === 'rejected').length };
  };

  const submit = async (qrRole?: EventRole) => {
    if (submitting.current) return;
    if (crashPad && stayDraft.check_in_at && stayDraft.check_out_at && new Date(stayDraft.check_out_at) <= new Date(stayDraft.check_in_at)) {
      Alert.alert('Check the times', 'Check-out needs to be after check-in.');
      return;
    }
    if (!crashPad && schedule !== 'now' && selectedDate.getTime() <= Date.now()) {
      Alert.alert('Choose a future time', 'Scheduled events need to start after the current time.');
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      const { event, failed } = await createNow();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (qrRole) {
        setInvites(await getEventInvites(event.id));
        setQrPreviewRole(qrRole);
      } else if (event.event_type === CRASH_PAD) navigation.replace('CrashPad', { eventId: event.id });
      else navigation.replace('EventDetails', { eventId: event.id });
      if (failed) Alert.alert('Event created', `${failed} bartender invitation${failed === 1 ? '' : 's'} could not be sent.`);
      else if (stockFailed.current) { stockFailed.current = false; Alert.alert('Event created', 'The bar couldn’t be stocked automatically. Apply the drink2 default preset from Stock.'); }
    } catch (error) {
      Alert.alert(savedEvent.current ? 'Could not finish setup' : 'Could not create event', errorText(error, 'Check your connection and try again.'));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <InviteQrSheet
        onClose={() => setQrPreviewRole(null)}
        invite={invites.find((invite) => invite.role === qrPreviewRole) ?? null}
        code={savedEvent.current?.join_code ?? null}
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
      <AddPeopleSheet
        onClose={() => setActionRole(null)}
        onFriends={() => {
          if (!actionRole) return;
          const role = actionRole;
          setActionRole(null);
          void openFriendPicker(role);
        }}
        onQr={() => {
          if (!actionRole) return;
          void submit(actionRole);
          setActionRole(null);
        }}
        role={actionRole}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Entrance delay={25}><View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        </View></Entrance>

        <ScrollView pointerEvents={saving ? 'none' : 'auto'} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Entrance delay={60}><Text accessibilityRole="header" style={styles.title}>Make it yours.</Text></Entrance>

          <Entrance delay={105}><Text style={styles.label}>EVENT NAME</Text><TextInput cursorColor="#000000" selectionColor={Platform.OS === 'ios' ? '#000000' : undefined} maxLength={80} onChangeText={setTitle} placeholder={crashPad ? 'Stayover' : 'Untitled event'} placeholderTextColor={colors.faint} style={styles.titleInput} value={title} /></Entrance>
          <View style={styles.settings}>
            {crashPad ? (
              <View accessible accessibilityLabel="Private stay. Only people you invite can see it." style={styles.visibility}>
                <Ionicons name="lock-closed-outline" color={colors.muted} size={18} />
                <Text style={{ color: colors.ink, fontFamily: fonts.medium }}>Private stay</Text>
              </View>
            ) : (
              <>
                <SpringPressable
                  accessibilityLabel="Change event visibility"
                  onPress={() => setVisibility((value) => value === 'private' ? 'public' : 'private')}
                  style={[styles.visibility, styles.settingDivider]}
                >
                  <WiggleIcon name={visibility === 'private' ? 'lock-closed-outline' : 'globe-outline'} color={colors.muted} size={18} />
                  <Text style={{ color: colors.ink, fontFamily: fonts.medium }}>{visibility === 'private' ? 'Private event' : 'Public event'}</Text>
                  <WiggleIcon name="swap-horizontal" style={{ marginLeft: "auto" }} color={colors.muted} size={20} />
                </SpringPressable>
                <LiquidSwitch label="Auto stock bar" icon="cube-outline" value={autoStock} onChange={(value) => setAutoStock(value)} />
              </>
            )}
          </View>

          <Entrance delay={145}><Text style={styles.label}>EVENT TYPE</Text><EventTypePicker onChange={(next) => {
            void Haptics.selectionAsync();
            setEventType(next);
            if (next !== CRASH_PAD) return;
            setOwnRole('host');
            setPeople((current) => current.filter((person) => person.role !== 'bartender'));
          }} value={eventType} /></Entrance>

          {crashPad ? <Entrance delay={170}>
            <Text style={styles.label}>ROOMS GUESTS CAN USE</Text>
            <Text style={styles.roomsHint}>Saved to your account, so next time it’s one tap. You can allocate guests once they join.</Text>
            <RoomPicker loading={stayRooms.loading} onAdd={() => setNewStayRoom(true)} onToggle={(room) => setStayRoomIds((current) => current.includes(room.id) ? current.filter((id) => id !== room.id) : [...current, room.id])} rooms={stayRooms.rooms} selected={stayRoomIds} />
            <RoomEditorSheet onClose={() => setNewStayRoom(false)} onSaved={(room) => { stayRooms.upsert(room); setStayRoomIds((current) => [...current, room.id]); setNewStayRoom(false); }} room={null} visible={newStayRoom} />
            <CrashPadForm draft={stayDraft} onChange={setStayDraft} />
          </Entrance> : <>
          <Entrance delay={190}>
            <Text style={styles.label}>WHEN</Text>
            <WhenBar
              onChange={(next) => {
                setSchedule(next);
                if (next === 'tonight') setSelectedDate(nextTonight());
                if (next === 'custom' && selectedDate.getTime() <= Date.now()) setSelectedDate(tomorrowAtSix());
              }}
              value={schedule}
            />
            {schedule === 'custom' ? <MiniCalendar onSelect={setSelectedDate} selected={selectedDate} /> : null}
            {schedule !== 'now' ? <TimePicker onChange={(date) => setSelectedDate(schedule === 'tonight' ? tonightAt(date) : date)} selected={selectedDate} /> : null}
          </Entrance>

          <Entrance delay={235}>
            <Text style={styles.label}>YOUR ROLE</Text>
            <OwnRoleBar onChange={setOwnRole} value={ownRole} />
          </Entrance>
          </>}

          <View style={styles.peopleHeading}>
            <Text style={styles.label}>{crashPad ? 'WHO’S STAYING' : 'YOUR PEOPLE'}</Text>
            {people.length ? <Text style={styles.peopleCount}>{people.length} added</Text> : null}
          </View>

          <View style={styles.peoplePanel}>
            {(crashPad ? CRASH_PAD_ROLES : ROLES).map((role, index) => (
              <EventPeopleCard
                avatars={avatars}
                divided={index > 0}
                key={role}
                onAdd={() => setActionRole(role)}
                onRemove={(id) => setPeople((current) => current.filter((person) => person.id !== id))}
                people={people.filter((person) => person.role === role)}
                role={role}
              />
            ))}
          </View>

          <SpringPressable disabled={saving} onPress={() => void submit()} style={[styles.createButton, saving && styles.pressed]}>
            <Text style={styles.createText}>{saving ? 'Saving event' : savedEvent.current ? (crashPad ? 'Save + open Stayover' : 'Save + open event') : crashPad ? 'Create Stayover' : 'Create event'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function MiniCalendar({ onSelect, selected }: { onSelect: (date: Date) => void; selected: Date }) {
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

export function TimePicker({ onChange, selected }: { onChange: (date: Date) => void; selected: Date }) {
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
    <View style={styles.timeHead}><Text style={styles.timeLabel}>Starts</Text><Text style={styles.timeValue}>{TIME_FORMATTER.format(selected)}</Text></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.timeTrack} horizontal showsHorizontalScrollIndicator={false}>
      {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: hour === hour12 }} key={hour} onPress={() => setTime(hour)} style={[styles.timeChip, hour === hour12 && styles.timeChipOn]}><Text style={[styles.timeChipText, hour === hour12 && styles.timeChipTextOn]}>{hour}</Text></Pressable>)}
    </ScrollView>
    <View style={styles.minuteRow}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.minuteTrack} horizontal showsHorizontalScrollIndicator={false}>
        {Array.from({ length: 12 }, (_, index) => index * 5).map((minute) => <Pressable accessibilityLabel={`${minute} minutes`} accessibilityRole="radio" accessibilityState={{ selected: minute === selected.getMinutes() }} key={minute} onPress={() => setTime(hour12, minute)} style={[styles.minuteChip, minute === selected.getMinutes() && styles.timeChipOn]}><Text style={[styles.minuteText, minute === selected.getMinutes() && styles.timeChipTextOn]}>{String(minute).padStart(2, '0')}</Text></Pressable>)}
      </ScrollView>
      <View style={styles.periodPicker}>{(['AM', 'PM'] as const).map((value) => <Pressable key={value} onPress={() => setTime(hour12, selected.getMinutes(), value)} style={[styles.period, value === period && styles.periodOn]}><Text style={[styles.periodText, value === period && styles.periodTextOn]}>{value}</Text></Pressable>)}</View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  settings: { marginTop: 20, borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 16 },
  visibility: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  autoStockHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, marginTop: -4 },
  flex: { flex: 1 }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 24, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 56, letterSpacing: -1.8, marginTop: 12 },
  optional: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8, marginBottom: 12 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 10, marginTop: 22 },
  titleInput: { minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 18, paddingHorizontal: 0, paddingVertical: 12 },
  roomsHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: -4, marginBottom: 10 },
  calendar: { borderRadius: 24, borderWidth: 1, borderColor: SOFT_LINE, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12, marginTop: 10 },
  calendarHead: { minHeight: 34, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarMonth: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 15, letterSpacing: -.2 },
  calendarNav: { flexDirection: 'row', gap: 4 },
  calendarNavButton: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: SOFT_LINE, alignItems: 'center', justifyContent: 'center' },
  weekdays: { flexDirection: 'row', marginTop: 8, marginBottom: 3 },
  weekday: { width: '14.285%', color: colors.muted, fontFamily: fonts.medium, fontSize: 11, textAlign: 'center' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  timePicker: { borderRadius: 24, borderWidth: 1, borderColor: SOFT_LINE, paddingVertical: 16, marginTop: 10, overflow: 'hidden' },
  timeHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  timeLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
  timeValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16 },
  timeTrack: { paddingHorizontal: 12, gap: 4, paddingTop: 12 },
  timeChip: { width: 40, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  timeChipOn: { backgroundColor: colors.ink },
  timeChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 14 },
  timeChipTextOn: { color: colors.inverse },
  minuteRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  minuteTrack: { paddingLeft: 12, gap: 4, paddingRight: 10 },
  minuteChip: { width: 40, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  minuteText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
  periodPicker: { flexDirection: 'row', marginLeft: 6, marginRight: 12, borderRadius: 22, borderWidth: 1, borderColor: SOFT_LINE, padding: 3 },
  period: { width: 42, minHeight: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  periodOn: { backgroundColor: colors.ink },
  periodText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  periodTextOn: { color: colors.inverse },
  dayCell: { width: '14.285%', minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  day: { width: 34, minHeight: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayActive: { backgroundColor: colors.ink },
  dayText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  dayDisabled: { color: '#C9C9C5' },
  dayTextActive: { color: colors.inverse, fontFamily: fonts.semibold },
  peoplePanel: { borderRadius: 24, borderWidth: 1, borderColor: SOFT_LINE, backgroundColor: colors.canvas, paddingHorizontal: 16 },
  peopleHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }, peopleHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10 }, peopleCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, marginBottom: 8 },
  createButton: { minHeight: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26 }, createText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 14 }, pressed: { opacity: 0.62 },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { minHeight: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
