import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getMyActivity, markActivityRead, type ActivityItem } from '../lib/activity';
import { getNotificationDestination, type NotificationDestination } from '../lib/notificationDestination';
import { getSessionUser, supabase } from '../lib/supabase';
import { createCoalescedRefresh } from '../lib/refresh';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';

export function HomeActivity({ onOpen }: { onOpen: (destination: NotificationDestination) => void }) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const focused = useRef(false);
  const version = useRef(0);
  const working = useRef(false);
  const seenReads = useRef(new Set<string>());
  const refresh = useMemo(() => createCoalescedRefresh(async () => {
    if (!focused.current) return;
    const current = ++version.current;
    try { const next = await getMyActivity(); if (focused.current && current === version.current) { setItems((old) => {
      const boundary = next.items[next.items.length - 1];
      const older = next.items.length === 30 && boundary ? old.filter((item) => item.created_at < boundary.created_at || item.created_at === boundary.created_at && item.id < boundary.id) : [];
      return [...next.items, ...older].map((item) => seenReads.current.has(item.id) ? { ...item, read_at: item.read_at ?? new Date().toISOString() } : item);
    }); setUnread(next.unread); setMore(next.items.length === 30); setFailed(false); setLoaded(true); } }
    catch { if (focused.current && current === version.current) setFailed(true); }
  }, 300), []);
  useFocusEffect(useCallback(() => {
    focused.current = true; let current = true;
    void refresh.run();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh.schedule(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh.schedule(); }, 30_000);
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    void getSessionUser().then(({ data }) => { if (!current || !supabase || !data.user) return; channel = supabase.channel(`home-activity-${data.user.id}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { event: '*', schema: 'public', table: 'activity_notifications', filter: `recipient=eq.${data.user.id}` }, () => refresh.schedule()).subscribe(); }).catch(() => undefined);
    return () => { current = false; focused.current = false; version.current++; refresh.cancelPending(); clearInterval(timer); foreground.remove(); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [refresh]));
  const read = async (item?: ActivityItem) => {
    if (working.current) return;
    // Opening a direct event invite must not consume it: it stays until the person joins or declines on Home.
    // Bartender invites (screen Home / inviteRequestId) are answered elsewhere and never listed on Home, so they still mark read here.
    if (item?.kind === 'event-invite' && item.data.screen !== 'Home' && !item.data.inviteRequestId) { const destination = getNotificationDestination(item.data); if (destination) onOpen(destination); return; }
    working.current = true;
    try {
      await markActivityRead(item ? [item.id] : undefined);
      if (focused.current) {
        for (const row of item ? [item] : items) seenReads.current.add(row.id);
        setItems((rows) => rows.map((row) => !item || row.id === item.id ? { ...row, read_at: row.read_at ?? new Date().toISOString() } : row));
        setUnread((value) => item ? Math.max(0, value - (item.read_at ? 0 : 1)) : 0);
      }
    } catch (error) { if (focused.current) Alert.alert('Could not mark activity read', errorText(error)); }
    finally { working.current = false; refresh.schedule(); }
    if (item && focused.current) { const destination = getNotificationDestination(item.data); if (destination) onOpen(destination); }
  };
  const loadMore = async () => {
    if (working.current || !items.length) return;
    working.current = true; setLoading(true);
    const current = version.current;
    try { const next = await getMyActivity(items[items.length - 1]); if (focused.current && current === version.current) { setItems((old) => [...new Map([...old, ...next.items].map((item) => [item.id, item])).values()]); setMore(next.items.length === 30); setUnread(next.unread); } }
    catch (error) { if (focused.current) Alert.alert('Could not load activity', errorText(error)); }
    finally { working.current = false; if (focused.current) setLoading(false); }
  };
  return <View style={styles.section}>
    <View style={styles.heading}><View style={styles.headingCopy}><Text style={styles.title}>Notifications</Text>{unread ? <View style={styles.badge}><Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text></View> : null}</View>{unread ? <Pressable accessibilityRole="button" onPress={() => { void read(); }} style={styles.mark}><Text style={styles.markText}>Mark all read</Text></Pressable> : null}</View>
    {failed ? <Pressable accessibilityRole="button" onPress={() => { void refresh.run(); }} style={styles.empty}><Text style={styles.meta}>Activity couldn’t refresh. Tap to retry.</Text></Pressable> : null}
    {loaded && !items.length && !failed ? <View style={styles.empty}><Ionicons name="checkmark-circle-outline" color={colors.muted} size={18} /><Text style={styles.meta}>You’re all caught up.</Text></View> : null}
    {(expanded ? items : items.slice(0, 5)).map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.read_at ? '' : 'Unread: '}${item.title}. ${item.body}`} onPress={() => { void read(item); }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={[styles.icon, !item.read_at && styles.iconUnread]}><Ionicons name={item.kind === 'drink-ready' ? 'wine-outline' : item.kind === 'new-order' ? 'receipt-outline' : item.kind.includes('invite') ? 'mail-outline' : item.kind === 'event-ended' ? 'flag-outline' : item.kind === 'stay-announcement' ? 'megaphone-outline' : item.kind === 'stay-room' ? 'bed-outline' : item.kind === 'stay-amenity-request' ? 'gift-outline' : item.kind === 'stay-amenity-on-the-way' ? 'walk-outline' : item.kind === 'stay-amenity-delivered' ? 'checkmark-done-outline' : item.kind === 'moment-comment' ? 'chatbubble-ellipses-outline' : 'notifications-outline'} color={colors.ink} size={18} /></View>
      <View style={styles.copy}><Text style={[styles.itemTitle, !item.read_at && styles.unread]}>{item.title}</Text>{item.body ? <Text style={styles.meta}>{item.body}</Text> : null}<Text style={styles.time}>{new Date(item.created_at).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Text></View>{!item.read_at ? <View style={styles.dot} /> : null}
    </Pressable>)}
    {items.length > 5 ? <Pressable accessibilityRole="button" onPress={() => setExpanded((value) => !value)} style={styles.more}><Text style={styles.markText}>{expanded ? 'Show less' : 'View all activity'}</Text></Pressable> : null}
    {expanded && more ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => { void loadMore(); }} style={styles.more}>{loading ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.markText}>Load older activity</Text>}</Pressable> : null}
  </View>;
}
const styles = StyleSheet.create({
  section: { marginBottom: 18 }, heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }, headingCopy: { flexDirection: 'row', alignItems: 'center', gap: 8 }, title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 }, badge: { minWidth: 21, minHeight: 21, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, badgeText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 9 }, mark: { minHeight: 44, justifyContent: 'center' }, markText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 10 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }, icon: { width: 35, height: 35, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, iconUnread: { backgroundColor: colors.surfacePressed }, copy: { flex: 1, gap: 4 }, itemTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 }, unread: { fontFamily: fonts.bold }, meta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16 }, time: { color: colors.faint, fontFamily: fonts.regular, fontSize: 8, marginTop: 3 }, pressed: { opacity: .6 }, dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.ink, marginTop: 8 }, empty: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }, more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
