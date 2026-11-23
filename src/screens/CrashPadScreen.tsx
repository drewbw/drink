import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import QRCode from 'react-native-qrcode-svg';
import { ActivityIndicator, Linking, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated, { Extrapolation, FadeIn, FadeOut, interpolate, LinearTransition, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { AmenityRequestSheet, GuestAmenityRequests, HostAmenityInbox } from '../components/CrashPadAmenities';
import { CrashPadAnnouncements, SkeletonBlock } from '../components/CrashPadAnnouncements';
import { CrashPadForm } from '../components/CrashPadForm';
import { AllocateSheet, GuestHouseholdCard, GuestsPanel, HouseholdSheet, RoomsPanel, YourRoomCard, roomCompany, stayPeople, type AllocationSubject, type HouseholdMode } from '../components/CrashPadGuests';
import { RoomEditorSheet, RoomPicker, RoomsLibrarySheet, useMyRooms } from '../components/CrashPadRooms';
import { CrashPadSheet } from '../components/CrashPadSheet';
import { CrashPadSign } from '../components/CrashPadSign';
import { CrashPadThanks } from '../components/CrashPadThanks';
import { EventCode } from '../components/EventCode';
import { LiquidSegmentedControl } from '../components/LiquidSegmentedControl';
import { TabSwap } from '../components/LiquidPager';
import { LoadFailure } from '../components/LoadFailure';
import { Entrance, IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import {
  ESSENTIALS, copyText, defaultStayDraft, dialable, getProfileCard, getStayDetails, rememberCrashPad, saveStayDetails, stayTime, wifiQrValue,
  type CrashPadHost, type StayDetails, type StayDraft,
} from '../lib/crashPad';
import { amenityChoices, requestAmenities, setAmenityStatus, useAmenityRequests, type AmenityRequest } from '../lib/crashPadAmenities';
import { EMPTY_STAY, getCrashPadStay, plural, roomOccupancy, setCrashPadRooms, type CrashPadStay, type HostRoom } from '../lib/crashPadRooms';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { endEvent, getEvent, leaveEvent, type DrinkEvent, type EventPerson } from '../lib/events';
import { createInviteUrl, getEventInvites, type EventInvite } from '../lib/invites';
import { useReducedMotion } from '../lib/motionPreferences';
import { withTimeout } from '../lib/network';
import { supabase } from '../lib/supabase';
import { goBackSafely, goHomeSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'CrashPad'>;
type Avatars = Record<string, string | null>;
type IconName = keyof typeof Ionicons.glyphMap;
type HostTab = 'overview' | 'guests' | 'rooms';
const HOST_TABS: readonly HostTab[] = ['overview', 'guests', 'rooms'];

const GUTTER = 24;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const success = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };

function openDirections(address: string) {
  const query = encodeURIComponent(address);
  void Linking.openURL(Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${query}` : `https://www.google.com/maps/dir/?api=1&destination=${query}`).catch(() => undefined);
}

/** A notification can re-point this route at another Stayover in place; remount so nothing from the last one shows. */
export function CrashPadScreen(props: Props) {
  return <CrashPadContent key={props.route.params.eventId} {...props} />;
}

function CrashPadContent({ navigation, route }: Props) {
  const { eventId } = route.params;
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [people, setPeople] = useState<EventPerson[]>([]);
  const [avatars, setAvatars] = useState<Avatars>({});
  const [details, setDetails] = useState<StayDetails | null>(null);
  const [stay, setStay] = useState<CrashPadStay>(EMPTY_STAY);
  const [host, setHost] = useState<CrashPadHost | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [invites, setInvites] = useState<EventInvite[]>([]);
  const [invitesReady, setInvitesReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(Boolean(route.params.edit));
  const [inviting, setInviting] = useState(false);
  const [signing, setSigning] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [tab, setTab] = useState<HostTab>('overview');
  const [allocation, setAllocation] = useState<{ subject: AllocationSubject | null; open: boolean }>({ subject: null, open: false });
  const [household, setHouseholdSheet] = useState<{ mode: HouseholdMode | null; open: boolean }>({ mode: null, open: false });
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [requesting, setRequesting] = useState(false);
  /** The host's first name once a guest has left: shows the thank-you sheet. */
  const [thanks, setThanks] = useState<string | null>(null);
  const amenities = useAmenityRequests(eventId, true);
  const version = useRef(0);
  rememberCrashPad(eventId);

  const reloadStay = useCallback(async () => {
    try { setStay(await getCrashPadStay(eventId)); } catch { /* Keep what's on screen; pull to refresh retries. */ }
  }, [eventId]);

  const load = useCallback(async () => {
    const current = ++version.current;
    setLoadError(false);
    try {
      // Rooms load with the event so "Your room" never pops in after the page has settled.
      const [{ event: nextEvent, people: roster, currentUserId }, stayDetails, rooms] = await withTimeout(Promise.all([
        getEvent(eventId), getStayDetails(eventId), getCrashPadStay(eventId).catch(() => null),
      ]));
      if (current !== version.current) return;
      setEvent(nextEvent); setPeople(roster); setUserId(currentUserId); setDetails(stayDetails);
      if (rooms) setStay(rooms);
      setLoading(false); setRefreshing(false);
      const ids = roster.flatMap((person) => person.user_id ? [person.user_id] : []);
      const [hostCard, profiles, links] = await Promise.allSettled([
        getProfileCard(nextEvent.owner_id),
        supabase && ids.length ? supabase.from('profiles').select('id,avatar_url').in('id', ids) : Promise.resolve({ data: [] }),
        getEventInvites(eventId),
      ]);
      if (current !== version.current) return;
      if (hostCard.status === 'fulfilled') setHost(hostCard.value);
      // PostgREST resolves (never rejects) on failure: an errored read must not wipe every avatar.
      if (profiles.status === 'fulfilled' && !('error' in profiles.value && profiles.value.error)) setAvatars(Object.fromEntries(((profiles.value.data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((row) => [row.id, row.avatar_url])));
      if (links.status === 'fulfilled') setInvites(links.value);
      setInvitesReady(true);
      if (!rooms) void reloadStay();
    } catch {
      if (current === version.current) { setLoadError(true); setLoading(false); setRefreshing(false); }
    }
  }, [eventId, reloadStay]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const refreshAmenities = amenities.refresh;

  const sendAmenityRequest = async ({ id, items, note }: { id: string; items: string[]; note: string }) => {
    if (!userId) throw new Error('Please sign in again.');
    try {
      const row = await requestAmenities({ id, eventId, guestId: userId, items, note });
      if (row) amenities.upsert(row);
      void refreshAmenities();
    } catch (error) { throw new Error(errorText(error)); }
  };

  /** Optimistic: the card moves on straight away; a failed save reloads the truth. */
  const moveAmenity = async (request: AmenityRequest, next: 'on_the_way' | 'delivered' | 'cancelled') => {
    const at = new Date().toISOString();
    amenities.patch(request.id, { status: next, updated_at: at, ...(next === 'on_the_way' ? { on_the_way_at: at } : next === 'delivered' ? { delivered_at: at } : { cancelled_at: at }) });
    try { await setAmenityStatus(request.id, next); }
    catch (error) { Alert.alert(next === 'cancelled' ? 'Couldn’t cancel' : 'Couldn’t update the request', errorText(error)); }
    finally { void refreshAmenities(); }
  };
  /**
   * "Mark as delivered" saves straight away while the card plays its delivered moment; the inbox only
   * moves the row to the delivered list once the card has collapsed. The server sends the guest's push.
   */
  const deliverAmenity = async (request: AmenityRequest) => {
    try { await setAmenityStatus(request.id, 'delivered'); return true; }
    catch (error) { Alert.alert('Couldn’t mark it delivered', errorText(error)); void refreshAmenities(); return false; }
  };
  const settleDeliveredAmenity = (request: AmenityRequest) => {
    const at = new Date().toISOString();
    amenities.patch(request.id, { status: 'delivered', updated_at: at, delivered_at: request.delivered_at ?? at });
    void refreshAmenities();
  };
  const cancelAmenity = (request: AmenityRequest) => {
    void Haptics.selectionAsync().catch(() => undefined);
    Alert.alert('Cancel this request?', 'Your host won’t need to bring it.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => void moveAmenity(request, 'cancelled') },
    ]);
  };

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const isHost = Boolean(event && userId && event.owner_id === userId);
  const ended = event?.status === 'completed' || event?.status === 'cancelled';
  const copy = (key: string, value: string) => { copyText(value); success(); setCopied(key); };
  const openChat = (peerId: string) => { void Haptics.selectionAsync().catch(() => undefined); navigation.navigate('Chat', { peerId }); };

  const toggleEssential = async (key: string) => {
    if (!isHost || !event) return;
    const base: StayDraft = details ?? { ...defaultStayDraft(new Date(event.starts_at)), essentials: [] };
    const essentials = base.essentials.includes(key) ? base.essentials.filter((item) => item !== key) : [...base.essentials, key];
    void Haptics.selectionAsync();
    setDetails((current) => current ? { ...current, essentials } : current);
    try { setDetails(await saveStayDetails(event.id, { ...base, essentials })); }
    catch (error) { Alert.alert('Could not update', errorText(error)); void load(); }
  };

  /** Optimistic: the card shows the new address straight away; a failed save puts the old one back. */
  const saveAddress = async (address: string) => {
    if (!isHost || !event) return;
    const before = details;
    const base: StayDraft = details ?? defaultStayDraft(new Date(event.starts_at));
    const next = address.trim() || null;
    setAddressOpen(false);
    setDetails((current) => current ? { ...current, address: next } : current);
    success();
    try { setDetails(await saveStayDetails(event.id, { ...base, address: next })); }
    catch (error) { setDetails(before); Alert.alert('Couldn’t save the address', errorText(error)); }
  };

  /** Offer or withdraw a room in this Crash Pad; withdrawing an occupied room asks first. */
  const toggleOffered = (room: HostRoom, on: boolean) => new Promise<void>((resolve) => {
    if (!event) { resolve(); return; }
    const ids = on ? [...stay.rooms.map((item) => item.id), room.id] : stay.rooms.filter((item) => item.id !== room.id).map((item) => item.id);
    const apply = async () => {
      try { await setCrashPadRooms(event.id, ids); void Haptics.selectionAsync(); await reloadStay(); }
      catch (error) { Alert.alert('Couldn’t update the rooms', errorText(error)); }
      finally { resolve(); }
    };
    const used = roomOccupancy(stay, room.id);
    if (!on && used) {
      Alert.alert(`Stop offering ${room.name}?`, `${plural(used, 'person is', 'people are')} in it. They’ll need a new room.`, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
        { text: 'Stop offering', style: 'destructive', onPress: () => void apply() },
      ]);
      return;
    }
    void apply();
  });

  const finish = () => {
    if (!event) return;
    const run = async () => {
      setBusy(true);
      try {
        if (isHost) { await endEvent(event.id); success(); goHomeSafely(navigation); return; }
        await leaveEvent(event.id);
        // Only after the leave succeeds: thank the guest, then Done (or dismissing) goes Home.
        setRequesting(false);
        setThanks(firstName(host?.display_name?.trim() || people.find((person) => person.user_id === event.owner_id)?.name || 'Your host'));
      } catch (error) { Alert.alert(isHost ? 'Could not end the Stayover' : 'Could not leave', errorText(error)); }
      finally { setBusy(false); }
    };
    Alert.alert(isHost ? 'End this Stayover?' : 'Leave this Stayover?', isHost ? 'Guests lose access to the Wi-Fi, address and house notes.' : 'You’ll lose access to the Wi-Fi, address and house notes.', [
      { text: 'Cancel', style: 'cancel' },
      { text: isHost ? 'End Stayover' : 'Leave', style: 'destructive', onPress: () => void run() },
    ]);
  };

  const thanksSheet = <CrashPadThanks hostName={thanks ?? ''} onDone={() => goHomeSafely(navigation)} visible={thanks !== null} />;
  if (loading) return <LoadingSkeleton onBack={() => goBackSafely(navigation)} />;
  if (thanks !== null && (loadError || !event)) return <View style={styles.screen}>{thanksSheet}</View>;
  if (loadError || !event) return <LoadFailure message="This Stayover couldn’t be loaded. You may no longer be a guest." onBack={() => goBackSafely(navigation)} onRetry={() => { setLoading(true); void load(); }} />;

  const hostName = host?.display_name?.trim() || people.find((person) => person.user_id === event.owner_id)?.name || 'Your host';
  const hostFirst = firstName(hostName);
  const provided = ESSENTIALS.filter((item) => details?.essentials.includes(item.key));
  const custom = (details?.essentials ?? []).filter((key) => !ESSENTIALS.some((item) => item.key === key));
  const guests = people.filter((person) => person.user_id !== event.owner_id);
  const stayers = stayPeople(people, event.owner_id, avatars);
  const hasHouse = Boolean(details?.door_code || details?.parking_notes || details?.house_rules);
  const guestInvite = invites.find((invite) => invite.role === 'guest') ?? null;
  const inviteUrl = guestInvite ? createInviteUrl(guestInvite.token, 'guest') : null;
  const myRoomId = userId ? stay.guests.find((guest) => guest.profile_id === userId)?.room_id ?? null : null;
  const myRoom = stay.rooms.find((room) => room.id === myRoomId) ?? null;
  const company = myRoom && userId ? roomCompany(stay, stayers, userId, myRoom.id) : null;
  const openAllocate = (subject: AllocationSubject) => setAllocation({ subject, open: true });
  const openHousehold = (mode: HouseholdMode) => setHouseholdSheet({ mode, open: true });
  const me = stayers.find((person) => person.profileId === userId) ?? null;
  const wifiValue = details?.wifi_password || details?.wifi_name || null;
  const needsRoom = stayers.filter((person) => !stay.guests.find((guest) => guest.profile_id === person.profileId)?.room_id).length;
  const view: HostTab = isHost ? tab : 'overview';
  const hostPhone = details?.host_phone?.trim() || null;
  const dial = (scheme: 'tel' | 'sms', phone: string) => { void Haptics.selectionAsync().catch(() => undefined); void Linking.openURL(`${scheme}:${dialable(phone)}`).catch(() => Alert.alert('Couldn’t open', scheme === 'tel' ? 'This device can’t make calls.' : 'This device can’t send texts.')); };

  const secondary: Array<{ key: string; icon: IconName; label: string; onPress: () => void; disabled?: boolean }> = isHost
    ? ended ? [] : [
      { key: 'announce', icon: 'megaphone-outline', label: 'Post update', onPress: () => setAnnouncing(true) },
      { key: 'sign', icon: 'print-outline', label: 'Print sign', onPress: () => setSigning(true), disabled: !inviteUrl },
    ]
    : [
      ...(wifiValue ? [{ key: 'wifi', icon: (copied === 'wifi' ? 'checkmark' : 'wifi-outline') as IconName, label: copied === 'wifi' ? 'Copied' : details?.wifi_password ? 'Copy Wi-Fi' : 'Copy network', onPress: () => copy('wifi', wifiValue) }] : []),
      ...(details?.address ? [{ key: 'directions', icon: 'navigate-outline' as IconName, label: 'Directions', onPress: () => openDirections(details.address!) }] : []),
      ...(!ended && userId ? [{ key: 'request', icon: 'gift-outline' as IconName, label: 'Request something', onPress: () => { void Haptics.selectionAsync().catch(() => undefined); setRequesting(true); } }] : []),
    ];
  // Three guest actions don't fit on one line: "Request something" takes its own row.
  const wideRequest = secondary.length === 3;
  const amenityPeople = Object.fromEntries(stayers.map((person) => [person.profileId, { name: person.name, avatar: person.avatar }]));
  const showInbox = isHost && (!ended || Boolean(amenities.requests?.length));

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    {thanksSheet}
    <EditSheet event={event} details={details} offered={stay.rooms} stay={stay} onClose={() => setEditing(false)} onSaved={(next, title) => { setDetails(next); setEvent((current) => current ? { ...current, title } : current); setEditing(false); void reloadStay(); }} visible={editing && isHost} />
    {isHost ? <AddressSheet initial={details?.address ?? ''} onClose={() => setAddressOpen(false)} onSave={(address) => void saveAddress(address)} visible={addressOpen} /> : null}
    <InviteSheet code={event.join_code} ready={invitesReady} onClose={() => setInviting(false)} onSign={() => setSigning(true)} title={event.title} url={inviteUrl} visible={inviting} />
    <CrashPadSign address={details?.address ?? null} code={event.join_code} contacts={[{ name: hostName, phone: details?.host_phone ?? '' }, { name: details?.emergency_name ?? '', phone: details?.emergency_phone ?? '' }]} hostName={hostName} onClose={() => setSigning(false)} title={event.title} url={inviteUrl} visible={signing} wifiName={details?.wifi_name ?? null} />
    {isHost ? <>
      <RoomsLibrarySheet occupancy={(id) => roomOccupancy(stay, id)} offered={stay.rooms.map((room) => room.id)} onClose={() => setRoomsOpen(false)} onRoomsChanged={() => void reloadStay()} onToggleOffered={toggleOffered} visible={roomsOpen} />
      <AllocateSheet eventId={event.id} onClose={() => setAllocation((current) => ({ ...current, open: false }))} onDone={() => { setAllocation((current) => ({ ...current, open: false })); void reloadStay(); }} onRooms={() => setRoomsOpen(true)} people={stayers} stay={stay} subject={allocation.subject} visible={allocation.open} />
    </> : null}
    {!isHost ? <AmenityRequestSheet choices={amenityChoices(details?.essentials ?? [], ESSENTIALS.map((item) => item.key))} hostName={hostName} onClose={() => setRequesting(false)} onSend={sendAmenityRequest} visible={requesting} /> : null}
    <HouseholdSheet eventId={event.id} isHost={isHost} mode={household.mode} onClose={() => setHouseholdSheet((current) => ({ ...current, open: false }))} onDone={() => { setHouseholdSheet((current) => ({ ...current, open: false })); void reloadStay(); }} people={stayers} stay={stay} userId={userId} visible={household.open} />

    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl onRefresh={() => { setRefreshing(true); void load(); }} refreshing={refreshing} tintColor={colors.ink} />} showsVerticalScrollIndicator={false}>
      {/* Not sticky: the header scrolls away with everything else. */}
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="chevron-down" onPress={() => goBackSafely(navigation)} size={22} style={styles.headerButton} />
        <Text style={styles.wordmark}>STAYOVER</Text>
        {isHost && !ended ? <IconButton accessibilityLabel="Edit stay details" color={colors.ink} name="create-outline" onPress={() => setEditing(true)} size={20} style={styles.headerButton} /> : <View style={styles.headerButton} />}
      </View>
      {/* Hero: what, who, when. */}
      <Entrance delay={0} distance={12} style={{ marginTop: 8 }}>
        <View style={styles.kickerRow}><Ionicons color={colors.muted} name="bed-outline" size={14} /><Text style={styles.overline}>{ended ? 'CHECKED OUT' : isHost ? 'YOU’RE HOSTING' : 'STAYING OVER'}</Text></View>
        <Text accessibilityRole="header" style={styles.title}>{event.title}</Text>
        <View style={styles.hostRow}>
          <ProfileAvatar name={hostName} size={32} uri={host?.avatar_url} />
          <Text numberOfLines={1} style={styles.hostLine}>{isHost ? <>Hosted by you <Text style={styles.muted}>· {plural(guests.length, 'guest')}</Text></> : <><Text style={styles.muted}>Hosted by </Text>{hostName}</>}</Text>
        </View>
        <View style={styles.dates}>
          <DateHalf icon="log-in-outline" label="CHECK-IN" value={stayTime(details?.check_in_at ?? event.starts_at)} />
          <View style={styles.datesDivider} />
          <DateHalf icon="log-out-outline" label="CHECK-OUT" value={stayTime(details?.check_out_at)} />
        </View>
      </Entrance>

      {/* Primary actions. */}
      <Entrance delay={40} distance={12} style={styles.actions}>
        {isHost
          ? <SpringPressable accessibilityRole="button" disabled={ended} onPress={() => setInviting(true)} style={[styles.primary, ended && styles.dim]}><Ionicons color={colors.inverse} name="person-add-outline" size={18} /><Text numberOfLines={1} style={styles.primaryText}>Invite guests</Text></SpringPressable>
          : <SpringPressable accessibilityHint="Opens a chat with your host" accessibilityLabel={`Message ${hostName}`} accessibilityRole="button" onPress={() => openChat(event.owner_id)} style={styles.primary}><Ionicons color={colors.inverse} name="chatbubble" size={17} /><Text numberOfLines={1} style={styles.primaryText}>Message {hostFirst}</Text></SpringPressable>}
        {secondary.length ? <View style={styles.secondaryRow}>{secondary.map((item) => <SpringPressable accessibilityLabel={item.label} accessibilityRole="button" containerStyle={[styles.secondaryWrap, wideRequest && item.key === 'request' && styles.secondaryWide]} disabled={item.disabled} key={item.key} onPress={item.onPress} style={[styles.secondary, item.disabled && styles.dim]}>
          <Ionicons color={colors.ink} name={item.icon} size={16} /><Text numberOfLines={1} style={styles.secondaryText}>{item.label}</Text>
        </SpringPressable>)}</View> : null}
      </Entrance>

      {hostPhone ? <Entrance delay={60} distance={12} style={styles.contactWrap}>
        <HostContact isHost={isHost} name={isHost ? 'Your number' : hostName} onCall={() => dial('tel', hostPhone)} onEdit={isHost && !ended ? () => setEditing(true) : undefined} onText={() => dial('sms', hostPhone)} phone={hostPhone} uri={host?.avatar_url ?? null} />
      </Entrance> : null}

      {isHost ? <Entrance delay={80} distance={12} style={styles.tabs}>
        <LiquidSegmentedControl
          accessibilityLabel="Stayover sections"
          activeColor={colors.ink}
          fontSize={12}
          height={40}
          onChange={(next) => { setTab(next); void Haptics.selectionAsync().catch(() => undefined); }}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'guests', label: stayers.length ? `Guests · ${stayers.length}` : 'Guests' },
            { value: 'rooms', label: stay.rooms.length ? `Rooms · ${stay.rooms.length}` : 'Rooms' },
          ]}
          swipe={false}
          thumbColor={colors.canvas}
          value={tab}
        />
      </Entrance> : null}

      <TabSwap index={HOST_TABS.indexOf(view)}>
      {view === 'guests' ? <View style={styles.panel}>
        <GuestsPanel disabled={ended} onAllocate={openAllocate} onHousehold={(house) => openHousehold({ kind: 'edit', household: house })} onInvite={() => setInviting(true)} onMessage={(person) => openChat(person.profileId)} onMove={(person) => openHousehold({ kind: 'move', person })} onRooms={() => setRoomsOpen(true)} people={stayers} stay={stay} />
        <Text style={styles.hint}>Tap a guest to message them, allocate a room or move them between households.</Text>
      </View> : null}

      {view === 'rooms' ? <View style={styles.panel}><RoomsPanel onRooms={() => setRoomsOpen(true)} people={stayers} stay={stay} /></View> : null}

      {view === 'overview' ? <>
        {/* Guest: where you're sleeping, who with. */}
        {!isHost && (myRoom || stay.rooms.length || (me && !ended)) ? <View style={styles.section}>
          <SectionHead title="Your room" />
          <View style={styles.stack}>
            {myRoom && company ? <Entrance delay={100} distance={12}><YourRoomCard extras={company.extras} room={myRoom} roommates={company.roommates} /></Entrance>
              : stay.rooms.length && !ended ? <Entrance delay={100} distance={12}><View style={styles.waiting}><Ionicons color={colors.muted} name="time-outline" size={18} /><Text style={styles.waitingText}>{hostFirst} is sorting the rooms. You’ll get a notification when yours is ready.</Text></View></Entrance> : null}
            {me && userId && !ended ? <GuestHouseholdCard onChoose={() => openHousehold({ kind: 'move', person: me })} onEdit={(house) => openHousehold({ kind: 'edit', household: house })} people={stayers} stay={stay} userId={userId} /> : null}
          </View>
        </View> : null}

        {isHost && !ended && needsRoom && stay.rooms.length ? <Entrance delay={100} distance={12} style={styles.section}>
          <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setTab('guests'); }} style={[styles.card, styles.emptyRow]}>
            <View style={styles.nudgeDot} />
            <Text style={[styles.label, styles.flex]}>{plural(needsRoom, 'guest')} still {needsRoom === 1 ? 'needs' : 'need'} a room</Text>
            <Text style={styles.link}>Allocate</Text>
          </SpringPressable>
        </Entrance> : null}

        {showInbox ? <Entrance delay={110} distance={12} style={styles.section}>
          <HostAmenityInbox ended={ended} failed={amenities.failed} onAdvance={(request, next) => void moveAmenity(request, next)} onDeliver={deliverAmenity} onDelivered={settleDeliveredAmenity} people={amenityPeople} requests={amenities.requests} />
        </Entrance> : null}

        {!isHost && amenities.requests?.some((request) => request.status !== 'cancelled') ? <Entrance delay={110} distance={12} style={styles.section}>
          <GuestAmenityRequests ended={ended} hostName={hostName} onCancel={cancelAmenity} onRequest={() => setRequesting(true)} requests={amenities.requests} />
        </Entrance> : null}

        <Entrance delay={120} distance={12} style={styles.section}>
          <CrashPadAnnouncements composing={announcing} ended={ended} eventId={event.id} hostName={hostName} isHost={isHost} onCloseComposer={() => setAnnouncing(false)} onCompose={() => setAnnouncing(true)} viewerId={userId} />
        </Entrance>

        <View style={styles.section}>
          <SectionHead title="Stay details" trailing={isHost && details && !ended ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setEditing(true)}><Text style={styles.link}>Edit</Text></Pressable> : null} />
          <View style={styles.stack}>
            {!details ? isHost
              ? <Entrance delay={140} distance={12}><SpringPressable accessibilityRole="button" disabled={ended} onPress={() => setEditing(true)} style={[styles.card, styles.emptyRow]}><View style={styles.emptyIcon}><Ionicons color={colors.ink} name="sparkles-outline" size={18} /></View><View style={styles.flex}><Text style={styles.label}>Add the stay details</Text><Text style={styles.caption}>Wi-Fi, address, door code and what’s provided.</Text></View><Ionicons color={colors.faint} name="chevron-forward" size={16} /></SpringPressable></Entrance>
              : <Entrance delay={140} distance={12}><View style={[styles.card, styles.emptyRow]}><Ionicons color={colors.faint} name="document-text-outline" size={18} /><Text style={[styles.caption, styles.flex]}>{hostFirst} hasn’t added the stay details yet. Message them if you need anything.</Text></View></Entrance>
              : null}

            {details?.wifi_name ? <DetailCard delay={140} icon="wifi-outline" title="Wi-Fi" trailing={<Pressable accessibilityLabel={showQr ? 'Hide Wi-Fi QR code' : 'Show Wi-Fi QR code'} accessibilityRole="button" hitSlop={8} onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setShowQr((value) => !value); }} style={styles.qrToggle}><Ionicons color={colors.ink} name={showQr ? 'close' : 'qr-code-outline'} size={16} /></Pressable>}>
              <CopyRow copied={copied === 'wifi-name'} label="Network" onPress={() => copy('wifi-name', details.wifi_name!)} value={details.wifi_name} />
              {details.wifi_password ? <CopyRow copied={copied === 'wifi-password'} label="Password" onPress={() => copy('wifi-password', details.wifi_password!)} value={details.wifi_password} /> : <Text style={styles.caption}>Open network, no password.</Text>}
              <ExpandReveal open={showQr}><View style={styles.wifiQr}><QRCode backgroundColor="#FFFFFF" color="#000000" quietZone={8} size={176} value={wifiQrValue(details.wifi_name, details.wifi_password)} /><Text style={styles.caption}>Point a camera here to join</Text></View></ExpandReveal>
            </DetailCard> : null}

            {details?.address ? <DetailCard delay={160} icon="location-outline" title="Address" trailing={isHost && !ended ? <EditPencil label="Edit address" onPress={() => setAddressOpen(true)} /> : null}>
              <Reanimated.Text entering={FadeIn.duration(220)} key={details.address} selectable style={styles.body}>{details.address}</Reanimated.Text>
              <View style={styles.chips}>
                <Chip icon={copied === 'address' ? 'checkmark' : 'copy-outline'} label={copied === 'address' ? 'Copied' : 'Copy'} onPress={() => copy('address', details.address!)} />
                {isHost ? <Chip icon="navigate-outline" label="Directions" onPress={() => openDirections(details.address!)} /> : null}
              </View>
            </DetailCard> : details && isHost && !ended ? <Entrance delay={160} distance={12}>
              <SpringPressable accessibilityRole="button" onPress={() => setAddressOpen(true)} style={[styles.card, styles.emptyRow]}>
                <View style={styles.emptyIcon}><Ionicons color={colors.ink} name="location-outline" size={18} /></View>
                <View style={styles.flex}><Text style={styles.label}>Add the address</Text><Text style={styles.caption}>Guests get directions and can copy it.</Text></View>
                <Ionicons color={colors.faint} name="pencil" size={15} />
              </SpringPressable>
            </Entrance> : null}

            {hasHouse ? <DetailCard delay={180} icon="home-outline" title="House notes">
              {details?.door_code ? <CopyRow copied={copied === 'door'} label="Door code" onPress={() => copy('door', details.door_code!)} value={details.door_code} /> : null}
              {details?.parking_notes ? <Note icon="car-outline" label="Parking" value={details.parking_notes} /> : null}
              {details?.house_rules ? <Note icon="list-outline" label="House rules" value={details.house_rules} /> : null}
            </DetailCard> : null}

            {details?.sleeping_notes ? <DetailCard delay={200} icon="moon-outline" title={myRoom ? 'Sleeping notes' : 'Where you’re sleeping'}><Text selectable style={styles.body}>{details.sleeping_notes}</Text></DetailCard> : null}

            {details ? <DetailCard delay={220} icon="checkmark-done-outline" title="Provided" trailing={isHost && !ended ? <Text style={styles.caption}>Tap to tick</Text> : null}>
              {isHost ? <View style={styles.chips}>{ESSENTIALS.map((item) => {
                const on = details.essentials.includes(item.key);
                return <SpringPressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} containerStyle={styles.chipWrap} disabled={ended} key={item.key} onPress={() => void toggleEssential(item.key)} style={[styles.essential, on && styles.essentialOn]}><Ionicons color={on ? colors.inverse : colors.faint} name={on ? 'checkmark' : 'add'} size={14} /><Text style={[styles.essentialText, on && styles.essentialTextOn]}>{item.label}</Text></SpringPressable>;
              })}</View> : provided.length || custom.length ? <View style={styles.checklist}>
                {provided.map((item) => <View key={item.key} style={styles.checkRow}><Ionicons color={colors.muted} name={item.icon} size={16} /><Text style={styles.checkText}>{item.label}</Text></View>)}
                {custom.map((key) => <View key={key} style={styles.checkRow}><Ionicons color={colors.muted} name="checkmark" size={16} /><Text style={styles.checkText}>{key}</Text></View>)}
              </View> : <Text style={styles.caption}>Nothing listed yet.</Text>}
              {details.bring_notes ? <View style={styles.divided}><Text style={styles.overline}>BRING YOUR OWN</Text><Text selectable style={[styles.body, styles.tight]}>{details.bring_notes}</Text></View> : null}
            </DetailCard> : null}

            {details?.emergency_name || details?.emergency_phone ? <DetailCard delay={240} icon="medkit-outline" title="Emergency contact">
              <View style={styles.emergency}>
                <View style={styles.flex}>{details.emergency_name ? <Text style={styles.label}>{details.emergency_name}</Text> : null}{details.emergency_phone ? <Text selectable style={styles.caption}>{details.emergency_phone}</Text> : null}</View>
                {details.emergency_phone ? <SpringPressable accessibilityLabel={`Call ${details.emergency_name ?? 'emergency contact'}`} containerStyle={styles.chipWrap} onPress={() => void Linking.openURL(`tel:${details.emergency_phone!.replace(/[^\d+]/g, '')}`).catch(() => undefined)} style={styles.call}><Ionicons color={colors.ink} name="call-outline" size={16} /><Text style={styles.chipText}>Call</Text></SpringPressable> : null}
              </View>
            </DetailCard> : null}
          </View>
        </View>

        {!isHost ? <Entrance delay={260} distance={12} style={styles.section}>
          <SectionHead title="Staying over" trailing={<Text style={styles.caption}>{guests.length}</Text>} />
          <View style={[styles.card, styles.people]}>
            {guests.length ? guests.map((person, index) => <View key={person.id} style={[styles.person, index > 0 && styles.personDivided]}><ProfileAvatar name={person.name} size={28} uri={person.user_id ? avatars[person.user_id] : null} /><Text numberOfLines={1} style={styles.personName}>{person.user_id === userId ? 'You' : firstName(person.name)}</Text></View>) : <View style={styles.person}><Text style={styles.caption}>Just you so far.</Text></View>}
          </View>
        </Entrance> : null}
      </> : null}
      </TabSwap>

      {!ended ? <SpringPressable disabled={busy || thanks !== null} onPress={finish} style={styles.leave}><Text style={styles.leaveText}>{busy ? 'Working…' : isHost ? 'End Stayover' : 'Leave Stayover'}</Text></SpringPressable> : null}
    </ScrollView>
  </SafeAreaView>;
}

