import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable } from '../components/Motion';
import { cancelDrinkRequest, completeDrinkRequest, getEventDrinkRequests, type DrinkRequest } from '../lib/drinks';
import { endEvent, EVENT_TYPES, getEvent, getEventDashboard, ROLE_LABELS, type DrinkEvent, type EventDashboard, type EventPerson, type EventRole } from '../lib/events';
import { getEventPhotos, type EventPhoto } from '../lib/gallery';
import { createInviteUrl, getEventInvites, type EventInvite } from '../lib/invites';
import { showLocalDrinkNotification } from '../lib/notifications';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetails'>;
type DashboardTab = 'overview' | 'orders' | 'gallery' | 'top';
type DashboardPerson = EventPerson & { avatar_url?: string | null };
type BartenderStat = { id: string; name: string; avatarUrl: string | null; serves: number; pending: boolean; placeholder?: boolean };

const PREVIEW_GUESTS = [
  { id: 'preview-guest-mia', name: 'Mia', avatar_url: null },
  { id: 'preview-guest-noah', name: 'Noah', avatar_url: null },
  { id: 'preview-guest-ella', name: 'Ella', avatar_url: null },
  { id: 'preview-guest-luca', name: 'Luca', avatar_url: null },
] as const;
const PREVIEW_BARTENDERS: BartenderStat[] = [
  { id: 'preview-bar-ava', name: 'Ava Morgan', avatarUrl: null, serves: 8, pending: false, placeholder: true },
  { id: 'preview-bar-theo', name: 'Theo James', avatarUrl: null, serves: 5, pending: false, placeholder: true },
  { id: 'preview-bar-maya', name: 'Maya Chen', avatarUrl: null, serves: 4, pending: false, placeholder: true },
];
const PREVIEW_MOMENTS: Array<{ id: string; label: string; icon: keyof typeof Ionicons.glyphMap; colors: [string, string] }> = [
  { id: 'preview-photo-pour', label: 'First pour', icon: 'wine-outline', colors: ['#232320', '#55554E'] },
  { id: 'preview-photo-table', label: 'The table', icon: 'restaurant-outline', colors: ['#B8B8B0', '#77776F'] },
  { id: 'preview-photo-cheers', label: 'Cheers', icon: 'sparkles-outline', colors: ['#41413D', '#151513'] },
];

const TABS: Array<{ value: DashboardTab; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'overview', label: 'Overview', icon: 'grid-outline' },
  { value: 'orders', label: 'Orders', icon: 'wine-outline' },
  { value: 'gallery', label: 'Gallery', icon: 'images-outline' },
  { value: 'top', label: 'Top bar', icon: 'trophy-outline' },
];
const ROLES: EventRole[] = ['host', 'bartender', 'guest'];

