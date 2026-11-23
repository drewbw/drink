import { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Reanimated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { CrashPadSheet } from './CrashPadSheet';
import { EmptyRooms, RoomPhoto, Stepper, roomLine } from './CrashPadRooms';
import { Entrance, SpringPressable, WiggleIcon } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import {
  allocateRoom, bedSummary, deleteHousehold, householdSize, plural, roomOccupancy, saveHousehold, setHousehold,
  type CrashPadStay, type HostRoom, type Household,
} from '../lib/crashPadRooms';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import type { EventPerson } from '../lib/events';
import { colors, fonts } from '../theme';

const AMBER = { bg: '#FFF5E3', line: '#F1D9AE', ink: '#8A5300', dot: '#E39B2D' };
const success = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };

/** A guest with an app account (only they can be in households or rooms). */
export type StayPerson = { profileId: string; name: string; avatar: string | null };

export function stayPeople(people: EventPerson[], ownerId: string, avatars: Record<string, string | null>): StayPerson[] {
  return people.flatMap((person) => person.user_id && person.user_id !== ownerId ? [{ profileId: person.user_id, name: person.name, avatar: avatars[person.user_id] ?? null }] : []);
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const roomOf = (stay: CrashPadStay, profileId: string) => stay.guests.find((guest) => guest.profile_id === profileId)?.room_id ?? null;
const householdOf = (stay: CrashPadStay, profileId: string) => stay.guests.find((guest) => guest.profile_id === profileId)?.household_id ?? null;

export type AllocationSubject = { kind: 'household'; household: Household } | { kind: 'guest'; person: StayPerson };

// ---------------------------------------------------------------------------------------------------
// Host: Guests management

export function GuestsPanel({ stay, people, onAllocate, onHousehold, onMove, onRooms, onInvite, onMessage, disabled }: {
  stay: CrashPadStay; people: StayPerson[]; disabled?: boolean;
  onMessage: (person: StayPerson) => void;
  onAllocate: (subject: AllocationSubject) => void;
  onHousehold: (household: Household | null) => void;
  onMove: (person: StayPerson) => void;
  onRooms: () => void;
  onInvite: () => void;
}) {
  const extras = stay.households.reduce((total, house) => total + house.extra_people, 0);
  const headcount = people.length + extras;
  const free = stay.rooms.filter((room) => roomOccupancy(stay, room.id) === 0).length;
  const roomName = (id: string | null) => stay.rooms.find((room) => room.id === id) ?? null;
  const unallocatedPeople = people.filter((person) => !roomOf(stay, person.profileId)).length
    + stay.households.filter((house) => !house.room_id).reduce((total, house) => total + house.extra_people, 0);
  const loners = people.filter((person) => !householdOf(stay, person.profileId) || !stay.households.some((house) => house.id === householdOf(stay, person.profileId)));
  const summary = `${plural(headcount, 'guest')} · ${plural(stay.households.length, 'household')} · ${plural(free, 'room')} free`;

  return <Entrance delay={130}><View style={g.card}>
    <View style={g.head}>
      <View style={g.headIcon}><Ionicons color={colors.ink} name="people-outline" size={16} /></View>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={g.headTitle}>Guests</Text><Text numberOfLines={1} style={g.headMeta}>{summary}</Text></View>
      <SpringPressable accessibilityLabel="My rooms" onPress={onRooms} style={g.headChip}><Ionicons color={colors.ink} name="bed-outline" size={14} /><Text style={g.headChipText}>Rooms</Text></SpringPressable>
    </View>

    <View style={g.stats}>
      <Stat label={headcount === 1 ? 'Guest' : 'Guests'} value={headcount} />
      <Stat label={stay.households.length === 1 ? 'Household' : 'Households'} value={stay.households.length} />
      <Stat label={free === 1 ? 'Room free' : 'Rooms free'} value={free} />
    </View>

    {unallocatedPeople > 0 && headcount > 0 ? <Reanimated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={g.alert}>
      <View style={g.alertDot} />
      <Text style={g.alertText}>{plural(unallocatedPeople, 'person', 'people')} still {unallocatedPeople === 1 ? 'needs' : 'need'} a room</Text>
      {!stay.rooms.length ? <Pressable accessibilityRole="button" hitSlop={10} onPress={onRooms}><Text style={g.alertLink}>Add rooms</Text></Pressable> : null}
    </Reanimated.View> : null}

    {!people.length && !stay.households.length ? <View style={g.empty}>
      <Text style={g.emptyText}>No one’s joined yet. Share the code, link or printable sign and guests appear here.</Text>
      <SpringPressable disabled={disabled} onPress={onInvite} style={g.emptyButton}><Ionicons color={colors.ink} name="person-add-outline" size={15} /><Text style={g.smallText}>Invite guests</Text></SpringPressable>
    </View> : null}

    {stay.households.map((house) => {
      const members = people.filter((person) => householdOf(stay, person.profileId) === house.id);
      const room = roomName(house.room_id);
      const size = householdSize(stay, house);
      return <Reanimated.View entering={FadeIn.duration(220)} key={house.id} layout={LinearTransition.springify().damping(18)} style={[g.house, !room && g.houseUnallocated]}>
        <View style={g.houseHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={g.houseName}>{house.name}</Text>
            <Text numberOfLines={1} style={g.houseMeta}>{plural(size, 'person', 'people')}{house.extra_people ? ` · ${house.extra_people} without the app` : ''}</Text>
          </View>
          <RoomPill room={room} />
        </View>
        {members.length ? <View style={g.members}>{members.map((person) => {
          const own = roomOf(stay, person.profileId);
          const differs = own !== house.room_id;
          return <Pressable accessibilityHint="Message, allocate or move this guest" accessibilityLabel={person.name} key={person.profileId} onPress={() => personActions(person, () => onMessage(person), disabled ? null : () => onAllocate({ kind: 'guest', person }), disabled ? null : () => onMove(person))} style={({ pressed }) => [g.member, pressed && g.pressed]}>
            <ProfileAvatar name={person.name} size={26} uri={person.avatar} />
            <Text numberOfLines={1} style={g.memberName}>{firstName(person.name)}</Text>
            {differs ? <Text numberOfLines={1} style={[g.memberRoom, !own && { color: AMBER.ink }]}>{own ? roomName(own)?.name ?? 'Room' : 'No room'}</Text> : null}
          </Pressable>;
        })}</View> : <Text style={g.faint}>No app members yet{house.extra_people ? '' : '. Add guests to it.'}</Text>}
        <View style={g.houseActions}>
          <SpringPressable containerStyle={{ flex: 1 }} disabled={disabled} onPress={() => onAllocate({ kind: 'household', household: house })} style={[g.allocate, room && g.allocateQuiet]}>
            <Ionicons color={room ? colors.ink : colors.inverse} name={room ? 'swap-horizontal' : 'bed-outline'} size={15} />
            <Text style={[g.allocateText, room && g.allocateTextQuiet]}>{room ? 'Change room' : 'Allocate'}</Text>
          </SpringPressable>
          <SpringPressable accessibilityLabel={`Edit ${house.name}`} disabled={disabled} onPress={() => onHousehold(house)} style={g.iconAction}><Ionicons color={colors.ink} name="create-outline" size={16} /></SpringPressable>
        </View>
      </Reanimated.View>;
    })}

    {loners.length ? <View style={g.group}>
      {stay.households.length ? <Text style={g.groupLabel}>NOT IN A HOUSEHOLD</Text> : null}
      {loners.map((person) => {
        const room = roomName(roomOf(stay, person.profileId));
        return <Reanimated.View entering={FadeIn.duration(200)} key={person.profileId} layout={LinearTransition.springify().damping(18)} style={[g.solo, !room && g.soloUnallocated]}>
          <Pressable accessibilityHint="Message, allocate or move this guest" accessibilityLabel={person.name} onPress={() => personActions(person, () => onMessage(person), disabled ? null : () => onAllocate({ kind: 'guest', person }), disabled ? null : () => onMove(person))} style={({ pressed }) => [g.soloWho, pressed && g.pressed]}>
            <ProfileAvatar name={person.name} size={34} uri={person.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={g.soloName}>{person.name}</Text>
              <Text numberOfLines={1} style={[g.soloMeta, !room && { color: AMBER.ink }]}>{room ? room.name : 'Needs a room'}</Text>
            </View>
          </Pressable>
          <SpringPressable disabled={disabled} onPress={() => onAllocate({ kind: 'guest', person })} style={[g.soloAllocate, room && g.allocateQuiet]}>
            <Text style={[g.soloAllocateText, room && g.allocateTextQuiet]}>{room ? 'Change' : 'Allocate'}</Text>
          </SpringPressable>
          <SpringPressable accessibilityLabel={`Put ${person.name} in a household`} disabled={disabled} onPress={() => onMove(person)} style={g.iconAction}><Ionicons color={colors.ink} name="people-outline" size={16} /></SpringPressable>
        </Reanimated.View>;
      })}
    </View> : null}

    {people.length || stay.households.length ? <SpringPressable disabled={disabled} onPress={() => onHousehold(null)} style={g.newHouse}><Ionicons color={colors.ink} name="add" size={16} /><Text style={g.smallText}>New household</Text></SpringPressable> : null}
  </View></Entrance>;
}

function personActions(person: StayPerson, message: () => void, allocate: (() => void) | null, move: (() => void) | null) {
  void Haptics.selectionAsync();
  Alert.alert(person.name, undefined, [
    { text: `Message ${firstName(person.name)}`, onPress: message },
    ...(allocate ? [{ text: 'Allocate a room', onPress: allocate }] : []),
    ...(move ? [{ text: 'Move household', onPress: move }] : []),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
}

function Stat({ label, value }: { label: string; value: number }) {
  return <View style={g.stat}><Text style={g.statValue}>{value}</Text><Text numberOfLines={1} style={g.statLabel}>{label}</Text></View>;
}

function RoomPill({ room }: { room: HostRoom | null }) {
  if (!room) return <View style={g.needPill}><View style={g.alertDot} /><Text style={g.needText}>Needs a room</Text></View>;
  return <View style={g.roomPill}><RoomPhoto radius={7} room={room} size={20} /><Text numberOfLines={1} style={g.roomPillText}>{room.name}</Text></View>;
}

/** Host: offered rooms with how full each one is. */
export function RoomsPanel({ stay, people, onRooms }: { stay: CrashPadStay; people: StayPerson[]; onRooms: () => void }) {
  return <Entrance delay={150}><View style={g.card}>
    <View style={g.head}>
      <View style={g.headIcon}><Ionicons color={colors.ink} name="bed-outline" size={16} /></View>
      <View style={{ flex: 1 }}><Text style={g.headTitle}>Rooms</Text><Text numberOfLines={1} style={g.headMeta}>{stay.rooms.length ? `${plural(stay.rooms.length, 'room')} offered` : 'Where everyone sleeps'}</Text></View>
      {stay.rooms.length ? <SpringPressable onPress={onRooms} style={g.headChip}><Ionicons color={colors.ink} name="create-outline" size={14} /><Text style={g.headChipText}>Manage</Text></SpringPressable> : null}
    </View>
    {!stay.rooms.length ? <EmptyRooms compact onAdd={onRooms} /> : stay.rooms.map((room) => {
      const used = roomOccupancy(stay, room.id);
      const names = people.filter((person) => roomOf(stay, person.profileId) === room.id).map((person) => firstName(person.name));
      const extra = stay.households.filter((house) => house.room_id === room.id && house.extra_people).map((house) => `+${house.extra_people} ${house.name}`);
      const over = used > room.sleeps;
      return <View key={room.id} style={g.roomRow}>
        <RoomPhoto radius={14} room={room} size={50} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={g.roomTop}><Text numberOfLines={1} style={g.roomName}>{room.name}</Text><Text style={[g.roomCount, over && { color: AMBER.ink }]}>{used}/{room.sleeps}</Text></View>
          <View style={g.bar}><View style={[g.barFill, { width: `${Math.min(100, (used / Math.max(1, room.sleeps)) * 100)}%` }, over && { backgroundColor: AMBER.dot }]} /></View>
          <Text numberOfLines={1} style={g.roomWho}>{used ? [...names, ...extra].join(', ') : 'Free'}</Text>
        </View>
      </View>;
    })}
  </View></Entrance>;
}

// ---------------------------------------------------------------------------------------------------
// Allocate

export function AllocateSheet({ visible, subject, stay, people, eventId, onClose, onDone, onRooms }: {
  visible: boolean; subject: AllocationSubject | null; stay: CrashPadStay; people: StayPerson[]; eventId: string;
  onClose: () => void; onDone: () => void; onRooms: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (visible) setBusy(null); }, [visible]);
  if (!subject) return <CrashPadSheet onClose={onClose} title="Allocate" visible={false}><View /></CrashPadSheet>;

  const household = subject.kind === 'household' ? subject.household : null;
  const members = household ? people.filter((person) => householdOf(stay, person.profileId) === household.id) : [];
  const size = household ? householdSize(stay, household) : 1;
  const current = household ? household.room_id : roomOf(stay, subject.kind === 'guest' ? subject.person.profileId : '');
  const name = household ? household.name : subject.kind === 'guest' ? subject.person.name : '';
  // What this household/guest already contributes to a room, so moving within it isn't double counted.
  const contribution = (roomId: string) => household
    ? members.filter((person) => roomOf(stay, person.profileId) === roomId).length + (household.room_id === roomId ? household.extra_people : 0)
    : subject.kind === 'guest' && roomOf(stay, subject.person.profileId) === roomId ? 1 : 0;

  const run = async (room: HostRoom | null) => {
    if (busy) return;
    setBusy(room?.id ?? 'none');
    try {
      await allocateRoom(eventId, household ? { householdId: household.id } : { profileId: subject.kind === 'guest' ? subject.person.profileId : '' }, room?.id ?? null);
      success();
      onDone();
    } catch (error) { Alert.alert('Couldn’t allocate', errorText(error)); setBusy(null); }
  };
  const choose = (room: HostRoom) => {
    if (room.id === current) { onClose(); return; }
    void Haptics.selectionAsync();
    const after = roomOccupancy(stay, room.id) - contribution(room.id) + size;
    if (after > room.sleeps) {
      Alert.alert(`${room.name} sleeps ${room.sleeps}`, `This makes ${after}. Allocate anyway?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Allocate anyway', onPress: () => void run(room) },
      ]);
      return;
    }
    void run(room);
  };

  return <CrashPadSheet kicker={household ? `${plural(size, 'PERSON', 'PEOPLE')} · WHOLE HOUSEHOLD` : 'ALLOCATE'} onClose={onClose} title={`Room for ${household ? name : firstName(name)}`} visible={visible}>
    {household ? <Text style={g.sheetIntro}>Everyone in {household.name} moves together{household.extra_people ? `, including ${plural(household.extra_people, 'person', 'people')} without the app` : ''}.</Text> : <Text style={g.sheetIntro}>Pick where {firstName(name)} is sleeping. They’ll get a notification.</Text>}
    {!stay.rooms.length ? <EmptyRooms onAdd={() => { onClose(); onRooms(); }} /> : <View style={g.options}>
      {stay.rooms.map((room) => {
        const used = roomOccupancy(stay, room.id) - contribution(room.id);
        const after = used + size;
        const left = room.sleeps - used;
        const over = after > room.sleeps;
        const selected = room.id === current;
        return <SpringPressable accessibilityLabel={`${room.name}, ${used} of ${room.sleeps} used`} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: Boolean(busy) }} disabled={Boolean(busy)} key={room.id} onPress={() => choose(room)} style={[g.option, selected && g.optionOn]}>
          <RoomPhoto radius={15} room={room} size={58} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={g.optionName}>{room.name}</Text>
            <Text numberOfLines={1} style={g.optionMeta}>{roomLine(room)}</Text>
            <View style={g.capacity}>
              <View style={[g.bar, { flex: 1 }]}><View style={[g.barFill, { width: `${Math.min(100, (used / Math.max(1, room.sleeps)) * 100)}%` }]} /><View style={[g.barNext, { left: `${Math.min(100, (used / Math.max(1, room.sleeps)) * 100)}%`, width: `${Math.max(0, Math.min(100 - (used / Math.max(1, room.sleeps)) * 100, (size / Math.max(1, room.sleeps)) * 100))}%` }, over && { backgroundColor: AMBER.dot }]} /></View>
              <Text style={[g.capacityText, over && !selected && { color: AMBER.ink }]}>{selected ? 'Current' : over ? (left <= 0 ? 'Full' : `Over by ${after - room.sleeps}`) : `${left} free`}</Text>
            </View>
          </View>
          {busy === room.id ? <ActivityIndicator color={colors.ink} /> : selected ? <View style={g.tick}><Ionicons color={colors.inverse} name="checkmark" size={14} /></View> : <Ionicons color={colors.faint} name="chevron-forward" size={16} />}
        </SpringPressable>;
      })}
      {current ? <SpringPressable disabled={Boolean(busy)} onPress={() => void run(null)} style={g.unallocate}>{busy === 'none' ? <ActivityIndicator color={colors.muted} /> : <Ionicons color={colors.muted} name="remove-circle-outline" size={16} />}<Text style={g.unallocateText}>Unallocate</Text></SpringPressable> : null}
      <Pressable accessibilityRole="button" hitSlop={6} onPress={() => { onClose(); onRooms(); }} style={g.manage}><Text style={g.manageText}>Add or edit rooms</Text></Pressable>
    </View>}
  </CrashPadSheet>;
}

// ---------------------------------------------------------------------------------------------------
// Households

export type HouseholdMode = { kind: 'move'; person: StayPerson } | { kind: 'edit'; household: Household | null };

export function HouseholdSheet({ visible, mode, stay, people, eventId, userId, isHost, onClose, onDone }: {
  visible: boolean; mode: HouseholdMode | null; stay: CrashPadStay; people: StayPerson[]; eventId: string; userId: string | null; isHost: boolean;
  onClose: () => void; onDone: () => void;
}) {
  const editing = mode?.kind === 'edit' ? mode.household : null;
  const [name, setName] = useState('');
  const [extra, setExtra] = useState(0);
  const [members, setMembers] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const saveLock = useRef(false);
  const initialMembers = useMemo(() => editing ? stay.guests.filter((guest) => guest.household_id === editing.id).map((guest) => guest.profile_id) : [], [editing, stay.guests]);
  useEffect(() => {
    if (!visible || !mode) return;
    setBusy(null);
    if (mode.kind === 'edit') { setName(mode.household?.name ?? ''); setExtra(mode.household?.extra_people ?? 0); setMembers(initialMembers); setCreating(true); }
    else {
      const parts = mode.person.name.trim().split(/\s+/);
      setName(parts.length > 1 ? `The ${parts[parts.length - 1]}s` : `${parts[0]}’s crew`);
      setExtra(0); setMembers([]); setCreating(stay.households.length === 0);
    }
    // Reset only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  if (!mode) return <CrashPadSheet onClose={onClose} title="Household" visible={false}><View /></CrashPadSheet>;

  const person = mode.kind === 'move' ? mode.person : null;
  const self = person?.profileId === userId;
  const current = person ? householdOf(stay, person.profileId) : null;

  const join = async (householdId: string | null) => {
    if (!person || busy) return;
    setBusy(householdId ?? 'none');
    try { await setHousehold(eventId, householdId, self ? undefined : person.profileId); success(); onDone(); }
    catch (error) { Alert.alert('Couldn’t update the household', errorText(error)); setBusy(null); }
  };

  const save = async () => {
    if (busy || saveLock.current) return;
    if (!name.trim()) { Alert.alert('Name the household', 'Something like “The Smiths” or “Sam + Alex”.'); return; }
    saveLock.current = true;
    setBusy('save');
    try {
      const id = await saveHousehold(eventId, editing?.id ?? null, name.trim(), extra);
      if (person && !self) await setHousehold(eventId, id, person.profileId);
      if (isHost && mode.kind === 'edit') {
        for (const profileId of members.filter((item) => !initialMembers.includes(item))) await setHousehold(eventId, id, profileId);
        for (const profileId of initialMembers.filter((item) => !members.includes(item))) await setHousehold(eventId, null, profileId);
      }
      success(); onDone();
    } catch (error) { Alert.alert('Couldn’t save the household', errorText(error)); setBusy(null); }
    finally { saveLock.current = false; }
  };

  const remove = () => {
    if (!editing) return;
    Alert.alert(`Remove ${editing.name}?`, 'Its members stay in the Stayover, just not grouped.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void (async () => {
        setBusy('delete');
        try { await deleteHousehold(editing.id); success(); onDone(); }
        catch (error) { Alert.alert('Couldn’t remove the household', errorText(error)); setBusy(null); }
      })() },
    ]);
  };

  const form = <Reanimated.View entering={FadeIn.duration(200)} style={g.form}>
    <Text style={g.formLabel}>HOUSEHOLD NAME</Text>
    <TextInput autoCapitalize="words" autoFocus={mode.kind === 'move' && stay.households.length > 0} maxLength={50} onChangeText={setName} placeholder="The Smiths" placeholderTextColor={colors.faint} style={g.nameInput} value={name} />
    <View style={g.extraRow}>
      <View style={{ flex: 1 }}><Text style={g.extraTitle}>People without the app</Text><Text style={g.faint}>Kids, partners, anyone not on drink2</Text></View>
      <Stepper label="people without the app" large onChange={(delta) => { void Haptics.selectionAsync(); setExtra((value) => Math.min(20, Math.max(0, value + delta))); }} value={extra} />
    </View>
  </Reanimated.View>;

  const saveButton = <SpringPressable disabled={Boolean(busy)} onPress={() => void save()} style={[g.save, busy && g.dim]}>
    <Text style={g.saveText}>{busy === 'save' ? 'Saving' : editing ? 'Save household' : person && self ? 'Create + join' : 'Create household'}</Text>
    {busy === 'save' ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="checkmark" size={19} />}
  </SpringPressable>;

  if (mode.kind === 'edit') {
    const canDelete = editing && (isHost || editing.created_by === userId);
    return <CrashPadSheet footer={saveButton} kicker={editing ? 'HOUSEHOLD' : 'NEW HOUSEHOLD'} onClose={onClose} title={editing ? editing.name : 'New household'} visible={visible}>
      {form}
      {isHost ? <>
        <Text style={g.formLabel}>WHO’S IN IT</Text>
        {people.length ? <View style={g.options}>{people.map((item) => {
          const on = members.includes(item.profileId);
          const elsewhere = stay.households.find((house) => house.id === householdOf(stay, item.profileId) && house.id !== editing?.id);
          return <SpringPressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} key={item.profileId} onPress={() => { void Haptics.selectionAsync(); setMembers((current) => on ? current.filter((id) => id !== item.profileId) : [...current, item.profileId]); }} style={[g.pickPerson, on && g.optionOn]}>
            <ProfileAvatar name={item.name} size={32} uri={item.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={g.soloName}>{item.name}</Text>{elsewhere ? <Text numberOfLines={1} style={g.faint}>{on ? `Moves from ${elsewhere.name}` : `In ${elsewhere.name}`}</Text> : null}</View>
            <View style={[g.check, on && g.checkOn]}>{on ? <Ionicons color={colors.inverse} name="checkmark" size={14} /> : null}</View>
          </SpringPressable>;
        })}</View> : <Text style={g.faint}>Guests who join appear here.</Text>}
      </> : null}
      {editing?.room_id ? <Text style={[g.faint, { marginTop: 14 }]}>Sleeping in {stay.rooms.find((room) => room.id === editing.room_id)?.name ?? 'a room'}. New members join that room.</Text> : null}
      {canDelete ? <Pressable accessibilityRole="button" accessibilityState={{ busy: busy === 'delete', disabled: Boolean(busy) }} disabled={Boolean(busy)} onPress={remove} style={g.delete}>{busy === 'delete' ? <ActivityIndicator color="#B3261E" /> : <Ionicons color="#B3261E" name="trash-outline" size={15} />}<Text style={g.deleteText}>Remove household</Text></Pressable> : null}
    </CrashPadSheet>;
  }

  return <CrashPadSheet footer={creating ? saveButton : undefined} kicker={self ? 'YOUR HOUSEHOLD' : 'MOVE GUEST'} onClose={onClose} title={self ? 'Who are you staying with?' : `Move ${firstName(person!.name)}`} visible={visible}>
    <Text style={g.sheetIntro}>{self ? 'Group up with the people you’re staying with so the host can room you together.' : 'Put them with the people they’re staying with. Allocating a household rooms everyone at once.'}</Text>
    {stay.households.length ? <View style={g.options}>
      {stay.households.map((house) => {
        const inside = people.filter((item) => householdOf(stay, item.profileId) === house.id);
        const on = current === house.id;
        return <SpringPressable accessibilityState={{ selected: on }} disabled={Boolean(busy)} key={house.id} onPress={() => { void Haptics.selectionAsync(); if (on) onClose(); else void join(house.id); }} style={[g.option, on && g.optionOn]}>
          <View style={g.faces}>{inside.slice(0, 3).map((item, index) => <View key={item.profileId} style={[g.face, index > 0 && { marginLeft: -10 }]}><ProfileAvatar name={item.name} size={30} uri={item.avatar} /></View>)}{!inside.length ? <View style={g.houseIcon}><Ionicons color={colors.ink} name="home-outline" size={15} /></View> : null}</View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={g.optionName}>{house.name}</Text>
            <Text numberOfLines={1} style={g.optionMeta}>{plural(householdSize(stay, house), 'person', 'people')}{inside.length ? ` · ${inside.map((item) => firstName(item.name)).join(', ')}` : ''}</Text>
          </View>
          {busy === house.id ? <ActivityIndicator color={colors.ink} /> : on ? <View style={g.tick}><Ionicons color={colors.inverse} name="checkmark" size={14} /></View> : <Text style={g.joinText}>{self ? 'Join' : 'Move'}</Text>}
        </SpringPressable>;
      })}
    </View> : null}
    {current ? <SpringPressable disabled={Boolean(busy)} onPress={() => void join(null)} style={g.unallocate}>{busy === 'none' ? <ActivityIndicator color={colors.muted} /> : <Ionicons color={colors.muted} name="person-outline" size={16} />}<Text style={g.unallocateText}>{self ? 'I’m on my own' : 'Not in a household'}</Text></SpringPressable> : null}
    {creating ? <>
      <Text style={[g.formLabel, { marginTop: stay.households.length ? 20 : 6 }]}>{stay.households.length ? 'OR START A NEW ONE' : 'START A HOUSEHOLD'}</Text>
      {form}
    </> : <SpringPressable onPress={() => { void Haptics.selectionAsync(); setCreating(true); }} style={g.newHouse}><Ionicons color={colors.ink} name="add" size={16} /><Text style={g.smallText}>Start a new household</Text></SpringPressable>}
  </CrashPadSheet>;
}

// ---------------------------------------------------------------------------------------------------
// Guest: your room + household

export function YourRoomCard({ room, roommates, extras, compact = false }: { room: HostRoom; roommates: StayPerson[]; extras: Array<{ name: string; count: number }>; compact?: boolean }) {
  const beds = bedSummary(room.beds);
  const sharing = [...roommates.map((person) => firstName(person.name)), ...extras.map((item) => `${item.count} from ${item.name}`)];
  return <View style={y.card}>
    <View style={[y.hero, compact && y.heroCompact]}>
      {room.photo_url ? <Image accessibilityLabel={`${room.name} photo`} cachePolicy="memory-disk" contentFit="cover" source={{ uri: room.photo_url }} style={StyleSheet.absoluteFill} transition={220} />
        : <LinearGradient colors={['#2A2A27', colors.ink]} style={[StyleSheet.absoluteFill, y.heroEmpty]}><Ionicons color="#FFFFFF22" name="bed" size={compact ? 64 : 96} /></LinearGradient>}
      <LinearGradient colors={['rgba(17,17,15,0)', 'rgba(17,17,15,0.78)']} style={y.shade} />
      <View style={y.badge}><Ionicons color={colors.ink} name="key" size={11} /><Text style={y.badgeText}>YOUR ROOM</Text></View>
      <View style={y.heroCopy}>
        <Text numberOfLines={2} style={[y.name, compact && y.nameCompact]}>{room.name}</Text>
        {room.location ? <View style={y.locationRow}><Ionicons color="#FFFFFFCC" name="navigate" size={11} /><Text numberOfLines={1} style={y.location}>{room.location}</Text></View> : null}
      </View>
    </View>
    {compact ? null : <View style={y.body}>
      <View style={y.chips}>
        {beds ? <View style={y.chip}><Ionicons color={colors.ink} name="bed-outline" size={14} /><Text style={y.chipText}>{beds}</Text></View> : null}
        <View style={y.chip}><Ionicons color={colors.ink} name="people-outline" size={14} /><Text style={y.chipText}>Sleeps {room.sleeps}</Text></View>
      </View>
      {room.notes ? <View style={y.notes}><Ionicons color={colors.muted} name="information-circle-outline" size={16} style={{ marginTop: 1 }} /><Text selectable style={y.notesText}>{room.notes}</Text></View> : null}
      <View style={y.sharing}>
        {roommates.length ? <View style={y.faces}>{roommates.slice(0, 4).map((person, index) => <View key={person.profileId} style={[y.face, index > 0 && { marginLeft: -9 }]}><ProfileAvatar name={person.name} size={28} uri={person.avatar} /></View>)}</View> : <View style={y.soloIcon}><Ionicons color={colors.ink} name="moon-outline" size={14} /></View>}
        <Text numberOfLines={2} style={y.sharingText}>{sharing.length ? `Sharing with ${listJoin(sharing)}` : 'All yours tonight'}</Text>
      </View>
    </View>}
  </View>;
}

function listJoin(items: string[]) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function GuestHouseholdCard({ stay, people, userId, onChoose, onEdit, disabled }: { stay: CrashPadStay; people: StayPerson[]; userId: string; onChoose: () => void; onEdit: (household: Household) => void; disabled?: boolean }) {
  const household = stay.households.find((house) => house.id === householdOf(stay, userId)) ?? null;
  if (!household) return <Entrance delay={100}><SpringPressable accessibilityRole="button" disabled={disabled} onPress={onChoose} style={y.prompt}>
    <View style={y.promptIcon}><Ionicons color={colors.ink} name="people-outline" size={18} /></View>
    <View style={{ flex: 1 }}>
      <Text style={y.promptTitle}>Staying with family or friends?</Text>
      <Text style={y.promptBody}>{stay.households.length ? `Join ${listJoin(stay.households.slice(0, 2).map((house) => house.name))}${stay.households.length > 2 ? ' or another' : ''}, or start your own.` : 'Start a household so you’re roomed together. Add kids too.'}</Text>
    </View>
    <WiggleIcon color={colors.ink} name="arrow-forward" size={17} />
  </SpringPressable></Entrance>;
  const inside = people.filter((person) => householdOf(stay, person.profileId) === household.id && person.profileId !== userId);
  return <Entrance delay={100}><View style={y.house}>
    <View style={y.houseIcon}><Ionicons color={colors.ink} name="home-outline" size={16} /></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={y.houseKicker}>YOUR HOUSEHOLD</Text>
      <Text numberOfLines={1} style={y.houseName}>{household.name}</Text>
      <Text numberOfLines={1} style={y.houseMeta}>{plural(householdSize(stay, household), 'person', 'people')}{inside.length ? ` · with ${listJoin(inside.map((person) => firstName(person.name)))}` : ''}{household.extra_people ? ` · ${household.extra_people} without the app` : ''}</Text>
    </View>
    <SpringPressable accessibilityLabel={`Edit ${household.name}`} disabled={disabled} hitSlop={4} onPress={() => onEdit(household)} style={y.houseButton}><Ionicons color={colors.ink} name="create-outline" size={15} /></SpringPressable>
    <SpringPressable accessibilityLabel={`Change household, now ${household.name}`} disabled={disabled} hitSlop={4} onPress={onChoose} style={y.houseButtonWide}><Text style={y.houseButtonText}>Change</Text></SpringPressable>
  </View></Entrance>;
}

/** Roommates and extra headcount sharing a guest's room, for the "Your room" card. */
export function roomCompany(stay: CrashPadStay, people: StayPerson[], userId: string, roomId: string) {
  const roommates = people.filter((person) => person.profileId !== userId && roomOf(stay, person.profileId) === roomId);
  const extras = stay.households.filter((house) => house.room_id === roomId && house.extra_people > 0).map((house) => ({ name: house.name, count: house.extra_people }));
  return { roommates, extras };
}

const g = StyleSheet.create({
  dim: { opacity: .5 },
  pressed: { opacity: .7 },
  card: { borderRadius: 20, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  headTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  headMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  headChip: { minHeight: 34, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  headChipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10.5 },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, minWidth: 0, borderRadius: 15, backgroundColor: colors.surface, paddingHorizontal: 11, paddingVertical: 10 },
  statValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -.6 },
  statLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 9.5, marginTop: 1 },
  alert: { minHeight: 40, borderRadius: 13, backgroundColor: AMBER.bg, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  alertDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: AMBER.dot },
  alertText: { flex: 1, color: AMBER.ink, fontFamily: fonts.semibold, fontSize: 11 },
  alertLink: { color: AMBER.ink, fontFamily: fonts.bold, fontSize: 11, textDecorationLine: 'underline' },
  empty: { gap: 10 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 18 },
  emptyButton: { alignSelf: 'flex-start', minHeight: 38, borderRadius: 13, backgroundColor: colors.surface, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  smallText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11.5 },
  house: { borderRadius: 18, backgroundColor: colors.surface, padding: 12, gap: 10 },
  houseUnallocated: { borderWidth: 1, borderColor: AMBER.line, backgroundColor: '#FFFBF4' },
  houseHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  houseName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  houseMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  member: { maxWidth: '100%', minHeight: 34, borderRadius: 12, backgroundColor: colors.canvas, paddingLeft: 4, paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  memberName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 11 },
  memberRoom: { flexShrink: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 10 },
  faint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15 },
  houseActions: { flexDirection: 'row', gap: 6 },
  allocate: { minHeight: 40, borderRadius: 13, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  allocateQuiet: { backgroundColor: colors.canvas },
  allocateText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11.5 },
  allocateTextQuiet: { color: colors.ink },
  iconAction: { width: 40, height: 40, borderRadius: 13, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  needPill: { maxWidth: '50%', minHeight: 28, borderRadius: 10, backgroundColor: AMBER.bg, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  needText: { color: AMBER.ink, fontFamily: fonts.semibold, fontSize: 10 },
  roomPill: { maxWidth: '50%', minHeight: 28, borderRadius: 10, backgroundColor: colors.canvas, paddingLeft: 4, paddingRight: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  roomPillText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  group: { gap: 6 },
  groupLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 4 },
  solo: { minHeight: 56, borderRadius: 16, backgroundColor: colors.surface, paddingLeft: 8, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 9 },
  soloUnallocated: { borderWidth: 1, borderColor: AMBER.line, backgroundColor: '#FFFBF4' },
  soloWho: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9 },
  soloName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  soloMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 1 },
  soloAllocate: { minHeight: 40, borderRadius: 13, backgroundColor: colors.ink, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  soloAllocateText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  newHouse: { minHeight: 44, borderRadius: 15, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CFCFC9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2 },
  roomRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  roomTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roomName: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  roomCount: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.surfacePressed, overflow: 'hidden', marginTop: 6 },
  barFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: colors.ink },
  barNext: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#9C9D97' },
  roomWho: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 5 },
  sheetIntro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 4, marginBottom: 14 },
  options: { gap: 7 },
  option: { minHeight: 72, borderRadius: 19, borderWidth: 1, borderColor: colors.line, paddingLeft: 8, paddingRight: 12, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 11 },
  optionOn: { borderColor: colors.ink, backgroundColor: colors.surface },
  optionName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  optionMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, marginTop: 2 },
  capacity: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1 },
  capacityText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9.5, marginTop: 6 },
  tick: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  unallocate: { minHeight: 46, borderRadius: 15, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 4 },
  unallocateText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11.5 },
  manage: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  manageText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, textDecorationLine: 'underline' },
  faces: { flexDirection: 'row', alignItems: 'center', minWidth: 30 },
  face: { borderRadius: 16, borderWidth: 2, borderColor: colors.canvas },
  houseIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  joinText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  form: { gap: 4 },
  formLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 6, marginBottom: 6 },
  nameInput: { minHeight: 50, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, paddingVertical: 8 },
  extraRow: { minHeight: 64, borderRadius: 18, borderWidth: 1, borderColor: colors.line, paddingLeft: 14, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 6 },
  extraTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  pickPerson: { minHeight: 54, borderRadius: 16, borderWidth: 1, borderColor: colors.line, paddingLeft: 8, paddingRight: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: '#D5D5D0', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  delete: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 12 },
  deleteText: { color: '#B3261E', fontFamily: fonts.semibold, fontSize: 12 },
  save: { minHeight: 56, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});

const y = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  hero: { aspectRatio: 16 / 10, maxHeight: 300, backgroundColor: colors.ink, justifyContent: 'flex-end' },
  heroCompact: { aspectRatio: 2.4 },
  heroEmpty: { alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  badge: { position: 'absolute', top: 12, left: 12, minHeight: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.94)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  badgeText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.3 },
  heroCopy: { paddingHorizontal: 16, paddingBottom: 14 },
  name: { color: '#FFFFFF', fontFamily: fonts.regular, fontSize: 30, lineHeight: 38, letterSpacing: -1.2 },
  nameCompact: { fontSize: 22, lineHeight: 29, letterSpacing: -.8 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  location: { flexShrink: 1, color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 11 },
  body: { padding: 14, gap: 11 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 32, borderRadius: 11, backgroundColor: colors.surface, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  chipText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  notes: { flexDirection: 'row', gap: 8 },
  notesText: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 19 },
  sharing: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: 11 },
  faces: { flexDirection: 'row' },
  face: { borderRadius: 16, borderWidth: 2, borderColor: colors.canvas },
  soloIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  sharingText: { flex: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 11, lineHeight: 16 },
  prompt: { minHeight: 72, borderRadius: 20, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 16 },
  promptIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  promptTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  promptBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 2 },
  house: { minHeight: 72, borderRadius: 20, borderWidth: 1, borderColor: colors.line, paddingLeft: 16, paddingRight: 8, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  houseIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  houseKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7.5, letterSpacing: 1.2 },
  houseName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, marginTop: 2 },
  houseMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 1 },
  houseButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  houseButtonWide: { minHeight: 36, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  houseButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
});