/** Same shape as the loaded page (header, hero, dates, actions, two cards) so nothing jumps on arrival. */
function LoadingSkeleton({ onBack }: { onBack: () => void }) {
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.skeletonHeader}>
      <IconButton accessibilityLabel="Go back" color={colors.ink} name="chevron-down" onPress={onBack} size={22} style={styles.headerButton} />
      <Text style={styles.wordmark}>STAYOVER</Text>
      <View style={styles.headerButton} />
    </View>
    <View accessibilityLabel="Loading Stayover" style={[styles.content, { paddingTop: 8 }]}>
      <SkeletonBlock height={12} width={110} />
      <SkeletonBlock height={30} radius={10} style={{ marginTop: 16 }} width="72%" />
      <View style={styles.hostRow}><SkeletonBlock height={32} radius={16} width={32} /><SkeletonBlock height={14} width={140} /></View>
      <SkeletonBlock height={72} radius={20} style={{ marginTop: 24 }} />
      <SkeletonBlock height={52} radius={26} style={{ marginTop: 24 }} />
      <SkeletonBlock height={40} radius={16} style={{ marginTop: 32 }} width={150} />
      <SkeletonBlock height={128} radius={20} style={{ marginTop: 8 }} />
      <SkeletonBlock height={96} radius={20} style={{ marginTop: 8 }} />
    </View>
  </SafeAreaView>;
}