export function EventDetailsScreen({ navigation, route }: Props) {
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [people, setPeople] = useState<DashboardPerson[]>([]);
  const [bartenderStats, setBartenderStats] = useState<BartenderStat[]>([]);
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null);
  const [invites, setInvites] = useState<EventInvite[]>([]);
  const [requests, setRequests] = useState<DrinkRequest[]>([]);
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [tab, setTab] = useState<DashboardTab>(route.params.openTab ?? 'overview');
  const [inviteRole, setInviteRole] = useState<EventRole | null>(route.params.showInviteRole ?? null);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const knownRequests = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const pendingBartendersPromise = supabase
        ? supabase.from('bartender_requests').select('id,invitee_id,status').eq('event_id', route.params.eventId).eq('status', 'pending')
        : Promise.resolve({ data: [] });
      const [eventResult, stats, eventInvites, eventRequests, eventPhotos, pendingResult] = await Promise.all([
        getEvent(route.params.eventId),
        getEventDashboard(route.params.eventId),
        getEventInvites(route.params.eventId),
        getEventDrinkRequests(route.params.eventId),
        getEventPhotos(route.params.eventId),
        pendingBartendersPromise,
      ]);

      let enrichedPeople: DashboardPerson[] = eventResult.people;
      let nextBartenders: BartenderStat[] = eventResult.people
        .filter((person) => person.role === 'bartender')
        .map((person) => ({ id: person.id, name: person.name, avatarUrl: null, serves: 0, pending: false }));

      if (supabase) {
        const pendingBartenders = pendingResult.data ?? [];
        const userIds = [...new Set([
          ...eventResult.people.flatMap((person) => person.user_id ? [person.user_id] : []),
          ...pendingBartenders.map((request) => request.invitee_id),
        ])];
        const [profilesResult, drinksResult] = await Promise.all([
          userIds.length ? supabase.from('profiles').select('id,display_name,avatar_url').in('id', userIds) : Promise.resolve({ data: [] }),
          supabase.from('event_drinks').select('served_by').eq('event_id', route.params.eventId),
        ]);
        const avatarById = new Map((profilesResult.data ?? []).map((profile) => [profile.id as string, profile.avatar_url as string | null]));
        const servesById = new Map<string, number>();
        for (const drink of drinksResult.data ?? []) {
          if (drink.served_by) servesById.set(drink.served_by, (servesById.get(drink.served_by) ?? 0) + 1);
        }
        enrichedPeople = eventResult.people.map((person) => ({
          ...person,
          avatar_url: person.user_id ? avatarById.get(person.user_id) ?? null : null,
        }));
        nextBartenders = enrichedPeople
          .filter((person) => person.role === 'bartender')
          .map((person) => ({
            id: person.id,
            name: person.name,
            avatarUrl: person.avatar_url ?? null,
            serves: person.user_id ? servesById.get(person.user_id) ?? 0 : 0,
            pending: false,
          }))
          .concat(pendingBartenders
            .filter((request) => !enrichedPeople.some((person) => person.role === 'bartender' && person.user_id === request.invitee_id))
            .map((request) => ({
              id: request.id,
              name: (profilesResult.data ?? []).find((profile) => profile.id === request.invitee_id)?.display_name as string | undefined ?? 'Invited bartender',
              avatarUrl: avatarById.get(request.invitee_id) ?? null,
              serves: 0,
              pending: true,
            })))
          .sort((a, b) => b.serves - a.serves || a.name.localeCompare(b.name));
      }

      setEvent(eventResult.event);
      setPeople(enrichedPeople);
      setBartenderStats(nextBartenders);
      setCurrentUserId(eventResult.currentUserId);
      setDashboard(stats);
      setInvites(eventInvites);
      setRequests(eventRequests);
      setPhotos(eventPhotos);
      knownRequests.current = new Set(eventRequests.map((request) => request.request_id));
    } catch {
      Alert.alert('Event unavailable', 'You may no longer have access to this event.', [{ text: 'Back home', onPress: () => navigation.popToTop() }]);
    } finally {
      setLoading(false);
    }
  }, [navigation, route.params.eventId]);

  const refreshRequests = useCallback(async (notify = false) => {
    try {
      const next = await getEventDrinkRequests(route.params.eventId);
      if (notify && dashboard?.viewer_role === 'bartender') {
        const fresh = next.find((request) => request.request_status === 'assigned' && request.assigned_bartender_id === currentUserId && !knownRequests.current.has(request.request_id));
        if (fresh) void showLocalDrinkNotification('New drink request', `${fresh.requester_name} - ${fresh.drink_name}`, route.params.eventId);
      }
      knownRequests.current = new Set(next.map((request) => request.request_id));
      setRequests(next);
    } catch { /* Preserve the current queue during a transient refresh failure. */ }
  }, [currentUserId, dashboard?.viewer_role, route.params.eventId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (route.params.openTab) setTab(route.params.openTab);
  }, [route.params.galleryRefreshKey, route.params.openTab]);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const channel = client.channel(`event-live-${route.params.eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drink_requests', filter: `event_id=eq.${route.params.eventId}` }, () => void refreshRequests(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_photos', filter: `event_id=eq.${route.params.eventId}` }, () => void getEventPhotos(route.params.eventId).then(setPhotos))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bartender_requests', filter: `event_id=eq.${route.params.eventId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_drinks', filter: `event_id=eq.${route.params.eventId}` }, () => void load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${route.params.eventId}` }, () => void load())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [load, refreshRequests, route.params.eventId]);

  const eventType = useMemo(() => EVENT_TYPES.find((item) => item.value === event?.event_type), [event?.event_type]);
  const complete = async (requestId: string) => {
    setWorkingId(requestId);
    try {
      await completeDrinkRequest(requestId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await load();
    } catch { Alert.alert('Could not complete', 'Only the assigned bartender can complete this request.'); }
    finally { setWorkingId(null); }
  };
  const cancel = async (requestId: string) => {
    setWorkingId(requestId);
    try { await cancelDrinkRequest(requestId); await refreshRequests(); }
    catch { Alert.alert('Could not cancel', 'This request may already be completed.'); }
    finally { setWorkingId(null); }
  };
  const finish = async () => {
    if (!event) return;
    setEnding(true);
    try { await endEvent(event.id); await load(); navigation.replace('EventWrapped', { eventId: event.id }); }
    catch { Alert.alert('Could not end event', 'Only hosts and bartenders can do this.'); }
    finally { setEnding(false); }
  };
  const confirmEnd = () => Alert.alert('End this event?', 'The dashboard and gallery stay available.', [
    { text: 'Keep going', style: 'cancel' },
    { text: 'End event', style: 'destructive', onPress: () => void finish() },
  ]);
  const refresh = async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  };

  if (loading || !event || !dashboard) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  const totalPeople = dashboard.guest_count + dashboard.host_count + dashboard.bartender_count;
  const openCount = requests.filter((request) => request.request_status === 'assigned').length;
  const startLabel = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at));

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <InviteSheet event={event} invite={invites.find((item) => item.role === inviteRole) ?? null} onClose={() => setInviteRole(null)} onRole={setInviteRole} role={inviteRole} />
      <Entrance delay={20}><View style={styles.header}>
        <Pressable accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.headerButton}><Ionicons color={colors.ink} name="arrow-back" size={21} /></Pressable>
        <Text style={styles.wordmark}>EVENT</Text>
        {dashboard.can_manage ? <Pressable accessibilityLabel="Open role QR codes" onPress={() => setInviteRole('guest')} style={styles.headerButton}><Ionicons color={colors.ink} name="qr-code-outline" size={19} /></Pressable> : <Pressable accessibilityLabel="Go home" onPress={() => navigation.popToTop()} style={styles.headerButton}><Ionicons color={colors.ink} name="home-outline" size={19} /></Pressable>}
      </View></Entrance>

      <Entrance delay={55}><View style={styles.eventHead}>
        <View style={styles.eventMeta}><Ionicons color={colors.muted} name={(eventType?.icon ?? 'ellipsis-horizontal-outline') as keyof typeof Ionicons.glyphMap} size={13} /><Text style={styles.eventMetaText}>{eventType?.label ?? 'Event'} - {startLabel}</Text></View>
        <Text numberOfLines={1} style={styles.title}>{event.title}</Text>
      </View></Entrance>

      <Entrance delay={95}><View accessibilityRole="tablist" style={styles.tabs}>{TABS.map((item) => {
        const selected = tab === item.value;
        return <Pressable accessibilityRole="tab" accessibilityState={{ selected }} key={item.value} onPress={() => { if (!selected) void Haptics.selectionAsync(); setTab(item.value); }} style={[styles.tab, selected && styles.tabSelected]}><Ionicons color={selected ? colors.ink : colors.faint} name={item.icon} size={14} /><Text style={[styles.tabText, selected && styles.tabTextSelected]}>{item.label}</Text></Pressable>;
      })}</View></Entrance>

      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} tintColor={colors.ink} />} showsVerticalScrollIndicator={false}>
        <Entrance key={`${tab}-${route.params.galleryRefreshKey ?? 0}`} distance={12} duration={330}>
        {tab === 'overview' ? <OverviewTab dashboard={dashboard} ending={ending} event={event} onEnd={confirmEnd} onOrders={() => setTab('orders')} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title })} onWrapped={() => navigation.navigate('EventWrapped', { eventId: event.id })} openCount={openCount} people={people} totalPeople={totalPeople} /> : null}
        {tab === 'orders' ? <OrdersTab dashboard={dashboard} event={event} onCancel={cancel} onComplete={complete} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title })} requests={requests} workingId={workingId} /> : null}
        {tab === 'gallery' ? <GalleryTab canUpload={event.status !== 'completed'} event={event} navigation={navigation} photos={photos} /> : null}
        {tab === 'top' ? <TopTab bartenders={bartenderStats} canInvite={dashboard.can_manage && event.status !== 'completed'} onInvite={() => setInviteRole('bartender')} /> : null}
        </Entrance>
      </ScrollView>
    </SafeAreaView>
  );
}

