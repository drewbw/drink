import { MotionSurface } from '../components/MotionSurface';
import { SmoothModal as Modal } from '../components/SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { goBackSafely } from '../navigation/actions';
import { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import QRCode from 'react-native-qrcode-svg';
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

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { EventCode } from '../components/EventCode';
import { addRegisteredEventPerson, createEvent, getEvent, removeEventPerson, CRASH_PAD, EVENT_TYPES, ROLE_LABELS, type DraftPerson, type DrinkEvent, type EventRole, type EventType } from '../lib/events';
import { CRASH_PAD_TAGLINE, defaultStayDraft, saveStayDetails, type StayDraft } from '../lib/crashPad';
import { CrashPadForm } from '../components/CrashPadForm';
import { RoomEditorSheet, RoomPicker, useMyRooms } from '../components/CrashPadRooms';
import { setCrashPadRooms } from '../lib/crashPadRooms';
import { getFriends, type FriendProfile } from '../lib/friends';
import { copyInviteLink, createInviteUrl, getEventInvites, requestBartender, type EventInvite } from '../lib/invites';
import { supabase } from '../lib/supabase';
import { errorText } from '../lib/errors';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LiquidSwitch } from '../components/CoffeeMenu';
import { applyStockPreset, DEFAULT_STOCK_PRESET } from '../lib/stockPresets';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateEvent'>;
type Schedule = 'now' | 'tonight' | 'custom';