function SectionHead({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return <View style={styles.sectionHead}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>{trailing}</View>;
}

function DateHalf({ icon, label, value }: { icon: IconName; label: string; value: string | null }) {
  return <View style={styles.dateHalf}><View style={styles.kickerRow}><Ionicons color={colors.faint} name={icon} size={13} /><Text style={styles.overline}>{label}</Text></View><Text numberOfLines={2} style={[styles.dateValue, !value && styles.muted]}>{value ?? 'Not set'}</Text></View>;
}

function DetailCard({ children, delay, icon, title, trailing }: { children: ReactNode; delay: number; icon: IconName; title: string; trailing?: ReactNode }) {
  return <Entrance delay={delay} distance={12}><View style={styles.card}>
    <View style={styles.cardHead}><Ionicons color={colors.muted} name={icon} size={18} /><Text style={[styles.label, styles.flex]}>{title}</Text>{trailing}</View>
    {children}
  </View></Entrance>;
}

/** Soft, never-overshooting spring: the card grows like liquid, with no bounce or jump. */
const EXPAND_SPRING = { damping: 26, stiffness: 190, mass: 1, overshootClamping: true } as const;
/**
 * Expands to the measured height of its content (always mounted, so the height is known before the
 * first open). The negative margin cancels the parent card's 12pt gap while closed, so nothing shifts.
 */
function ExpandReveal({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const height = useSharedValue(0);
  const progress = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    progress.value = reduced ? withTiming(open ? 1 : 0, { duration: 160 }) : withSpring(open ? 1 : 0, EXPAND_SPRING);
  }, [open, progress, reduced]);
  const frame = useAnimatedStyle(() => ({ height: height.value * progress.value }));
  const content = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, .35, 1], [0, .55, 1], Extrapolation.CLAMP),
    transform: [{ translateY: (1 - progress.value) * -8 }, { scale: .97 + progress.value * .03 }],
  }));
  return <Reanimated.View accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} pointerEvents={open ? 'box-none' : 'none'} style={[styles.expandFrame, frame]}>
    <Reanimated.View onLayout={(event) => { height.value = event.nativeEvent.layout.height; }} style={[styles.expandContent, content]}>{children}</Reanimated.View>
  </Reanimated.View>;
}