function OverviewTab({ dashboard, ending, event, onEnd, onOrders, onRequest, onWrapped, openCount, people, totalPeople }: { dashboard: EventDashboard; ending: boolean; event: DrinkEvent; onEnd: () => void; onOrders: () => void; onRequest: () => void; onWrapped: () => void; openCount: number; people: DashboardPerson[]; totalPeople: number }) {
  const guests = people.filter((person) => person.role === 'guest');
  const previewGuests = PREVIEW_GUESTS.filter((preview) => !guests.some((guest) => guest.name.toLowerCase() === preview.name.toLowerCase()));
  const visibleGuests = [...guests, ...previewGuests].slice(0, 4);
  const visibleDrinks = dashboard.total_drinks || 17;
  const visiblePeople = Math.max(totalPeople, 7);
  return <>
    <View style={styles.overviewMeta}><Text style={styles.overviewRole}>{ROLE_LABELS[dashboard.viewer_role].singular}</Text><View style={styles.overviewDot} /><Text style={styles.overviewStatus}>{event.status === 'live' ? 'Live now' : event.status}</Text></View>
    <View style={styles.summary}>
      <View style={styles.summaryMain}><Text style={styles.summaryNumber}>{visibleDrinks}</Text><Text style={styles.summaryLabel}>drinks served</Text></View>
      <View style={styles.summaryItem}><Text style={styles.summarySmall}>{visiblePeople}</Text><Text style={styles.summarySmallLabel}>people here</Text></View>
      <View style={styles.summaryItem}><Text style={styles.summarySmall}>{openCount}</Text><Text style={styles.summarySmallLabel}>waiting</Text></View>
    </View>
    {dashboard.viewer_role === 'guest' && event.status !== 'completed' ? <SpringPressable onPress={onRequest} style={styles.primaryAction}><View><Text style={styles.primaryActionTitle}>Request drink</Text><Text style={styles.primaryActionCaption}>Your next drink, without the wait.</Text></View><Ionicons color={colors.inverse} name="arrow-forward" size={20} /></SpringPressable> : null}
    {dashboard.can_manage && openCount > 0 ? <SpringPressable onPress={onOrders} style={styles.queueAction}><View><Text style={styles.queueActionTitle}>{openCount} {openCount === 1 ? 'drink' : 'drinks'} waiting</Text><Text style={styles.queueActionCaption}>Open the live queue</Text></View><Ionicons color={colors.ink} name="arrow-forward" size={18} /></SpringPressable> : null}

    <View style={styles.guestsHead}><Text style={styles.sectionTitle}>Guests</Text><Text style={styles.sectionCount}>{visibleGuests.length}</Text></View>
    {visibleGuests.length ? <ScrollView contentContainerStyle={styles.guestsList} horizontal showsHorizontalScrollIndicator={false}>{visibleGuests.map((guest) => <View key={guest.id} style={styles.guest}>
      <Avatar name={guest.name} uri={guest.avatar_url} />
      <Text numberOfLines={1} style={styles.guestName}>{guest.name}</Text>
    </View>)}</ScrollView> : <Text style={styles.guestsEmpty}>Guests who join will appear here.</Text>}

    {event.status === 'completed' ? <Pressable onPress={onWrapped} style={styles.wrapped}><View><Text style={styles.wrappedKicker}>EVENT WRAPPED</Text><Text style={styles.wrappedTitle}>See the final story</Text></View><Ionicons color="#B7FF00" name="arrow-forward" size={19} /></Pressable> : null}
    {dashboard.can_manage && event.status !== 'completed' ? <Pressable disabled={ending} onPress={onEnd} style={styles.endEvent}>{ending ? <ActivityIndicator color={colors.ink} /> : <Ionicons color={colors.ink} name="stop-circle-outline" size={18} />}<Text style={styles.endEventText}>End event</Text></Pressable> : null}
  </>;
}

