import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { cancelDrinkRequest, completeDrinkRequest, getEventDrinkRequests, getProfileDivision, type DrinkRequest, type ProfileDivision } from '../lib/drinks';
import { endEvent, EVENT_TYPES, getEvent, getEventDashboard, ROLE_LABELS, type DrinkEvent, type EventDashboard, type EventPerson, type EventRole } from '../lib/events';
import { getEventPhotos, type EventPhoto } from '../lib/gallery';
import { createInviteUrl, getEventInvites, type EventInvite } from '../lib/invites';
import { showLocalDrinkNotification } from '../lib/notifications';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetails'>;
type DashboardTab = 'overview' | 'orders' | 'gallery' | 'top';
const TABS: Array<{ value: DashboardTab; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'overview', label: 'Overview', icon: 'grid-outline' },
  { value: 'orders', label: 'Orders', icon: 'wine-outline' },
  { value: 'gallery', label: 'Gallery', icon: 'images-outline' },
  { value: 'top', label: 'Top', icon: 'trophy-outline' },
];
const ROLES: EventRole[] = ['host', 'bartender', 'guest'];

export function EventDetailsScreen({ navigation, route }: Props) {
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [people, setPeople] = useState<EventPerson[]>([]);
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null);
  const [invites, setInvites] = useState<EventInvite[]>([]);
  const [requests, setRequests] = useState<DrinkRequest[]>([]);
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [divisions, setDivisions] = useState<Record<string, ProfileDivision>>({});
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [inviteRole, setInviteRole] = useState<EventRole | null>(route.params.showInviteRole ?? null);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const knownRequests = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [eventResult, stats, eventInvites, eventRequests, eventPhotos] = await Promise.all([
        getEvent(route.params.eventId),
        getEventDashboard(route.params.eventId),
        getEventInvites(route.params.eventId),
        getEventDrinkRequests(route.params.eventId),
        getEventPhotos(route.params.eventId),
      ]);
      setEvent(eventResult.event);
      setPeople(eventResult.people);
      setCurrentUserId(eventResult.currentUserId);
      setDashboard(stats);
      setInvites(eventInvites);
      setRequests(eventRequests);
      setPhotos(eventPhotos);
      knownRequests.current = new Set(eventRequests.map((request) => request.request_id));
      const bartenders = eventResult.people.filter((person) => person.role === 'bartender' && person.user_id);
      const ranks = await Promise.all(bartenders.map(async (person) => [person.user_id!, await getProfileDivision(person.user_id!)] as const));
      setDivisions(Object.fromEntries(ranks));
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
        if (fresh) void showLocalDrinkNotification('New drink request', `${fresh.requester_name} · ${fresh.drink_name}`, route.params.eventId);
      }
      knownRequests.current = new Set(next.map((request) => request.request_id));
      setRequests(next);
    } catch { /* Keep the current queue visible during a transient refresh failure. */ }
  }, [currentUserId, dashboard?.viewer_role, route.params.eventId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const channel = client.channel(`event-live-${route.params.eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drink_requests', filter: `event_id=eq.${route.params.eventId}` }, () => void refreshRequests(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_photos', filter: `event_id=eq.${route.params.eventId}` }, () => void getEventPhotos(route.params.eventId).then(setPhotos))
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
      await Promise.all([refreshRequests(), getEventDashboard(route.params.eventId).then(setDashboard)]);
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
    try { await endEvent(event.id); await load(); navigation.navigate('EventWrapped', { eventId: event.id }); }
    catch { Alert.alert('Could not end event', 'Only hosts and bartenders can do this.'); }
    finally { setEnding(false); }
  };
  const confirmEnd = () => Alert.alert('End this event?', 'The dashboard and gallery stay available.', [
    { text: 'Keep going', style: 'cancel' },
    { text: 'End event', style: 'destructive', onPress: () => void finish() },
  ]);

  if (loading || !event || !dashboard) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  const totalPeople = dashboard.guest_count + dashboard.host_count + dashboard.bartender_count;
  const startLabel = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at));
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <InviteSheet event={event} invite={invites.find((item) => item.role === inviteRole) ?? null} onClose={() => setInviteRole(null)} onRole={setInviteRole} role={inviteRole} />
      <View style={styles.header}>
        <Pressable accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.headerButton}><Ionicons color={colors.ink} name="arrow-back" size={21} /></Pressable>
        <Text style={styles.wordmark}>EVENT</Text>
        {dashboard.can_manage ? <Pressable accessibilityLabel="Open role QR codes" onPress={() => setInviteRole('guest')} style={styles.headerButton}><Ionicons color={colors.ink} name="qr-code-outline" size={19} /></Pressable> : <Pressable accessibilityLabel="Go home" onPress={() => navigation.popToTop()} style={styles.headerButton}><Ionicons color={colors.ink} name="home-outline" size={19} /></Pressable>}
      </View>

      <View style={styles.eventHead}>
        <View style={styles.eventMeta}><Ionicons color={colors.muted} name={(eventType?.icon ?? 'ellipsis-horizontal-outline') as keyof typeof Ionicons.glyphMap} size={13} /><Text style={styles.eventMetaText}>{eventType?.label ?? 'Event'} · {startLabel}</Text></View>
        <Text numberOfLines={1} style={styles.title}>{event.title}</Text>
      </View>

      <View style={styles.tabs}>{TABS.map((item) => {
        const selected = tab === item.value;
        return <Pressable accessibilityRole="tab" accessibilityState={{ selected }} key={item.value} onPress={() => setTab(item.value)} style={[styles.tab, selected && styles.tabSelected]}><Ionicons color={selected ? colors.inverse : colors.muted} name={item.icon} size={15} /><Text style={[styles.tabText, selected && styles.tabTextSelected]}>{item.label}</Text></Pressable>;
      })}</View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {tab === 'overview' ? <OverviewTab dashboard={dashboard} ending={ending} event={event} onEnd={confirmEnd} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title })} onWrapped={() => navigation.navigate('EventWrapped', { eventId: event.id })} totalPeople={totalPeople} /> : null}
        {tab === 'orders' ? <OrdersTab dashboard={dashboard} event={event} onCancel={cancel} onComplete={complete} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title })} requests={requests} workingId={workingId} /> : null}
        {tab === 'gallery' ? <GalleryTab canUpload={dashboard.can_manage} event={event} navigation={navigation} photos={photos} /> : null}
        {tab === 'top' ? <TopTab dashboard={dashboard} divisions={divisions} people={people} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function OverviewTab({ dashboard, ending, event, onEnd, onRequest, onWrapped, totalPeople }: { dashboard: EventDashboard; ending: boolean; event: DrinkEvent; onEnd: () => void; onRequest: () => void; onWrapped: () => void; totalPeople: number }) {
  return <>
    <View style={styles.hero}>
      <View><Text style={styles.heroLabel}>DRINKS SERVED</Text><Text style={styles.heroNumber}>{dashboard.total_drinks}</Text></View>
      <View style={styles.heroSide}><Text style={styles.heroLabel}>YOU ARE</Text><Text style={styles.heroRole}>{ROLE_LABELS[dashboard.viewer_role].singular}</Text><Text style={styles.heroLabel}>STATUS</Text><Text style={styles.heroStatus}>{event.status}</Text></View>
    </View>
    {dashboard.viewer_role === 'guest' && event.status !== 'completed' ? <Pressable onPress={onRequest} style={styles.primaryAction}><View><Text style={styles.primaryActionTitle}>Request drink</Text><Text style={styles.primaryActionCaption}>Choose. Send. Done.</Text></View><Ionicons color={colors.inverse} name="arrow-forward" size={20} /></Pressable> : null}
    <View style={styles.stats}><MiniStat label="People" value={totalPeople} /><MiniStat label="Photos" value={dashboard.photo_count} /><MiniStat label="Bartenders" value={dashboard.bartender_count} /></View>
    <View style={styles.quietCard}><Text style={styles.quietLabel}>TOP BARTENDER</Text><Text style={styles.quietTitle}>{dashboard.top_bartender_name}</Text><Text style={styles.quietCaption}>{dashboard.top_bartender_drinks} drinks tonight</Text></View>
    {event.status === 'completed' ? <Pressable onPress={onWrapped} style={styles.wrapped}><Text style={styles.wrappedKicker}>THE NIGHT, WRAPPED</Text><Text style={styles.wrappedTitle}>Open the final recap</Text><Ionicons color="#B7FF00" name="sparkles" size={25} /></Pressable> : null}
    {dashboard.can_manage && event.status !== 'completed' ? <Pressable disabled={ending} onPress={onEnd} style={styles.endEvent}>{ending ? <ActivityIndicator color={colors.ink} /> : <Ionicons color={colors.ink} name="stop-circle-outline" size={18} />}<Text style={styles.endEventText}>End event</Text></Pressable> : null}
  </>;
}

function OrdersTab({ dashboard, event, onCancel, onComplete, onRequest, requests, workingId }: { dashboard: EventDashboard; event: DrinkEvent; onCancel: (id: string) => void; onComplete: (id: string) => void; onRequest: () => void; requests: DrinkRequest[]; workingId: string | null }) {
  const open = requests.filter((request) => request.request_status === 'assigned');
  const recent = requests.filter((request) => request.request_status !== 'assigned').slice(0, 8);
  return <>
    {dashboard.viewer_role === 'guest' && event.status !== 'completed' ? <Pressable onPress={onRequest} style={styles.primaryAction}><View><Text style={styles.primaryActionTitle}>Request drink</Text><Text style={styles.primaryActionCaption}>Your presets are ready</Text></View><Ionicons color={colors.inverse} name="add" size={21} /></Pressable> : null}
    <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{dashboard.viewer_role === 'guest' ? 'Your drinks' : 'Live queue'}</Text><Text style={styles.sectionCount}>{open.length}</Text></View>
    {open.length ? open.map((request) => <View key={request.request_id} style={styles.orderCard}>
      <View style={styles.orderTop}><View style={styles.orderIcon}><Ionicons color={colors.inverse} name="wine-outline" size={18} /></View><View style={styles.orderCopy}><Text style={styles.orderName}>{request.drink_name}</Text><Text style={styles.orderMeta}>{dashboard.viewer_role === 'guest' ? `With ${request.assigned_bartender_name}` : `For ${request.requester_name}`} · {request.strength}</Text></View></View>
      <View style={styles.orderActions}>{dashboard.viewer_role === 'guest' ? <Pressable disabled={workingId === request.request_id} onPress={() => onCancel(request.request_id)} style={styles.cancelOrder}><Text style={styles.cancelOrderText}>Cancel</Text></Pressable> : dashboard.viewer_role === 'bartender' ? <Pressable disabled={workingId === request.request_id} onPress={() => onComplete(request.request_id)} style={styles.doneOrder}>{workingId === request.request_id ? <ActivityIndicator color={colors.inverse} /> : <><Text style={styles.doneOrderText}>Mark complete</Text><Ionicons color={colors.inverse} name="checkmark" size={17} /></>}</Pressable> : null}</View>
    </View>) : <EmptyState icon="checkmark-circle-outline" title="All clear" text={dashboard.viewer_role === 'guest' ? 'No drink waiting right now.' : 'New requests will appear here.'} />}
    {recent.length ? <><Text style={styles.recentLabel}>RECENT</Text>{recent.map((request) => <View key={request.request_id} style={styles.recentRow}><Text numberOfLines={1} style={styles.recentName}>{request.drink_name}</Text><Text style={styles.recentStatus}>{request.request_status}</Text></View>)}</> : null}
  </>;
}

function GalleryTab({ canUpload, event, navigation, photos }: { canUpload: boolean; event: DrinkEvent; navigation: Props['navigation']; photos: EventPhoto[] }) {
  return <>
    <View style={styles.sectionHead}><View><Text style={styles.sectionTitle}>Shared gallery</Text><Text style={styles.sectionSubtitle}>Captured inside DRINK</Text></View>{canUpload ? <Pressable accessibilityLabel="Take photo" onPress={() => navigation.navigate('EventCamera', { eventId: event.id })} style={styles.cameraMini}><Ionicons color={colors.inverse} name="camera" size={18} /></Pressable> : null}</View>
    {photos.length ? <View style={styles.photoGrid}>{photos.slice(0, 8).map((photo) => <Image contentFit="cover" key={photo.id} source={{ uri: photo.signed_url }} style={styles.photo} transition={160} />)}</View> : <EmptyState icon="images-outline" title="No photos yet" text={canUpload ? 'Take the first one with the DRINK camera.' : 'Photos will appear here instantly.'} />}
    <Pressable onPress={() => navigation.navigate('EventGallery', { eventId: event.id, eventTitle: event.title, canUpload })} style={styles.quietButton}><Text style={styles.quietButtonText}>Open full gallery</Text><Ionicons color={colors.ink} name="arrow-forward" size={17} /></Pressable>
  </>;
}

function TopTab({ dashboard, divisions, people }: { dashboard: EventDashboard; divisions: Record<string, ProfileDivision>; people: EventPerson[] }) {
  const bartenders = people.filter((person) => person.role === 'bartender');
  return <>
    <View style={styles.topHero}><Ionicons color="#B7FF00" name="trophy" size={24} /><Text style={styles.topKicker}>TONIGHT'S LEADER</Text><Text style={styles.topName}>{dashboard.top_bartender_name}</Text><Text style={styles.topScore}>{dashboard.top_bartender_drinks} served</Text></View>
    <Text style={styles.recentLabel}>BARTENDERS</Text>
    {bartenders.length ? bartenders.map((person) => {
      const division = person.user_id ? divisions[person.user_id] : null;
      return <View key={person.id} style={styles.rankRow}><View style={styles.rankAvatar}><Text style={styles.rankInitial}>{person.name.charAt(0).toUpperCase()}</Text></View><View style={styles.rankCopy}><Text style={styles.rankName}>{person.name}</Text><Text style={styles.rankServes}>{division ? `${division.serves} career serves` : 'Invited bartender'}</Text></View>{division ? <View style={[styles.divisionBadge, division.division_name === 'Elite' && styles.eliteBadge]}><Text style={[styles.divisionText, division.division_name === 'Elite' && styles.eliteText]}>{division.division_name}</Text></View> : null}</View>;
    }) : <EmptyState icon="wine-outline" title="No bartenders yet" text="Invite one with the QR button above." />}
  </>;
}

function InviteSheet({ event, invite, onClose, onRole, role }: { event: DrinkEvent; invite: EventInvite | null; onClose: () => void; onRole: (role: EventRole) => void; role: EventRole | null }) {
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  return <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={styles.modalBackdrop}><View style={styles.inviteSheet}>
    <View style={styles.sheetHead}><View><Text style={styles.sheetKicker}>ROLE INVITE</Text><Text style={styles.sheetTitle}>Scan to join.</Text></View><Pressable onPress={onClose} style={styles.sheetClose}><Ionicons color={colors.ink} name="close" size={19} /></Pressable></View>
    <View style={styles.roleSwitch}>{ROLES.map((item) => <Pressable key={item} onPress={() => onRole(item)} style={[styles.roleSwitchItem, role === item && styles.roleSwitchSelected]}><Text style={[styles.roleSwitchText, role === item && styles.roleSwitchTextSelected]}>{ROLE_LABELS[item].singular}</Text></Pressable>)}</View>
    {url ? <><View style={styles.qr}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={205} value={url} /></View><Text style={styles.qrHint}>Scanning joins as {role} immediately.</Text><Pressable onPress={() => void Share.share({ message: `Join ${event.title} as ${role}: ${url}` })} style={styles.share}><Ionicons color={colors.inverse} name="share-outline" size={17} /><Text style={styles.shareText}>Share {role} link</Text></Pressable></> : <ActivityIndicator color={colors.ink} style={styles.qrLoader} />}
  </View></View></Modal>;
}

function MiniStat({ label, value }: { label: string; value: number }) { return <View style={styles.miniStat}><Text style={styles.miniValue}>{value}</Text><Text style={styles.miniLabel}>{label}</Text></View>; }
function EmptyState({ icon, text, title }: { icon: keyof typeof Ionicons.glyphMap; text: string; title: string }) { return <View style={styles.empty}><Ionicons color={colors.muted} name={icon} size={23} /><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyText}>{text}</Text></View>; }

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.9 },
  eventHead: { paddingHorizontal: 24, paddingTop: 9, paddingBottom: 19 }, eventMeta: { flexDirection: 'row', alignItems: 'center', gap: 7 }, eventMetaText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 9, textTransform: 'uppercase', letterSpacing: .7 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 33, letterSpacing: -1.5, marginTop: 9 },
  tabs: { height: 50, marginHorizontal: 20, padding: 4, borderRadius: 17, backgroundColor: colors.surface, flexDirection: 'row' }, tab: { flex: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center', gap: 2 }, tabSelected: { backgroundColor: colors.ink }, tabText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7.5 }, tabTextSelected: { color: colors.inverse },
  content: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 44 }, hero: { minHeight: 164, borderRadius: 27, backgroundColor: colors.ink, padding: 20, flexDirection: 'row', justifyContent: 'space-between' }, heroLabel: { color: '#92938E', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 }, heroNumber: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 69, lineHeight: 78, letterSpacing: -4, marginTop: 7 }, heroSide: { width: 116, borderLeftWidth: 1, borderLeftColor: '#353532', paddingLeft: 17 }, heroRole: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 16, marginTop: 5, marginBottom: 26 }, heroStatus: { color: '#B7FF00', fontFamily: fonts.semibold, fontSize: 12, textTransform: 'capitalize', marginTop: 5 },
  primaryAction: { minHeight: 72, borderRadius: 22, backgroundColor: colors.ink, marginTop: 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, primaryActionTitle: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, primaryActionCaption: { color: '#A9AAA5', fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 9 }, miniStat: { flex: 1, minHeight: 77, borderRadius: 19, backgroundColor: colors.surface, padding: 13 }, miniValue: { color: colors.ink, fontFamily: fonts.bold, fontSize: 22 }, miniLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, marginTop: 4 }, quietCard: { minHeight: 86, borderRadius: 21, backgroundColor: colors.surface, padding: 16, marginTop: 9 }, quietLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.1 }, quietTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, marginTop: 7 }, quietCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 },
  wrapped: { minHeight: 96, borderRadius: 23, backgroundColor: '#32126E', marginTop: 10, padding: 17, justifyContent: 'center' }, wrappedKicker: { color: '#B7FF00', fontFamily: fonts.extraBold, fontSize: 8, letterSpacing: 1.1 }, wrappedTitle: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 18, marginTop: 7 }, endEvent: { height: 48, marginTop: 10, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 }, endEventText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  sectionHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }, sectionTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, letterSpacing: -1 }, sectionSubtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 }, sectionCount: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 }, orderCard: { borderRadius: 22, backgroundColor: colors.surface, padding: 13, marginBottom: 8 }, orderTop: { flexDirection: 'row', alignItems: 'center' }, orderIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, orderCopy: { flex: 1, marginLeft: 12 }, orderName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, orderMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, textTransform: 'capitalize' }, orderActions: { alignItems: 'flex-end' }, doneOrder: { height: 40, borderRadius: 14, marginTop: 12, paddingHorizontal: 15, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 7 }, doneOrderText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10 }, cancelOrder: { paddingHorizontal: 4, paddingTop: 12 }, cancelOrderText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 }, recentLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2, marginTop: 26, marginBottom: 8 }, recentRow: { minHeight: 45, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, recentName: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, recentStatus: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, textTransform: 'uppercase' },
  empty: { minHeight: 185, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 }, emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginTop: 12 }, emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, textAlign: 'center', marginTop: 5 }, cameraMini: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 }, photo: { width: '49.3%', aspectRatio: .88, borderRadius: 15, backgroundColor: colors.surface }, quietButton: { minHeight: 55, borderRadius: 18, backgroundColor: colors.surface, marginTop: 10, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, quietButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  topHero: { minHeight: 190, borderRadius: 27, backgroundColor: colors.ink, padding: 20, alignItems: 'center', justifyContent: 'center' }, topKicker: { color: '#92938E', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, marginTop: 12 }, topName: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 27, letterSpacing: -1, marginTop: 7 }, topScore: { color: '#B7FF00', fontFamily: fonts.semibold, fontSize: 10, marginTop: 5 }, rankRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, rankAvatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, rankInitial: { color: colors.ink, fontFamily: fonts.bold, fontSize: 11 }, rankCopy: { flex: 1, marginLeft: 11 }, rankName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 }, rankServes: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 3 }, divisionBadge: { borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 6 }, divisionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8 }, eliteBadge: { backgroundColor: colors.ink }, eliteText: { color: '#B7FF00' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' }, inviteSheet: { minHeight: 550, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, padding: 22 }, sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, sheetKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 }, sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, letterSpacing: -1.2, marginTop: 5 }, sheetClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, roleSwitch: { height: 46, borderRadius: 16, padding: 4, backgroundColor: colors.surface, flexDirection: 'row', marginTop: 21 }, roleSwitchItem: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, roleSwitchSelected: { backgroundColor: colors.ink }, roleSwitchText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 }, roleSwitchTextSelected: { color: colors.inverse }, qr: { alignSelf: 'center', marginTop: 24, borderRadius: 20, overflow: 'hidden' }, qrHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, textAlign: 'center', marginTop: 13 }, qrLoader: { marginTop: 100 }, share: { height: 54, borderRadius: 18, backgroundColor: colors.ink, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
});
