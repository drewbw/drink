import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { SpringPressable } from './Motion';
import { EventTypeArt } from './EventTypePicker';
import { RoleAvatar, SOFT_LINE } from './RoleAvatar';
import { useAmbientMotion } from '../lib/motionActivity';
import { useReducedMotion } from '../lib/motionPreferences';
import { getEventDashboard, ROLE_LABELS, type DrinkEvent, type EventDashboard, type EventRole } from '../lib/events';
import { getSessionUser, supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';

type Face = { key: string; name: string; role: EventRole; uri: string | null };
type Extras = { dashboard: EventDashboard | null; waiting: number | null; faces: Face[]; userId: string | null };

/** Light, fail-soft extras for the card: one dashboard RPC, one head-only count, and up to four faces. */
async function loadExtras(event: DrinkEvent): Promise<Extras> {
  const client = supabase;
  const { data } = await getSessionUser().catch(() => ({ data: { user: null } }));
  const userId = data.user?.id ?? null;
  const dashboard = await getEventDashboard(event.id).catch(() => null);
  const role = dashboard?.viewer_role ?? (userId && userId === event.owner_id ? 'host' : 'guest');
  let waiting: number | null = null;
  let faces: Face[] = [];
  if (client) {
    const countQuery = async () => {
      if (event.status !== 'live') return null;
      let query = client.rpc('get_event_drink_requests', { target_event_id: event.id }, { head: true, count: 'exact' }).eq('request_status', 'assigned');
      if (role === 'guest' && userId) query = query.eq('requester_id', userId);
      const { count, error } = await query;
      return error ? null : count ?? 0;
    };
    const faceQuery = async () => {
      const { data: people, error } = await client.from('event_people').select('id,user_id,name,role').eq('event_id', event.id).order('created_at', { ascending: false }).limit(4);
      if (error || !people) return [];
      const ids = people.map((person) => person.user_id).filter((id): id is string => !!id);
      const avatars = new Map<string, string | null>();
      if (ids.length) {
        const { data: profiles } = await client.from('profiles').select('id,avatar_url').in('id', ids);
        for (const profile of profiles ?? []) avatars.set(profile.id as string, (profile.avatar_url as string | null) ?? null);
      }
      return people.map((person) => ({ key: person.id as string, name: person.name as string, role: person.role as EventRole, uri: person.user_id ? avatars.get(person.user_id) ?? null : null }));
    };
    [waiting, faces] = await Promise.all([countQuery().catch(() => null), faceQuery().catch(() => [])]);
  }
  return { dashboard, waiting, faces, userId };
}

function statusLabel(event: DrinkEvent, now: number) {
  if (event.status === 'live') return 'Live now';
  const minutes = Math.round((new Date(event.starts_at).getTime() - now) / 60000);
  if (minutes <= 1) return 'Starting now';
  if (minutes < 60) return `Starts in ${minutes}m`;
  if (minutes < 60 * 24) return `Starts in ${Math.round(minutes / 60)}h`;
  return `Starts ${new Intl.DateTimeFormat('en-NZ', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at))}`;
}

/** The slim card's height, the same as the slim recap card's. */
export const LIVE_CARD_SLIM = 72;

/** slim: status and title only, at the slim recap card's height, for when Home is short of room while the recap is out.
 *  tile: the same at half width, beside the recap card. */
export function LiveEventCard({ event, onPress, size = 'full' }: { event: DrinkEvent; onPress: () => void; size?: 'full' | 'slim' | 'tile' }) {
  const compact = size !== 'full';
  const tile = size === 'tile';
  const { width } = useWindowDimensions();
  const ambient = useAmbientMotion();
  const reduced = useReducedMotion();
  const live = event.status === 'live';
  const [extras, setExtras] = useState<Extras | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Refresh whenever Home hands over a fresh event object (each focus); keep old numbers while loading.
  useEffect(() => {
    let current = true;
    void loadExtras(event).then((next) => { if (current) setExtras(next); }).catch(() => undefined);
    return () => { current = false; };
  }, [event]);
  useEffect(() => { setExtras(null); }, [event.id]);
  useEffect(() => {
    if (live) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [live]);

  // Soft sonar ring behind the LIVE dot.
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live || !ambient) { ring.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(ring, { toValue: 1, duration: 1600, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
      Animated.delay(500),
    ]));
    loop.start();
    return () => loop.stop();
  }, [ambient, live, ring]);

  // The chevron leans forward only while pressed; no idle animation, so the card stays calm.
  const nudge = useRef(new Animated.Value(0)).current;

  // Liquid press: a slight squish (wider than tall) that springs back with a touch of wobble.
  const squishX = useRef(new Animated.Value(1)).current;
  const squishY = useRef(new Animated.Value(1)).current;
  const press = (down: boolean) => {
    if (reduced) return;
    const config = down ? { damping: 18, stiffness: 420, mass: .5 } : { damping: 9, stiffness: 260, mass: .6 };
    Animated.parallel([
      Animated.spring(squishX, { toValue: down ? .976 : 1, ...config, useNativeDriver: true }),
      Animated.spring(squishY, { toValue: down ? .962 : 1, ...config, useNativeDriver: true }),
    ]).start();
    if (down) {
      nudge.stopAnimation();
      Animated.spring(nudge, { toValue: 1, damping: 14, stiffness: 300, mass: .5, useNativeDriver: true }).start();
    } else {
      Animated.spring(nudge, { toValue: 0, damping: 8, stiffness: 220, mass: .5, useNativeDriver: true }).start();
    }
  };

  const dashboard = extras?.dashboard ?? null;
  const role = dashboard?.viewer_role ?? (extras?.userId && extras.userId === event.owner_id ? 'host' : extras ? 'guest' : null);
  const people = dashboard ? dashboard.guest_count + dashboard.host_count + dashboard.bartender_count : null;
  const roleName = role ? ROLE_LABELS[role].singular : null;

  // The numbers under the line. Drinks poured holds its place while the rest loads, so nothing shifts.
  type Stat = { key: string; value: string; label: string; busy?: boolean };
  const stats: Stat[] = [];
  const waiting = extras?.waiting ?? null;
  if (live) {
    stats.push({ key: 'poured', value: dashboard ? dashboard.total_drinks.toLocaleString() : '–', label: 'Poured' });
    // A guest only hears about their own order, and only while there is one.
    if (waiting != null && (role !== 'guest' || waiting > 0)) stats.push({ key: 'waiting', value: waiting.toLocaleString(), label: role === 'guest' ? 'On the way' : 'Waiting', busy: waiting > 0 });
  } else {
    const starts = new Date(event.starts_at);
    stats.push({ key: 'starts', value: new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit' }).format(starts), label: new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' }).format(starts) });
  }

  // Tiny pop on the queue when the count changes (not on first load).
  const pop = useRef(new Animated.Value(1)).current;
  const popKey = waiting == null ? null : String(waiting);
  const lastPopKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastPopKey.current;
    lastPopKey.current = popKey;
    if (!popKey || !previous || previous === popKey || reduced) return;
    pop.stopAnimation();
    pop.setValue(1.08);
    Animated.spring(pop, { toValue: 1, damping: 9, stiffness: 320, mass: .5, useNativeDriver: true, isInteraction: false }).start();
  }, [pop, popKey, reduced]);

  const status = statusLabel(event, now);
  const faces = (extras?.faces ?? []).slice(0, width < 360 ? 2 : 3);
  const more = people == null ? 0 : Math.max(0, people - faces.length);
  const label = [status, event.title, roleName, people == null ? null : `${people} ${people === 1 ? 'person' : 'people'}`, ...stats.filter((stat) => stat.value !== '–').map((stat) => live ? `${stat.value} ${stat.label.toLowerCase()}` : `${stat.label}, ${stat.value}`), 'Back to the event'].filter(Boolean).join('. ');

  return <SpringPressable
    accessibilityRole="button"
    accessibilityLabel={label}
    scaleTo={1}
    onPressIn={() => press(true)}
    onPressOut={() => press(false)}
    onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onPress(); }}
  >
    <Animated.View style={[styles.card, compact && styles.cardCompact, { transform: [{ scaleX: squishX }, { scaleY: squishY }] }]}>
      <View style={styles.head}>
        {tile ? null : <EventTypeArt size={44} type={event.event_type} />}
        <View style={styles.copy}>
          <Text numberOfLines={tile ? 2 : 1} style={[styles.title, tile && styles.titleTile]}>{event.title}</Text>
          <View style={styles.statusRow}>
            {live ? <View style={styles.dotWrap}>
              <Animated.View style={[styles.dot, styles.ring, { opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [.45, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] }]} />
              <View style={styles.dot} />
            </View> : null}
            <Text numberOfLines={1} style={styles.status}>{status}{roleName && !tile ? ` · ${roleName}` : ''}</Text>
          </View>
        </View>
        {tile ? null : <Animated.View style={{ transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 3] }) }] }}>
          <Ionicons name="chevron-forward" size={17} color={colors.faint} />
        </Animated.View>}
      </View>
      {compact ? null : <View style={styles.foot}>
        {stats.map((stat) => <View key={stat.key} style={styles.stat}>
          <Animated.Text numberOfLines={1} style={[styles.value, stat.key === 'waiting' && styles.valuePop, stat.key === 'waiting' && { transform: [{ scale: pop }] }]}>{stat.value}</Animated.Text>
          <View style={styles.statLabelRow}>
            {stat.busy ? <View style={styles.busyDot} /> : null}
            <Text numberOfLines={1} style={styles.statLabel}>{stat.label}</Text>
          </View>
        </View>)}
        <View style={styles.faces}>
          {faces.map((face, index) => <View key={face.key} style={[styles.face, index > 0 && styles.faceOverlap, { zIndex: 3 - index }]}>
            <RoleAvatar name={face.name} role={face.role} size={28} uri={face.uri} />
          </View>)}
          {faces.length && more ? <Text style={styles.more}>+{more.toLocaleString()}</Text> : null}
        </View>
      </View>}
    </Animated.View>
  </SpringPressable>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: 1, borderColor: SOFT_LINE, backgroundColor: colors.canvas, paddingHorizontal: 15, paddingVertical: 13 },
  // Matches the slim recap card beside it: same height and corners.
  cardCompact: { height: LIVE_CARD_SLIM, borderRadius: 20, paddingVertical: 0, justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -.4 },
  // Half width: a long name gets a second line instead of being cut short.
  titleTile: { fontSize: 14, lineHeight: 18, letterSpacing: -.2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  dotWrap: { width: 7, height: 7, marginRight: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#4FAE74' },
  ring: { position: 'absolute' },
  status: { flexShrink: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  // The height is held while the extras load, so nothing jumps.
  foot: { flexDirection: 'row', alignItems: 'center', gap: 22, minHeight: 50, marginTop: 13, paddingTop: 12, borderTopWidth: 1, borderTopColor: SOFT_LINE },
  stat: { flexShrink: 0 },
  value: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -.5 },
  valuePop: { alignSelf: 'flex-start' },
  statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statLabel: { flexShrink: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 15 },
  busyDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#E9A03B' },
  faces: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto' },
  face: { borderRadius: 16, borderWidth: 2, borderColor: colors.canvas, backgroundColor: colors.canvas },
  faceOverlap: { marginLeft: -10 },
  more: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, marginLeft: 5 },
});