function OrdersTab({ dashboard, event, onCancel, onComplete, onRequest, requests, workingId }: { dashboard: EventDashboard; event: DrinkEvent; onCancel: (id: string) => void; onComplete: (id: string) => void; onRequest: () => void; requests: DrinkRequest[]; workingId: string | null }) {
  const open = requests.filter((request) => request.request_status === 'assigned');
  const recent = requests.filter((request) => request.request_status !== 'assigned').slice(0, 8);
  return <>
    {dashboard.viewer_role === 'guest' && event.status !== 'completed' ? <SpringPressable onPress={onRequest} style={styles.primaryAction}><View><Text style={styles.primaryActionTitle}>Request another</Text><Text style={styles.primaryActionCaption}>Popular drinks and your presets</Text></View><Ionicons color={colors.inverse} name="add" size={21} /></SpringPressable> : null}
    <View style={styles.ordersIntro}><View><Text style={styles.sectionTitle}>{dashboard.viewer_role === 'guest' ? 'Your orders' : 'Live queue'}</Text><Text style={styles.sectionSubtitle}>{open.length ? `${open.length} active right now` : 'Nothing waiting'}</Text></View></View>
    {open.length ? <View style={styles.orderList}>{open.map((request, index) => {
      const detail = [request.alcohol, request.mixer, request.strength].filter(Boolean).join(' - ');
      return <Entrance delay={Math.min(index * 45, 220)} key={request.request_id}><View style={styles.orderCard}>
        <View style={styles.orderHeader}><Text style={styles.orderFor}>{dashboard.viewer_role === 'guest' ? `WITH ${request.assigned_bartender_name}` : `FOR ${request.requester_name}`}</Text><Text style={styles.orderWait}>{formatWait(request.created_at)}</Text></View>
        <Text style={styles.orderName}>{request.drink_name}</Text>
        <Text numberOfLines={1} style={styles.orderMeta}>{detail}</Text>
        {dashboard.viewer_role === 'guest' ? <Pressable disabled={workingId === request.request_id} onPress={() => onCancel(request.request_id)} style={styles.cancelOrder}><Text style={styles.cancelOrderText}>Cancel request</Text></Pressable> : null}
        {dashboard.viewer_role === 'bartender' ? <Pressable disabled={workingId === request.request_id} onPress={() => onComplete(request.request_id)} style={styles.doneOrder}>{workingId === request.request_id ? <ActivityIndicator color={colors.inverse} /> : <><Text style={styles.doneOrderText}>Drink delivered</Text><Ionicons color="#B7FF00" name="checkmark" size={18} /></>}</Pressable> : null}
      </View></Entrance>;
    })}</View> : <EmptyState icon="checkmark-circle-outline" title="All clear" text={dashboard.viewer_role === 'guest' ? 'No drink is on the way right now.' : 'New requests will land here automatically.'} />}
    {recent.length ? <><Text style={styles.recentLabel}>RECENT</Text>{recent.map((request) => <View key={request.request_id} style={styles.recentRow}><View><Text numberOfLines={1} style={styles.recentName}>{request.drink_name}</Text><Text style={styles.recentPerson}>{dashboard.viewer_role === 'guest' ? request.assigned_bartender_name : request.requester_name}</Text></View><View style={styles.recentStatusPill}><Text style={styles.recentStatus}>{request.request_status === 'completed' ? 'Delivered' : 'Cancelled'}</Text></View></View>)}</> : null}
  </>;
}