const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
// Nobody pours drinks at a sleepover: a Stayover only has hosts and guests.
const CRASH_PAD_ROLES: EventRole[] = ['host', 'guest'];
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
      <PendingInviteSheet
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
          void submit(actionRole);
          setActionRole(null);
        }}
        role={actionRole}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <Entrance delay={25}><View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
          <Text style={styles.wordmark}>NEW EVENT</Text>
          <View style={styles.headerButton} />
        </View></Entrance>

        <ScrollView pointerEvents={saving ? 'none' : 'auto'} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Entrance delay={60}><Text style={styles.eyebrow}>THE OCCASION</Text><Text accessibilityRole="header" style={styles.title}>Make it yours.</Text></Entrance>

          <Entrance delay={105}><Text style={styles.label}>EVENT NAME</Text><TextInput maxLength={80} onChangeText={setTitle} placeholder={crashPad ? 'Stayover' : 'Untitled event'} placeholderTextColor={colors.faint} style={styles.titleInput} value={title} /></Entrance>
          {crashPad ? <View accessible accessibilityLabel="Private stay. Only people you invite can see it." style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 20 }}><Ionicons name="lock-closed-outline" color={colors.ink} size={20} /><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>Private stay</Text></View> : <SpringPressable accessibilityLabel="Change event visibility" onPress={() => setVisibility((value) => value === 'private' ? 'public' : 'private')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 20 }}><WiggleIcon name={visibility === 'private' ? 'lock-closed-outline' : 'globe-outline'} color={colors.ink} size={20} /><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>{visibility === 'private' ? 'Private event' : 'Public event'}</Text></SpringPressable>}
          {crashPad ? null : <View style={styles.autoStock}>
            <LiquidSwitch label="Auto stock bar" icon="cube-outline" value={autoStock} onChange={(value) => setAutoStock(value)} />
          </View>}

          <Entrance delay={145}><Text style={styles.label}>EVENT TYPE</Text><View style={styles.typeGrid}>
            {EVENT_TYPES.filter((type) => type.value !== CRASH_PAD).map((type) => {
              const selected = eventType === type.value;
              return (
                <SpringPressable accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={styles.typeContainer} key={type.value} onPress={() => { void Haptics.selectionAsync(); setEventType(selected ? null : type.value); }} style={[styles.typeButton, selected && styles.typeButtonSelected]}>
                  <WiggleIcon color={selected ? colors.inverse : colors.ink} name={type.icon as keyof typeof Ionicons.glyphMap} size={18} />
                  <Text style={[styles.typeText, selected && styles.typeTextSelected]}>{type.label}</Text>
                </SpringPressable>
              );
            })}
          </View>
          <SpringPressable accessibilityRole="radio" accessibilityState={{ selected: crashPad }} onPress={() => {
            void Haptics.selectionAsync();
            if (crashPad) { setEventType(null); return; }
            setEventType(CRASH_PAD); setOwnRole('host');
            setPeople((current) => current.filter((person) => person.role !== 'bartender'));
          }} style={[styles.crashPadType, crashPad && styles.typeButtonSelected]}>
            <View style={[styles.crashPadIcon, crashPad && styles.crashPadIconSelected]}><WiggleIcon color={crashPad ? colors.ink : colors.inverse} name="bed-outline" size={19} /></View>
            <View style={styles.crashPadCopy}><Text style={[styles.crashPadTitle, crashPad && styles.typeTextSelected]}>Stayover</Text><Text style={[styles.crashPadCaption, crashPad && styles.choiceCaptionSelected]}>{CRASH_PAD_TAGLINE}: Wi-Fi, beds, house notes</Text></View>
            <WiggleIcon color={crashPad ? colors.inverse : colors.faint} name={crashPad ? 'checkmark-circle' : 'ellipse-outline'} size={20} />
          </SpringPressable></Entrance>

          {crashPad ? <Entrance delay={170}>
            <Text style={styles.label}>ROOMS GUESTS CAN USE</Text>
            <Text style={styles.roomsHint}>Saved to your account, so next time it’s one tap. You can allocate guests once they join.</Text>
            <RoomPicker loading={stayRooms.loading} onAdd={() => setNewStayRoom(true)} onToggle={(room) => setStayRoomIds((current) => current.includes(room.id) ? current.filter((id) => id !== room.id) : [...current, room.id])} rooms={stayRooms.rooms} selected={stayRoomIds} />
            <RoomEditorSheet onClose={() => setNewStayRoom(false)} onSaved={(room) => { stayRooms.upsert(room); setStayRoomIds((current) => [...current, room.id]); setNewStayRoom(false); }} room={null} visible={newStayRoom} />
            <CrashPadForm draft={stayDraft} onChange={setStayDraft} />
          </Entrance> : <>
          <Entrance delay={190}>
            <Text style={styles.label}>WHEN</Text>
            <View style={styles.choiceGrid}>{SCHEDULES.map((option) => {
              const on = schedule === option.value;
              return <ChoiceCard
                caption={on && option.value !== 'now' ? `${option.value === 'custom' ? `${shortDate(selectedDate)} · ` : ''}${TIME_FORMATTER.format(selectedDate)}` : option.value === 'tonight' ? TIME_FORMATTER.format(nextTonight()) : option.caption}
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
            {schedule !== 'now' ? <TimePicker onChange={(date) => setSelectedDate(schedule === 'tonight' ? tonightAt(date) : date)} selected={selectedDate} /> : null}
          </Entrance>

          <Entrance delay={235}><Text style={styles.label}>YOUR ROLE</Text><View style={styles.choiceGrid}>{ROLE_OPTIONS.map((role) => <ChoiceCard caption={role.caption} key={role.value} label={ROLE_LABELS[role.value].singular} onPress={() => setOwnRole(role.value)} selected={ownRole === role.value} />)}</View></Entrance>
          </>}

          <View style={styles.peopleHeading}>
            <Text style={styles.label}>{crashPad ? 'WHO’S STAYING' : 'YOUR PEOPLE'}</Text>
            <Text style={styles.peopleCount}>{people.length}</Text>
          </View>

          {(crashPad ? CRASH_PAD_ROLES : ROLES).map((role) => (
            <RolePeople
              key={role}
              onAdd={() => setActionRole(role)}
              onRemove={(id) => setPeople((current) => current.filter((person) => person.id !== id))}
              people={people.filter((person) => person.role === role)}
              role={role}
            />
          ))}

          <SpringPressable disabled={saving} onPress={() => void submit()} style={[styles.createButton, saving && styles.pressed]}>
            <Text style={styles.createText}>{saving ? 'Saving event' : savedEvent.current ? (crashPad ? 'Save + open Stayover' : 'Save + open event') : crashPad ? 'Create Stayover' : 'Create event'}</Text>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PendingInviteSheet({ onClose, invite, role, code }: { code: string | null; onClose: () => void; invite: EventInvite | null; role: EventRole | null }) {
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={[styles.modalBackdrop, { backgroundColor: 'transparent' }]}><MotionSurface style={styles.pendingQrSheet}>
    <View style={styles.pickerHeader}><View><Text style={styles.pickerEyebrow}>{role ? ROLE_LABELS[role].singular.toUpperCase() : ''} INVITE</Text><Text style={styles.pickerTitle}>Scan to join.</Text></View><IconButton accessibilityLabel="Close QR invite" color={colors.ink} name="close" onPress={onClose} size={20} style={styles.pickerClose} /></View>
    {url ? <View style={{ alignItems: 'center', marginVertical: 24 }}><QRCode backgroundColor="#FFFFFF" color="#000000" quietZone={12} size={220} value={url} /></View> : <Text style={styles.pendingQrCopy}>Invitation unavailable. Close and try again.</Text>}
    {code ? <EventCode code={code} /> : null}
    <Text style={styles.pendingQrCopy}>Your event is saved. People can join now while you finish setup.</Text>
    {url ? <SpringPressable onPress={() => { copyInviteLink(url); Alert.alert('Link copied'); }} style={styles.pendingQrButton}><Text style={styles.pendingQrButtonText}>Copy invite link</Text><WiggleIcon color={colors.inverse} name="link-outline" size={18} /></SpringPressable> : null}
  </MotionSurface></View></Modal>;
}

function ChoiceCard({ caption, label, onPress, selected }: { caption: string; label: string; onPress: () => void; selected: boolean }) {
  return <SpringPressable accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={styles.choiceContainer} onPress={() => { void Haptics.selectionAsync(); onPress(); }} scaleTo={.95} style={[styles.choiceCard, selected && styles.choiceCardSelected]}>
    <View style={styles.choiceCopy}>
      <Text style={[styles.choiceTitle, selected && styles.choiceTitleSelected]}>{label}</Text>
      <Text style={[styles.choiceCaption, selected && styles.choiceCaptionSelected]}>{caption}</Text>
    </View>
    <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioCore} /> : null}</View>
  </SpringPressable>;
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
    <View style={styles.timeHead}><Text style={styles.timeLabel}>START TIME</Text><Text style={styles.timeValue}>{TIME_FORMATTER.format(selected)}</Text></View>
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
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><Pressable onPress={onClose} style={styles.actionBackdrop}><MotionSurface pressable style={styles.actionSheet}>
    <Text style={styles.actionKicker}>ADD {role ? ROLE_LABELS[role].singular.toUpperCase() : ''}</Text><Text style={styles.actionTitle}>Choose how.</Text>
    <WigglePressable onPress={onFriends} style={styles.actionRow}><View style={styles.actionIcon}><WiggleIcon color={colors.inverse} name="people-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Select friends</Text><Text style={styles.actionRowCaption}>Choose from your friends list</Text></View><WiggleIcon color={colors.ink} name="chevron-forward" size={17} /></WigglePressable>
    <WigglePressable onPress={onQr} style={styles.actionRow}><View style={styles.actionIcon}><WiggleIcon color={colors.inverse} name="qr-code-outline" size={19} /></View><View style={styles.actionCopy}><Text style={styles.actionRowTitle}>Role QR code</Text><Text style={styles.actionRowCaption}>Scanning joins directly as {role}</Text></View><WiggleIcon color={colors.ink} name="chevron-forward" size={17} /></WigglePressable>
  </MotionSurface></Pressable></Modal>;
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
              }) : <Text style={styles.emptyFriends}>No friends yet. Add friends from your profile, then they will appear here.</Text>}
            </ScrollView>
          )}
          <Pressable onPress={onClose} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
        </MotionSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  autoStock: { borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 14, marginBottom: 6 },
  autoStockHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, marginTop: -4 },
  flex: { flex: 1 }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 11, letterSpacing: 2.2 },
  content: { paddingHorizontal: 24, paddingBottom: 40 },
  eyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.5, marginTop: 20 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 56, letterSpacing: -1.8, marginTop: 12 },
  optional: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8, marginBottom: 12 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 10, marginTop: 22 },
  titleInput: { minHeight: 58, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 18, paddingVertical: 12 },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeContainer: { width: '48.5%' },
  typeButton: { minHeight: 44, flexDirection: 'row', borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 8 },
  roomsHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: -4, marginBottom: 10 },
  crashPadType: { minHeight: 66, borderRadius: 20, backgroundColor: colors.surface, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  crashPadIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, crashPadIconSelected: { backgroundColor: colors.inverse },
  crashPadCopy: { flex: 1, minWidth: 0 }, crashPadTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, crashPadCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  typeButtonSelected: { backgroundColor: colors.ink }, typeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 }, typeTextSelected: { color: colors.inverse },
  choiceGrid: { flexDirection: 'row', gap: 8 },
  choiceContainer: { flex: 1 },
  choiceCard: { minHeight: 82, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 12, paddingVertical: 14, flexDirection: 'row', alignItems: 'center' },
  choiceCardSelected: { backgroundColor: colors.ink, borderColor: colors.ink },
  choiceCopy: { flex: 1, minWidth: 0 },
  choiceTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: -.15 },
  choiceTitleSelected: { color: colors.inverse },
  choiceCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 4 },
  choiceCaptionSelected: { color: colors.onInk },
  radio: { width: 15, height: 15, borderRadius: 8, borderWidth: 1, borderColor: colors.faint, marginLeft: 8, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: colors.inverse },
  radioCore: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.inverse },
  calendar: { borderRadius: 22, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingTop: 16, paddingBottom: 12, marginTop: 12 },
  calendarHead: { minHeight: 34, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarMonth: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 12, letterSpacing: -.2 },
  calendarNav: { flexDirection: 'row', gap: 4 },
  calendarNavButton: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  weekdays: { flexDirection: 'row', marginTop: 8, marginBottom: 3 },
  weekday: { width: '14.285%', color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, textAlign: 'center' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  timePicker: { borderRadius: 22, backgroundColor: colors.surface, paddingVertical: 16, marginTop: 12, overflow: 'hidden' },
  timeHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  timeLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 },
  timeValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16 },
  timeTrack: { paddingHorizontal: 12, gap: 8, paddingTop: 16 },
  timeChip: { width: 39, minHeight: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  timeChipOn: { backgroundColor: colors.ink },
  timeChipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  timeChipTextOn: { color: colors.inverse },
  minuteRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  minuteTrack: { paddingLeft: 12, gap: 6, paddingRight: 10 },
  minuteChip: { width: 36, minHeight: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  minuteText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 10 },
  periodPicker: { flexDirection: 'row', marginRight: 12, borderRadius: 11, padding: 3, backgroundColor: colors.canvas },
  period: { width: 38, minHeight: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  periodOn: { backgroundColor: colors.ink },
  periodText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8 },
  periodTextOn: { color: colors.inverse },
  dayCell: { width: '14.285%', minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  day: { width: 31, minHeight: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dayActive: { backgroundColor: colors.ink },
  dayText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  dayDisabled: { color: colors.line },
  dayTextActive: { color: colors.inverse, fontFamily: fonts.semibold },
  peopleHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }, peopleHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10 }, peopleCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  roleBlock: { backgroundColor: colors.surface, borderRadius: 22, padding: 16, marginTop: 10 }, roleHeader: { flexDirection: 'row', alignItems: 'center' }, roleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, roleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, maxWidth: 245 },
  plusButton: { marginLeft: 'auto', width: 40, height: 40, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, plusQr: { position: 'absolute', right: 5, bottom: 5 }, selectedList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  personChip: { backgroundColor: colors.canvas, paddingHorizontal: 12, minHeight: 34, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, personChipText: { color: colors.ink, fontFamily: fonts.medium, flexShrink: 1, fontSize: 10 },
  createButton: { minHeight: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26 }, createText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 14 }, pressed: { opacity: 0.62 },
  pendingQrSheet: { marginHorizontal: 2, borderRadius: 30, backgroundColor: colors.canvas, padding: 22 }, pendingQrMark: { width: 76, height: 76, borderRadius: 25, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginTop: 26 }, pendingQrCopy: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 19, textAlign: 'center', marginTop: 18, paddingHorizontal: 18 }, pendingQrButton: { minHeight: 58, borderRadius: 20, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink, marginTop: 24 }, pendingQrButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  actionBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000055' }, actionSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 32, backgroundColor: colors.canvas }, actionKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 }, actionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2, marginTop: 6, marginBottom: 16 }, actionRow: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', marginTop: 8 }, actionIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, actionCopy: { flex: 1, marginLeft: 12 }, actionRowTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, actionRowCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  modalBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }, pickerSheet: { maxHeight: '78%', minHeight: 420, backgroundColor: colors.canvas, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 22 },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pickerEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 }, pickerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 42, letterSpacing: -1.2, marginTop: 4 }, pickerClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 80 }, friendList: { paddingTop: 18, paddingBottom: 16 }, friendRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' }, friendAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, friendImage: { width: '100%', height: '100%' }, friendInitial: { color: colors.inverse, fontFamily: fonts.semibold }, friendCopy: { flex: 1, marginLeft: 12 }, friendName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, friendHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  selectCircle: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, selectCircleSelected: { backgroundColor: colors.ink, borderColor: colors.ink }, emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 40, textAlign: 'center' },
  doneButton: { minHeight: 54, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