function CopyRow({ copied, label, onPress, value }: { copied: boolean; label: string; onPress: () => void; value: string }) {
  return <SpringPressable accessibilityHint="Copies to the clipboard" accessibilityLabel={`Copy ${label.toLowerCase()}`} onPress={onPress} style={styles.copyRow}>
    <View style={styles.flex}><Text style={styles.overline}>{label.toUpperCase()}</Text><Text selectable style={styles.copyValue}>{value}</Text></View>
    <View style={[styles.copyBadge, copied && styles.copyBadgeDone]}><Ionicons color={copied ? colors.inverse : colors.ink} name={copied ? 'checkmark' : 'copy-outline'} size={14} /><Text style={[styles.copyBadgeText, copied && styles.copyBadgeTextDone]}>{copied ? 'Copied' : 'Copy'}</Text></View>
  </SpringPressable>;
}

function Note({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return <View style={styles.note}><Ionicons color={colors.faint} name={icon} size={16} style={{ marginTop: 1 }} /><View style={styles.flex}><Text style={styles.overline}>{label.toUpperCase()}</Text><Text selectable style={[styles.body, styles.tight]}>{value}</Text></View></View>;
}

function Chip({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <SpringPressable containerStyle={styles.chipWrap} onPress={onPress} style={styles.chip}><Ionicons color={colors.ink} name={icon} size={15} /><Text style={styles.chipText}>{label}</Text></SpringPressable>;
}

function EditPencil({ label, onPress }: { label: string; onPress: () => void }) {
  return <SpringPressable accessibilityLabel={label} accessibilityRole="button" containerStyle={styles.chipWrap} hitSlop={8} onPress={() => { void Haptics.selectionAsync().catch(() => undefined); onPress(); }} scaleTo={.9} style={styles.pencil}>
    <WiggleIcon color={colors.ink} name="pencil" size={14} />
  </SpringPressable>;
}

/** The host's number with Call and Text. For the host it's a preview of what guests see. */
function HostContact({ isHost, name, phone, uri, onCall, onText, onEdit }: { isHost: boolean; name: string; phone: string; uri: string | null; onCall: () => void; onText: () => void; onEdit?: () => void }) {
  return <View style={[styles.card, styles.contact]}>
    <ProfileAvatar name={name} size={40} uri={uri} />
    <View style={styles.flex}>
      <Text style={styles.overline}>{isHost ? 'GUESTS CAN REACH YOU ON' : 'YOUR HOST'}</Text>
      <Text numberOfLines={1} style={[styles.label, styles.tight]}>{isHost ? phone : name}</Text>
      {!isHost ? <Text numberOfLines={1} selectable style={styles.caption}>{phone}</Text> : null}
    </View>
    {isHost ? onEdit ? <EditPencil label="Edit your number" onPress={onEdit} /> : null : <View style={styles.contactActions}>
      <SpringPressable accessibilityLabel={`Text ${name}`} accessibilityRole="button" containerStyle={styles.chipWrap} onPress={onText} scaleTo={.92} style={styles.contactButton}><Ionicons color={colors.ink} name="chatbox-ellipses-outline" size={17} /><Text style={styles.chipText}>Text</Text></SpringPressable>
      <SpringPressable accessibilityLabel={`Call ${name}`} accessibilityRole="button" containerStyle={styles.chipWrap} onPress={onCall} scaleTo={.92} style={[styles.contactButton, styles.contactCall]}><Ionicons color={colors.inverse} name="call" size={16} /><Text style={[styles.chipText, styles.contactCallText]}>Call</Text></SpringPressable>
    </View>}
  </View>;
}

/** Edit just the address: a small sheet that rises above the keyboard. Saving is optimistic. */
function AddressSheet({ initial, onClose, onSave, visible }: { initial: string; onClose: () => void; onSave: (address: string) => void; visible: boolean }) {
  const [value, setValue] = useState(initial);
  const reduced = useReducedMotion();
  useEffect(() => { if (visible) setValue(initial); }, [initial, visible]);
  const changed = value.trim() !== initial.trim();
  return <CrashPadSheet footer={<SpringPressable accessibilityRole="button" disabled={!changed} onPress={() => onSave(value)} style={[styles.save, !changed && styles.dim]}><Text style={styles.saveText}>Save address</Text><WiggleIcon color={colors.inverse} name="checkmark" size={19} /></SpringPressable>} kicker="STAY DETAILS" onClose={onClose} title="Address" visible={visible}>
    <Text style={styles.sheetHint}>Guests see it in the Stayover, with directions.</Text>
    <View style={styles.addressField}>
      <Ionicons color={colors.muted} name="location-outline" size={18} style={{ marginTop: 14 }} />
      <TextInput accessibilityLabel="Address" autoFocus maxLength={300} multiline onChangeText={setValue} placeholder="12 Example Street, Ponsonby, Auckland" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.addressInput} value={value} />
      {value ? <Reanimated.View entering={reduced ? undefined : FadeIn.duration(160)} exiting={reduced ? undefined : FadeOut.duration(120)} layout={reduced ? undefined : LinearTransition.springify()}>
        <Pressable accessibilityLabel="Clear address" accessibilityRole="button" hitSlop={8} onPress={() => setValue('')} style={styles.clear}><Ionicons color={colors.muted} name="close" size={14} /></Pressable>
      </Reanimated.View> : null}
    </View>
  </CrashPadSheet>;
}

/** Slide-up editor for the stay: name, rooms on offer, then everything guests need. */
function EditSheet({ details, event, offered, stay, onClose, onSaved, visible }: { details: StayDetails | null; event: DrinkEvent; offered: HostRoom[]; stay: CrashPadStay; onClose: () => void; onSaved: (details: StayDetails, title: string) => void; visible: boolean }) {
  const [draft, setDraft] = useState<StayDraft>(() => details ?? defaultStayDraft(new Date(event.starts_at)));
  const [title, setTitle] = useState(event.title);
  const [roomIds, setRoomIds] = useState<string[]>(() => offered.map((room) => room.id));
  const [newRoom, setNewRoom] = useState(false);
  const [saving, setSaving] = useState(false);
  // A quick double tap on Save must not run the title update and the save twice.
  const savingRef = useRef(false);
  const library = useMyRooms(visible);
  useEffect(() => {
    if (!visible) return;
    setDraft(details ?? defaultStayDraft(new Date(event.starts_at)));
    setTitle(event.title);
    setRoomIds(offered.map((room) => room.id));
    // Reset only when the sheet opens; edits in progress must survive a background refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const save = async () => {
    if (saving) return;
    if (draft.check_in_at && draft.check_out_at && new Date(draft.check_out_at) <= new Date(draft.check_in_at)) { Alert.alert('Check the times', 'Check-out needs to be after check-in.'); return; }
    const withdrawn = offered.filter((room) => !roomIds.includes(room.id) && roomOccupancy(stay, room.id) > 0);
    const commit = async () => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      try {
        const nextTitle = title.trim() || 'Stayover';
        if (nextTitle !== event.title && supabase) {
          const { error } = await supabase.from('events').update({ title: nextTitle }).eq('id', event.id);
          if (error) throw error;
        }
        const saved = await saveStayDetails(event.id, draft);
        const before = offered.map((room) => room.id).join(',');
        // Keep the library's order so a re-tick doesn't shuffle rooms.
        const ordered = [...library.rooms.map((room) => room.id).filter((id) => roomIds.includes(id)), ...roomIds.filter((id) => !library.rooms.some((room) => room.id === id))];
        if (ordered.join(',') !== before) await setCrashPadRooms(event.id, ordered);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        onSaved(saved, nextTitle);
      } catch (error) { Alert.alert('Could not save', errorText(error)); }
      finally { savingRef.current = false; setSaving(false); }
    };
    if (withdrawn.length) {
      Alert.alert('Some guests will lose their room', `${withdrawn.map((room) => room.name).join(', ')} ${withdrawn.length === 1 ? 'has' : 'have'} people in ${withdrawn.length === 1 ? 'it' : 'them'}. Save anyway?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', style: 'destructive', onPress: () => void commit() },
      ]);
      return;
    }
    void commit();
  };
  return <CrashPadSheet footer={<SpringPressable disabled={saving} onPress={() => void save()} style={[styles.save, saving && styles.dim]}><Text style={styles.saveText}>{saving ? 'Saving' : 'Save details'}</Text>{saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="checkmark" size={19} />}</SpringPressable>} kicker="STAYOVER" onClose={onClose} title="Stay details" visible={visible}>
    <Text style={styles.sheetLabel}>NAME</Text>
    <TextInput maxLength={80} onChangeText={setTitle} placeholder="Stayover" placeholderTextColor={colors.faint} style={styles.titleInput} value={title} />
    <Text style={styles.sheetLabel}>ROOMS GUESTS CAN USE</Text>
    <Text style={styles.sheetHint}>Saved to your account, so you only set them up once.</Text>
    <RoomPicker loading={library.loading} onAdd={() => setNewRoom(true)} onToggle={(room) => setRoomIds((current) => current.includes(room.id) ? current.filter((id) => id !== room.id) : [...current, room.id])} rooms={library.rooms} selected={roomIds} />
    <CrashPadForm draft={draft} onChange={setDraft} />
    <RoomEditorSheet onClose={() => setNewRoom(false)} onSaved={(room) => { library.upsert(room); setRoomIds((current) => [...current, room.id]); setNewRoom(false); }} room={null} visible={newRoom} />
  </CrashPadSheet>;
}

function InviteSheet({ code, url, ready, onClose, onSign, title, visible }: { code: string; url: string | null; ready: boolean; onClose: () => void; onSign: () => void; title: string; visible: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(timer); }, [copied]);
  return <CrashPadSheet kicker="INVITE GUESTS" onClose={onClose} title="Scan to stay." visible={visible}>
    {/* Once the invite links have loaded (or failed), a missing link is a dead end: say so instead of spinning forever. */}
    {url ? <View style={styles.inviteQr}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={200} value={url} /></View> : <View style={styles.inviteQrLoading}>{ready
      ? <><Ionicons color={colors.faint} name="qr-code-outline" size={26} /><Text style={styles.inviteHint}>The scan code isn’t available right now. Share the code below instead.</Text></>
      : <ActivityIndicator color={colors.ink} />}</View>}
    <EventCode code={code} />
    <Text style={styles.inviteHint}>Only people in this Stayover can see the Wi-Fi, address, rooms and door code.</Text>
    {url ? <View style={styles.inviteActions}>
      <SpringPressable containerStyle={{ flex: 1 }} onPress={() => { copyText(url); setCopied(true); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }} style={styles.inviteCopy}><Ionicons color={colors.ink} name={copied ? 'checkmark' : 'link-outline'} size={17} /><Text style={styles.inviteCopyText}>{copied ? 'Copied' : 'Copy link'}</Text></SpringPressable>
      <SpringPressable containerStyle={{ flex: 1 }} onPress={() => void Share.share({ message: `Crash at mine: ${title}. ${url}` }).catch(() => undefined)} style={styles.inviteShare}><Ionicons color={colors.inverse} name="share-outline" size={17} /><Text style={styles.inviteShareText}>Share</Text></SpringPressable>
    </View> : null}
    <SpringPressable disabled={!url} onPress={() => { void Haptics.selectionAsync(); onSign(); }} style={[styles.signRow, !url && styles.dim]}>
      <View style={styles.signIcon}><Ionicons color={colors.inverse} name="print-outline" size={18} /></View>
      <View style={{ flex: 1 }}><Text style={styles.signTitle}>Printable sign</Text><Text style={styles.signBody}>A clean A4 sign with the QR and code. Print, share or save it.</Text></View>
      <Ionicons color={colors.muted} name="chevron-forward" size={17} />
    </SpringPressable>
  </CrashPadSheet>;
}

const styles = StyleSheet.create({
  // Layout
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 56, marginHorizontal: -12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skeletonHeader: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8 },
  content: { paddingHorizontal: GUTTER, paddingBottom: 40 },
  section: { marginTop: 32 },
  stack: { gap: 8 },
  panel: { marginTop: 24, gap: 8 },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: .45 },

  // Type scale
  overline: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.2 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 32, lineHeight: 40, letterSpacing: -1.4, marginTop: 8 },
  sectionTitle: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: -.2 },
  label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  body: { color: colors.ink, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  muted: { color: colors.muted, fontFamily: fonts.regular },
  link: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, textDecorationLine: 'underline' },
  hint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, textAlign: 'center', paddingHorizontal: 16, marginTop: 8 },
  tight: { marginTop: 4 },

  // Hero
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  hostLine: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  dates: { flexDirection: 'row', borderRadius: 20, borderWidth: 1, borderColor: colors.line, marginTop: 24, minHeight: 72 },
  dateHalf: { flex: 1, minWidth: 0, paddingHorizontal: 16, paddingVertical: 16, gap: 8 },
  datesDivider: { width: 1, marginVertical: 16, backgroundColor: colors.line },
  dateValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },

  // Actions
  actions: { marginTop: 24, gap: 8 },
  primary: { minHeight: 52, borderRadius: 26, backgroundColor: colors.ink, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  secondaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondaryWrap: { flex: 1 },
  secondaryWide: { flexBasis: '100%' },
  secondary: { minHeight: 44, borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondaryText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  tabs: { marginTop: 32 },
  contactWrap: { marginTop: 16 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  contactActions: { flexDirection: 'row', gap: 6 },
  contactButton: { minHeight: 40, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  contactCall: { backgroundColor: colors.ink },
  contactCallText: { color: colors.inverse },
  pencil: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  addressField: { minHeight: 120, borderRadius: 18, backgroundColor: colors.surface, paddingLeft: 14, paddingRight: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4 },
  addressInput: { flex: 1, minHeight: 120, maxHeight: 200, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, paddingTop: 13, paddingBottom: 13, textAlignVertical: 'top' },
  clear: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center', marginTop: 11 },

  // Sections + cards
  sectionHead: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  card: { borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, padding: 16, gap: 12 },
  cardHead: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 8 },
  emptyRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16 },
  emptyIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  nudgeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#E39B2D', marginLeft: 4 },
  waiting: { minHeight: 64, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 16 },
  waitingText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  qrToggle: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  wifiQr: { alignItems: 'center', gap: 8, paddingTop: 8 },
  expandFrame: { marginTop: -12, overflow: 'hidden' }, expandContent: { position: 'absolute', top: 0, left: 0, right: 0, paddingTop: 12 },
  copyRow: { minHeight: 56, borderRadius: 12, backgroundColor: colors.surface, paddingLeft: 16, paddingRight: 8, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  copyValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, marginTop: 4, letterSpacing: .2 },
  copyBadge: { minHeight: 32, borderRadius: 16, paddingHorizontal: 12, backgroundColor: colors.canvas, flexDirection: 'row', alignItems: 'center', gap: 4 },
  copyBadgeDone: { backgroundColor: '#2E7D4F' },
  copyBadgeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  copyBadgeTextDone: { color: colors.inverse },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipWrap: { alignSelf: 'auto' },
  chip: { minHeight: 36, borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  essential: { minHeight: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  essentialOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  essentialText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  essentialTextOn: { color: colors.inverse },
  checklist: { gap: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkText: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 14 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: 12 },
  note: { flexDirection: 'row', gap: 12 },
  emergency: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  call: { minHeight: 40, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Compact list: 12pt side padding, 44pt rows (the 28pt avatar leaves 8pt above and below), hairline dividers.
  people: { paddingHorizontal: 12, paddingVertical: 4, gap: 0 },
  person: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  personDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  personName: { flex: 1, minWidth: 0, color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  leave: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 32 },
  leaveText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },

  // Sheets
  sheetLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 18 },
  sheetHint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, marginTop: 5, marginBottom: 10 },
  titleInput: { minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, paddingVertical: 10 },
  save: { minHeight: 56, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  inviteQr: { alignSelf: 'center', marginTop: 16, marginBottom: 6, borderRadius: 20, overflow: 'hidden' },
  inviteQrLoading: { alignSelf: 'center', width: 220, height: 220, alignItems: 'center', justifyContent: 'center', marginTop: 16, marginBottom: 6, borderRadius: 20, backgroundColor: colors.surface },
  inviteHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 14, paddingHorizontal: 12 },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 18 },
  inviteCopy: { minHeight: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  inviteCopyText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  inviteShare: { minHeight: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  inviteShareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  signRow: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingLeft: 10, paddingRight: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  signIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  signTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  signBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15, marginTop: 2 },
});