function GalleryTab({ canUpload, event, navigation, photos }: { canUpload: boolean; event: DrinkEvent; navigation: Props['navigation']; photos: EventPhoto[] }) {
  const displayCount = photos.length || PREVIEW_MOMENTS.length;
  return <>
    <View style={styles.sectionHead}><View><Text style={styles.sectionTitle}>Tonight, together</Text><Text style={styles.sectionSubtitle}>{photos.length ? `${displayCount} shared ${displayCount === 1 ? 'photo' : 'photos'}` : `${displayCount} sample moments`}</Text></View>{canUpload ? <SpringPressable accessibilityLabel="Take photo" onPress={() => navigation.navigate('EventCamera', { eventId: event.id })} scaleTo={.9} style={styles.cameraMini}><Ionicons color={colors.inverse} name="camera" size={18} /></SpringPressable> : null}</View>
    <View style={styles.photoGrid}>{photos.length ? photos.map((photo, index) => <Entrance delay={Math.min(index * 35, 210)} key={photo.id} style={styles.photoWrap}><Image accessibilityLabel={`Event photo ${index + 1}`} cachePolicy="none" contentFit="cover" recyclingKey={`${photo.id}-${photo.signed_url}`} source={{ uri: photo.signed_url }} style={styles.photo} transition={220} /></Entrance>) : PREVIEW_MOMENTS.map((moment, index) => <Entrance delay={index * 55} key={moment.id} style={styles.photoWrap}><LinearGradient colors={moment.colors} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={styles.previewMoment}><Ionicons color={colors.inverse} name={moment.icon} size={20} /><Text style={styles.previewMomentLabel}>{moment.label}</Text><Text style={styles.previewTag}>SAMPLE</Text></LinearGradient></Entrance>)}</View>
  </>;
}

