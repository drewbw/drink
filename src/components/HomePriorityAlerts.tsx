import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getPriorityActivity, markActivityRead, type ActivityItem } from '../lib/activity';
import { leaveEvent } from '../lib/events';
import { getPendingFriendRequests, respondFriendRequest, type IncomingFriendRequest } from '../lib/friends';
import type { BartenderRequest } from '../lib/invites';
import { homeAlertCapacity, homeAlertRowHeight, homePriorityItems } from '../lib/homePriority';
import { getNotificationDestination, type NotificationDestination } from '../lib/notificationDestination';
import { getSessionUser, supabase } from '../lib/supabase';
import { createCoalescedRefresh } from '../lib/refresh';
import { withTimeout } from '../lib/network';
import { AppAlert as Alert } from '../lib/dialogs';
import { ProfileAvatar } from './ProfileAvatar';
import { AnimatedDecisionRow } from './AnimatedDecisionRow';
import { colors, fonts } from '../theme';
import { useLaunchHold } from '../lib/launchSettle';

type Props = { availableHeight?: number; onCount?: (count: number) => void; invitations: BartenderRequest[]; responding: Set<string>; onInvite: (request: BartenderRequest, accept: boolean, exit: () => Promise<void>) => Promise<void>; onProfile: (id: string) => void; onOpen: (destination: NotificationDestination) => void };
/** One shared budget for every alert type. This slot takes only the space Home can spare. */
export function HomePriorityAlerts({ availableHeight, onCount, invitations, responding, onInvite, onProfile, onOpen }: Props) {
  const [friends, setFriends] = useState<IncomingFriendRequest[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [height, setHeight] = useState(0);
  const [working, setWorking] = useState(new Set<string>());
  const [failed, setFailed] = useState(false);
  const { fontScale } = useWindowDimensions();
  const focused = useRef(false);
  const version = useRef(0);
  const busy = useRef(new Set<string>());
  const readIds = useRef(new Set<string>());
  // The boot curtain waits for the first read of your alerts (lib/launchSettle).
  const launchHold = useLaunchHold();
  const refresh = useMemo(() => createCoalescedRefresh(async () => {
    if (!focused.current || busy.current.size) return;
    const current = ++version.current;
    try {
      const { data, error } = await getSessionUser();
      if (error) throw error;
      if (!data.user) { if (focused.current && current === version.current) { setFriends([]); setActivity([]); } return; }
      const [requests, alerts] = await Promise.allSettled([
        data.user.is_anonymous ? Promise.resolve([]) : withTimeout(getPendingFriendRequests()), getPriorityActivity(),
      ]);
      if (!focused.current || current !== version.current) return;
      if (requests.status === 'fulfilled') setFriends(requests.value);
      if (alerts.status === 'fulfilled') setActivity(alerts.value.filter((item) => !readIds.current.has(item.id)));
      setFailed(requests.status === 'rejected' || alerts.status === 'rejected');
    } catch { if (focused.current && current === version.current) setFailed(true); }
    finally { launchHold(); }
  }, 300), [launchHold]);
  useFocusEffect(useCallback(() => {
    focused.current = true; let active = true;
    void refresh.run();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh.schedule(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh.schedule(); }, 30_000);
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    void getSessionUser().then(({ data }) => {
      if (!active || !supabase || !data.user) return;
      channel = supabase.channel(`home-priority-${data.user.id}-${Math.random().toString(36).slice(2, 10)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_notifications', filter: `recipient=eq.${data.user.id}` }, () => refresh.schedule())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_one=eq.${data.user.id}` }, () => refresh.schedule())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_two=eq.${data.user.id}` }, () => refresh.schedule()).subscribe();
    }).catch(() => undefined);
    return () => { active = false; focused.current = false; version.current++; refresh.cancelPending(); clearInterval(timer); foreground.remove(); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [refresh]));
  const answerFriend = async (request: IncomingFriendRequest, accept: boolean, exit: () => Promise<void>) => {
    const id = request.friendship_id;
    if (busy.current.has(id)) return;
    busy.current.add(id); version.current++; setWorking(new Set(busy.current));
    try { await respondFriendRequest(id, accept); await exit(); if (focused.current) setFriends((rows) => rows.filter((row) => row.friendship_id !== id)); }
    catch { if (focused.current) Alert.alert('Could not respond', 'The friend request has been kept. Try again.'); }
    finally { busy.current.delete(id); version.current++; if (focused.current) { setWorking(new Set(busy.current)); refresh.schedule(); } }
  };
  const destinationFor = (item: ActivityItem) => getNotificationDestination(item.kind === 'event-access' ? { ...item.data, screen: 'EventDetails' } : item.data);
  const open = async (item: ActivityItem) => {
    if (busy.current.has(item.id)) return;
    const destination = destinationFor(item);
    // Viewing an invitation is not answering it: backing out must leave it here until the
    // person joins (accept) or explicitly declines.
    if (isInvite(item)) { if (destination) onOpen(destination); return; }
    busy.current.add(item.id);
    if (destination) onOpen(destination);
    try { await markActivityRead([item.id]); readIds.current.add(item.id); if (focused.current) setActivity((rows) => rows.filter((row) => row.id !== item.id)); }
    catch { /* Keep the unread alert available for the next visit. */ }
    finally { busy.current.delete(item.id); if (focused.current) refresh.schedule(); }
  };
  /** Accept marks the invitation answered and opens the event; decline steps out of the event first. */
  const answerInvite = async (item: ActivityItem, accept: boolean, exit: () => Promise<void>) => {
    if (busy.current.has(item.id)) return;
    busy.current.add(item.id); version.current++; setWorking(new Set(busy.current));
    try {
      const eventId = typeof item.data.eventId === 'string' ? item.data.eventId : null;
      if (!accept && eventId) {
        try { await withTimeout(leaveEvent(eventId)); }
        catch (error) { if (!/not part of this event/i.test(String((error as { message?: unknown })?.message ?? error))) throw error; }
      }
      await markActivityRead([item.id]);
      readIds.current.add(item.id);
      await exit();
      if (focused.current) setActivity((rows) => rows.filter((row) => row.id !== item.id));
      const destination = accept ? destinationFor(item) : null;
      if (destination) onOpen(destination);
    } catch { if (focused.current) Alert.alert(accept ? 'Could not join' : 'Could not decline', 'The invitation has been kept. Try again.'); }
    finally { busy.current.delete(item.id); version.current++; if (focused.current) { setWorking(new Set(busy.current)); refresh.schedule(); } }
  };
  const items = homePriorityItems(friends, invitations, activity);
  useEffect(() => { onCount?.(items.length); }, [items.length, onCount]);
  const capacity = homeAlertCapacity(availableHeight ?? height, fontScale);
  const visible = items.slice(0, capacity);
  const rowHeight = homeAlertRowHeight(fontScale);
  return <View testID="home-priority-slot" onLayout={(event) => { if (availableHeight === undefined) setHeight(event.nativeEvent.layout.height); }} style={[styles.slot, availableHeight !== undefined && { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', marginVertical: visible.length || (failed && capacity > 0) ? 8 : 0 }]}>
    {visible.length ? <>
      {visible.map((item) => {
        if (item.type === 'activity' && isInvite(item.activity)) {
          const invite = item.activity;
          const disabled = working.has(invite.id);
          return <AnimatedDecisionRow key={item.key} height={rowHeight} onDecision={(accept, exit) => answerInvite(invite, accept, exit)}>{(respond, pending) => <View style={[styles.row, { minHeight: rowHeight }]}>
            <Pressable disabled={disabled || pending} accessibilityRole="button" accessibilityLabel={`Open ${invite.title}. ${invite.body}`} onPress={() => { void open(invite); }} style={styles.person}>
              <View style={styles.icon}><Ionicons name="mail-outline" color={colors.ink} size={18} /></View><View style={styles.copy}><Text numberOfLines={1} style={styles.name}>{invite.title}</Text><Text numberOfLines={1} style={styles.meta}>{invite.body}</Text></View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Decline ${invite.title}`} disabled={disabled || pending} onPress={() => Alert.alert('Decline invitation?', 'You will be taken off this event. The host can invite you again.', [{ text: 'Keep', style: 'cancel' }, { text: 'Decline', style: 'destructive', onPress: () => respond(false) }])} style={[styles.action, (disabled || pending) && styles.disabled]}><Ionicons name="close" color={colors.muted} size={18} /></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Join ${invite.title}`} disabled={disabled || pending} onPress={() => respond(true)} style={[styles.action, styles.accept, (disabled || pending) && styles.disabled]}>{disabled || pending ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons name="checkmark" color={colors.inverse} size={18} />}</Pressable>
          </View>}</AnimatedDecisionRow>;
        }
        if (item.type === 'activity') return <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.activity.title + '. ' + item.activity.body} onPress={() => { void open(item.activity); }} style={[styles.row, { minHeight: rowHeight }]}>
          <View style={styles.icon}><Ionicons name="mail-outline" color={colors.ink} size={18} /></View><View style={styles.copy}><Text numberOfLines={1} style={styles.name}>{item.activity.title}</Text><Text numberOfLines={1} style={styles.meta}>{item.activity.body}</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={16} />
        </Pressable>;
        const friend = item.type === 'friend';
        const name = friend ? item.request.display_name : item.request.host_name;
        const disabled = friend ? working.has(item.request.friendship_id) : responding.has(item.request.request_id);
        const label = friend ? `friend request from ${name}` : `invitation to ${item.request.event_title}`;
        const decide = async (accept: boolean, exit: () => Promise<void>) => {
          if (item.type === 'friend') { await answerFriend(item.request, accept, exit); return; }
          const id = item.request.request_id;
          if (busy.current.has(id)) return;
          busy.current.add(id); version.current++;
          try { await onInvite(item.request, accept, exit); }
          finally { busy.current.delete(id); version.current++; if (focused.current) refresh.schedule(); }
        };
        return <AnimatedDecisionRow key={item.key} height={rowHeight} onDecision={decide}>{(respond, pending) => <View style={[styles.row, { minHeight: rowHeight }]}>
          <Pressable disabled={!friend || disabled || pending} accessibilityRole={friend ? 'button' : undefined} accessibilityLabel={`View ${name}'s profile`} onPress={() => { if (item.type === 'friend' && !disabled && !pending) onProfile(item.request.profile_id); }} style={styles.person}>
            <ProfileAvatar name={name} uri={friend ? item.request.avatar_url : null} size={32} /><View style={styles.copy}><Text numberOfLines={1} style={styles.name}>{friend ? name : item.request.event_title}</Text><Text numberOfLines={1} style={styles.meta}>{friend ? 'Friend request' : `${name} invited you to the bar`}</Text></View>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Decline ${label}`} disabled={disabled || pending} onPress={() => respond(false)} style={[styles.action, (disabled || pending) && styles.disabled]}><Ionicons name="close" color={colors.muted} size={18} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Accept ${label}`} disabled={disabled || pending} onPress={() => respond(true)} style={[styles.action, styles.accept, (disabled || pending) && styles.disabled]}>{disabled || pending ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons name="checkmark" color={colors.inverse} size={18} />}</Pressable>
        </View>}</AnimatedDecisionRow>;
      })}
    </> : failed && capacity > 0 ? <Pressable accessibilityRole="button" onPress={() => { void refresh.run(); }} style={styles.empty}><Ionicons name="refresh-outline" color={colors.muted} size={17} /><Text style={[styles.meta, { flex: 1 }]}>Couldn’t refresh alerts. Tap to retry.</Text></Pressable> : null}
  </View>;
}
/** Event invitations stay until answered; other alerts (access notices) clear once opened. */
const isInvite = (item: ActivityItem) => item.kind === 'event-invite';
const styles = StyleSheet.create({
  slot: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0, marginVertical: 8, overflow: 'hidden' },
  row: { paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }, person: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }, copy: { flex: 1, minWidth: 0, gap: 3 }, name: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink }, meta: { fontFamily: fonts.regular, fontSize: 10, color: colors.muted }, icon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', marginRight: 4 }, action: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }, accept: { backgroundColor: colors.ink, height: 36, width: 36, marginHorizontal: 4 }, disabled: { opacity: .5 }, empty: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
