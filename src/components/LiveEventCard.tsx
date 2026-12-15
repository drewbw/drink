import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { SpringPressable } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { useAmbientMotion } from '../lib/motionActivity';
import { useReducedMotion } from '../lib/motionPreferences';
import { getEventDashboard, ROLE_LABELS, type DrinkEvent, type EventDashboard } from '../lib/events';
import { getSessionUser, supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';

type Face = { key: string; name: string; uri: string | null };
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
      const { data: people, error } = await client.from('event_people').select('id,user_id,name').eq('event_id', event.id).order('created_at', { ascending: false }).limit(4);
      if (error || !people) return [];
      const ids = people.map((person) => person.user_id).filter((id): id is string => !!id);
      const avatars = new Map<string, string | null>();
      if (ids.length) {
        const { data: profiles } = await client.from('profiles').select('id,avatar_url').in('id', ids);
        for (const profile of profiles ?? []) avatars.set(profile.id as string, (profile.avatar_url as string | null) ?? null);
      }
      return people.map((person) => ({ key: person.id as string, name: person.name as string, uri: person.user_id ? avatars.get(person.user_id) ?? null : null }));
    };
    [waiting, faces] = await Promise.all([countQuery().catch(() => null), faceQuery().catch(() => [])]);
  }
  return { dashboard, waiting, faces, userId };
}

function statusLabel(event: DrinkEvent, now: number) {
  if (event.status === 'live') return 'LIVE';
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
  const meta = [role ? ROLE_LABELS[role].singular : null, people != null ? `${people} ${people === 1 ? 'person' : 'people'}` : null].filter(Boolean).join(' · ');

  // One pill for the queue (or the guest's own order), with the other stat as quiet text beside it.
  type Stat = { icon: keyof typeof Ionicons.glyphMap; label: string; busy?: boolean };
  let pill: Stat | null = null;
  const quiet: string[] = [];
  if (live && extras?.waiting != null) {
    if (role === 'guest') { if (extras.waiting > 0) pill = { icon: 'time-outline', label: extras.waiting > 1 ? `${extras.waiting} orders coming` : 'Your drink is coming', busy: true }; }
    else pill = extras.waiting ? { icon: 'receipt-outline', label: `${extras.waiting} waiting`, busy: true } : { icon: 'checkmark-circle-outline', label: 'Queue clear' };
  }
  if (live && dashboard) quiet.push(`${dashboard.total_drinks} poured`);
  if (!live) quiet.push(new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at)));
  if (extras && !pill && !quiet.length) quiet.push('Back to the event');

  // Tiny pop on the pill when the count changes (not on first load).
  const pop = useRef(new Animated.Value(1)).current;
  const popKey = pill?.label ?? null;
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
  const faces = extras?.faces ?? [];
  const label = `${live ? 'Live now' : status}. ${event.title}. ${meta}.${pill ? ` ${pill.label}.` : ''} Back to the event.`;

  return <SpringPressable
    accessibilityRole="button"
    accessibilityLabel={label}
    scaleTo={1}
    onPressIn={() => press(true)}
    onPressOut={() => press(false)}
    onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onPress(); }}
  >
    <Animated.View style={[styles.card, compact && styles.cardCompact, { transform: [{ scaleX: squishX }, { scaleY: squishY }] }]}>
      <View style={styles.copy}>
        <View style={styles.statusRow}>
          {live ? <View style={styles.dotWrap}>
            <Animated.View style={[styles.ring, { opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [.5, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }]} />
            <View style={styles.dot} />
          </View> : null}
          <Text numberOfLines={1} style={[styles.status, live && styles.statusLive]}>{live ? 'LIVE' : status.toUpperCase()}</Text>
          {meta && !tile ? <Text numberOfLines={1} style={styles.meta}>  ·  {meta}</Text> : null}
        </View>
        <Text numberOfLines={tile ? 2 : 1} style={[styles.title, compact && styles.titleCompact, tile && styles.titleTile]}>{event.title}</Text>
        {compact ? null : <View style={styles.statsRow}>
          {pill ? <Animated.View style={[styles.pill, { transform: [{ scale: pop }] }]}>
            {pill.busy ? <View style={styles.pillDot} /> : null}
            <Ionicons name={pill.icon} size={12} color={pill.busy ? colors.inverse : colors.onInk} />
            <Text numberOfLines={1} style={[styles.pillText, pill.busy && styles.pillTextBusy]}>{pill.label}</Text>
          </Animated.View> : null}
          {quiet.length ? <Text numberOfLines={1} style={styles.stats}>{quiet.join('  ·  ')}</Text> : null}
        </View>}
      </View>
      {faces.length && !compact ? <View style={styles.faces}>
        {faces.slice(0, 3).map((face, index) => <View key={face.key} style={[styles.face, index > 0 && styles.faceOverlap, { zIndex: 3 - index }]}>
          <ProfileAvatar name={face.name} uri={face.uri} size={24} />
        </View>)}
      </View> : null}
      {tile ? null : <View style={[styles.go, compact && styles.goCompact]}>
        <Animated.View style={{ transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 3] }) }] }}>
          <Ionicons name="chevron-forward" size={18} color={colors.ink} />
        </Animated.View>
      </View>}
    </Animated.View>
  </SpringPressable>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, backgroundColor: colors.ink, paddingLeft: 18, paddingRight: 14, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  // Matches the slim recap card beside it: same height and corners.
  cardCompact: { height: LIVE_CARD_SLIM, borderRadius: 20, paddingLeft: 18, paddingRight: 14, paddingVertical: 0, gap: 10 },
  titleCompact: { fontSize: 16, lineHeight: 21, letterSpacing: -.4 },
  // Half width: no button, and a long name gets a second line instead of being cut short.
  titleTile: { fontSize: 14, lineHeight: 18, letterSpacing: -.2, marginTop: 4 },
  goCompact: { width: 32, height: 32, borderRadius: 16 },
  copy: { flex: 1, minWidth: 0 },
  statusRow: { flexDirection: 'row', alignItems: 'center', minHeight: 14 },
  dotWrap: { width: 7, height: 7, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#B4DFBE' },
  ring: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#B4DFBE' },
  status: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 9.5, letterSpacing: 1.2 },
  statusLive: { color: colors.inverse },
  meta: { flexShrink: 1, color: colors.onInkFaint, fontFamily: fonts.medium, fontSize: 11 },
  title: { color: colors.inverse, fontFamily: fonts.medium, fontSize: 18, lineHeight: 24, letterSpacing: -.5, marginTop: 3 },
  // Fixed height so the row is reserved while extras load and nothing jumps.
  statsRow: { flexDirection: 'row', alignItems: 'center', height: 24, marginTop: 6, gap: 8, minWidth: 0 },
  pill: { flexShrink: 1, minWidth: 0, height: 24, borderRadius: 12, paddingHorizontal: 8, backgroundColor: colors.onInkLine, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#F2B66D' },
  pillText: { flexShrink: 1, color: colors.onInk, fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, includeFontPadding: false },
  pillTextBusy: { color: colors.inverse },
  stats: { flexShrink: 1, color: colors.onInk, fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  faces: { flexDirection: 'row', alignItems: 'center' },
  face: { borderRadius: 10, borderWidth: 2, borderColor: colors.ink },
  faceOverlap: { marginLeft: -8 },
  go: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
});