function TopTab({ bartenders, canInvite, onInvite }: { bartenders: BartenderStat[]; canInvite: boolean; onInvite: () => void }) {
  const previewBartenders = PREVIEW_BARTENDERS.filter((preview) => !bartenders.some((person) => person.name.toLowerCase() === preview.name.toLowerCase()));
  const visibleBartenders = [...bartenders, ...previewBartenders].slice(0, 3);
  return <>
    <View style={styles.topHead}><Text style={styles.sectionTitle}>Top bartenders</Text><Text style={styles.sectionSubtitle}>Every serve from this event, ranked live</Text></View>
    <View style={styles.rankList}>{visibleBartenders.map((person, index) => <Entrance delay={index * 55} key={person.id}><View style={styles.rankRow}>
      <Avatar name={person.name} uri={person.avatarUrl} />
      <View style={styles.rankIdentity}><Text numberOfLines={1} style={styles.rankName}>{person.name}</Text>{person.pending ? <Text style={styles.rankPending}>Invite pending</Text> : person.placeholder ? <Text style={styles.rankPending}>Sample</Text> : null}</View>
      {person.pending ? <View style={styles.pendingDot} /> : <View style={styles.serveCopy}><Text style={styles.serveNumber}>{person.serves}</Text><Text style={styles.serveLabel}>served</Text></View>}
    </View></Entrance>)}</View>
    {!bartenders.length && canInvite ? <SpringPressable onPress={onInvite} style={styles.previewInvite}><Text style={styles.previewInviteText}>Preview ranking</Text><View style={styles.previewInviteAction}><Ionicons color={colors.ink} name="qr-code-outline" size={14} /><Text style={styles.previewInviteActionText}>Invite bartender</Text></View></SpringPressable> : null}
  </>;
}

function Avatar({ name, uri }: { name: string; uri?: string | null }) {
  return <View style={styles.avatar}>{uri ? <Image contentFit="cover" source={{ uri }} style={styles.avatarImage} transition={120} /> : <Text style={styles.avatarInitial}>{name.charAt(0).toUpperCase()}</Text>}</View>;
}

function InviteSheet({ event, invite, onClose, onRole, role }: { event: DrinkEvent; invite: EventInvite | null; onClose: () => void; onRole: (role: EventRole) => void; role: EventRole | null }) {
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  return <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={styles.modalBackdrop}><View style={styles.inviteSheet}>
    <View style={styles.sheetHead}><View><Text style={styles.sheetKicker}>ROLE INVITE</Text><Text style={styles.sheetTitle}>Scan to join.</Text></View><Pressable onPress={onClose} style={styles.sheetClose}><Ionicons color={colors.ink} name="close" size={19} /></Pressable></View>
    <View style={styles.roleSwitch}>{ROLES.map((item) => <Pressable key={item} onPress={() => onRole(item)} style={[styles.roleSwitchItem, role === item && styles.roleSwitchSelected]}><Text style={[styles.roleSwitchText, role === item && styles.roleSwitchTextSelected]}>{ROLE_LABELS[item].singular}</Text></Pressable>)}</View>
    {url ? <><View style={styles.qr}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={205} value={url} /></View><Text style={styles.qrHint}>Scanning joins as {role} immediately.</Text><Pressable onPress={() => void Share.share({ message: `Join ${event.title} as ${role}: ${url}` })} style={styles.share}><Ionicons color={colors.inverse} name="share-outline" size={17} /><Text style={styles.shareText}>Share {role} link</Text></Pressable></> : <ActivityIndicator color={colors.ink} style={styles.qrLoader} />}
  </View></View></Modal>;
}

function EmptyState({ icon, text, title }: { icon: keyof typeof Ionicons.glyphMap; text: string; title: string }) {
  return <View style={styles.empty}><Ionicons color={colors.muted} name={icon} size={23} /><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyText}>{text}</Text></View>;
}

function formatWait(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  return minutes < 1 ? 'now' : `${minutes}m`;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 58, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.8 },
  eventHead: { paddingHorizontal: 23, paddingTop: 15, paddingBottom: 19 },
  eventMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eventMetaText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: .5 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 28, letterSpacing: -1.2, marginTop: 8 },
  tabs: { marginHorizontal: 20, height: 51, padding: 4, borderRadius: 18, backgroundColor: colors.surface, flexDirection: 'row' },
  tab: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabSelected: { backgroundColor: colors.canvas },
  tabText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7 },
  tabTextSelected: { color: colors.ink },
  content: { paddingHorizontal: 23, paddingTop: 24, paddingBottom: 56 },
  overviewMeta: { flexDirection: 'row', alignItems: 'center' },
  overviewRole: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9 },
  overviewDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.faint, marginHorizontal: 8 },
  overviewStatus: { color: colors.muted, fontFamily: fonts.medium, fontSize: 9, textTransform: 'capitalize' },
  summary: { minHeight: 118, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  summaryMain: { flex: 1 },
  summaryNumber: { color: colors.ink, fontFamily: fonts.regular, fontSize: 39, letterSpacing: -2 },
  summaryLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, marginTop: 1 },
  summaryItem: { width: 72, alignItems: 'flex-end' },
  summarySmall: { color: colors.ink, fontFamily: fonts.medium, fontSize: 20, letterSpacing: -.7 },
  summarySmallLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 7, marginTop: 3 },
  primaryAction: { minHeight: 76, borderRadius: 22, backgroundColor: colors.ink, paddingHorizontal: 18, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  primaryActionTitle: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  primaryActionCaption: { color: '#A9AAA5', fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  queueAction: { minHeight: 70, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 17, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  queueActionTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  queueActionCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 3 },
  guestsHead: { marginTop: 30, marginBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  guestsList: { gap: 14, paddingRight: 20 },
  guest: { width: 56, alignItems: 'center' },
  guestName: { width: 62, color: colors.muted, fontFamily: fonts.medium, fontSize: 8, textAlign: 'center', marginTop: 7 },
  guestsEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, lineHeight: 15, paddingBottom: 6 },
  avatar: { width: 45, height: 45, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarInitial: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12 },
  wrapped: { minHeight: 76, borderRadius: 22, backgroundColor: colors.ink, paddingHorizontal: 18, marginTop: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrappedKicker: { color: '#B7FF00', fontFamily: fonts.extraBold, fontSize: 7, letterSpacing: 1.3 },
  wrappedTitle: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13, marginTop: 5 },
  endEvent: { height: 52, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  endEventText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9 },
  ordersIntro: { marginBottom: 18 },
  sectionHead: { minHeight: 55, marginBottom: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  sectionTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 20, letterSpacing: -.7 },
  sectionSubtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 5 },
  sectionCount: { minWidth: 28, height: 28, borderRadius: 10, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', textAlignVertical: 'center', paddingTop: 8 },
  orderList: { gap: 9 },
  orderCard: { borderRadius: 22, backgroundColor: colors.surface, padding: 17 },
  orderHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderFor: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.1 },
  orderWait: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8 },
  orderName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -.6, marginTop: 13 },
  orderMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, textTransform: 'capitalize', marginTop: 4 },
  cancelOrder: { alignSelf: 'flex-start', paddingVertical: 10, marginTop: 5 },
  cancelOrderText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8 },
  doneOrder: { height: 50, borderRadius: 16, backgroundColor: colors.ink, paddingHorizontal: 15, marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  doneOrderText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10 },
  recentLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3, marginTop: 28, marginBottom: 7 },
  recentRow: { minHeight: 58, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentName: { maxWidth: 210, color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  recentPerson: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 3 },
  recentStatusPill: { borderRadius: 9, backgroundColor: colors.surface, paddingHorizontal: 8, paddingVertical: 6 },
  recentStatus: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7 },
  cameraMini: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  photoWrap: { width: '49.2%', aspectRatio: .88 },
  photo: { width: '100%', height: '100%', borderRadius: 16, backgroundColor: colors.surface },
  previewMoment: { flex: 1, borderRadius: 16, padding: 14, justifyContent: 'flex-end', overflow: 'hidden' },
  previewMomentLabel: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10, marginTop: 8 },
  previewTag: { position: 'absolute', right: 11, top: 11, color: '#FFFFFF99', fontFamily: fonts.semibold, fontSize: 6, letterSpacing: 1.1 },
  topHead: { marginBottom: 20 },
  rankList: { borderTopWidth: 1, borderTopColor: colors.line },
  rankRow: { minHeight: 74, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line },
  rankIdentity: { flex: 1, marginLeft: 12 },
  rankName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  rankPending: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 3 },
  pendingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#B7FF00', marginRight: 3 },
  serveCopy: { alignItems: 'flex-end' },
  serveNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.5 },
  serveLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 1 },
  previewInvite: { minHeight: 54, borderRadius: 17, backgroundColor: colors.surface, paddingHorizontal: 14, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewInviteText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8 },
  previewInviteAction: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewInviteActionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8 },
  empty: { minHeight: 190, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, marginTop: 10 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, lineHeight: 15, textAlign: 'center', marginTop: 5 },
  emptyInvite: { height: 44, borderRadius: 15, backgroundColor: colors.ink, paddingHorizontal: 15, marginTop: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  emptyInviteText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 9 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  inviteSheet: { minHeight: 550, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, padding: 22 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, letterSpacing: -1.2, marginTop: 5 },
  sheetClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  roleSwitch: { height: 46, borderRadius: 16, padding: 4, backgroundColor: colors.surface, flexDirection: 'row', marginTop: 21 },
  roleSwitchItem: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  roleSwitchSelected: { backgroundColor: colors.ink },
  roleSwitchText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 },
  roleSwitchTextSelected: { color: colors.inverse },
  qr: { alignSelf: 'center', marginTop: 24, borderRadius: 20, overflow: 'hidden' },
  qrHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, textAlign: 'center', marginTop: 13 },
  qrLoader: { marginTop: 100 },
  share: { height: 54, borderRadius: 18, backgroundColor: colors.ink, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
});
