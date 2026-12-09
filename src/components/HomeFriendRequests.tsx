import { AppAlert as Alert } from '../lib/dialogs';
import { ProfileAvatar } from './ProfileAvatar';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getPendingFriendRequests, respondFriendRequest, type IncomingFriendRequest } from '../lib/friends';
import { getSessionUser, supabase } from '../lib/supabase';
import { createCoalescedRefresh } from '../lib/refresh';
import { withTimeout } from '../lib/network';
import { colors, fonts } from '../theme';

export function HomeFriendRequests({ onProfile, onAll }: { onProfile: (profileId: string) => void; onAll: () => void }) {
  const [requests, setRequests] = useState<IncomingFriendRequest[]>([]);
  const [working, setWorking] = useState(new Set<string>());
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const focused = useRef(false);
  const version = useRef(0);
  const busy = useRef(new Set<string>());
  const refresh = useMemo(() => createCoalescedRefresh(async () => {
    if (!focused.current) return;
    const readVersion = ++version.current;
    try {
      const { data } = await getSessionUser();
      if (!data.user || data.user.is_anonymous) return;
      const rows = await withTimeout(getPendingFriendRequests());
      if (focused.current && readVersion === version.current) { setRequests(rows); setFailed(false); }
    } catch { if (focused.current && readVersion === version.current) setFailed(true); }
  }), []);
  useFocusEffect(useCallback(() => {
    let active = true;
    focused.current = true;
    setWorking(new Set(busy.current));
    void refresh.run();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh.schedule(); });
    const interval = setInterval(() => { if (AppState.currentState === 'active') refresh.schedule(); }, 30_000);
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    void getSessionUser().then(({ data }) => {
      if (!active || !data.user || data.user.is_anonymous || !supabase) return;
      channel = supabase.channel(`home-friend-requests-${data.user.id}-${Math.random().toString(36).slice(2, 10)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_one=eq.${data.user.id}` }, () => refresh.schedule())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_two=eq.${data.user.id}` }, () => refresh.schedule()).subscribe();
    }).catch(() => undefined);
    return () => { active = false; focused.current = false; version.current++; refresh.cancelPending(); clearInterval(interval); foreground.remove(); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [refresh]));
  const answer = async (request: IncomingFriendRequest, accept: boolean) => {
    if (busy.current.has(request.friendship_id)) return;
    busy.current.add(request.friendship_id); version.current++;
    setWorking(new Set(busy.current));
    try {
      await respondFriendRequest(request.friendship_id, accept);
      if (focused.current) setRequests((current) => current.filter((row) => row.friendship_id !== request.friendship_id));
    } catch { if (focused.current) Alert.alert('Could not respond', 'The request has been kept. Try again.'); }
    finally {
      busy.current.delete(request.friendship_id); version.current++;
      if (focused.current) { setWorking(new Set(busy.current)); refresh.schedule(); }
    }
  };
  if (!requests.length) return failed ? <Pressable accessibilityRole="button" onPress={() => void refresh.run()} style={styles.retry}><Text style={styles.retryText}>Friend requests couldn’t refresh. Tap to retry.</Text></Pressable> : null;
  return <View style={styles.section}>
    <Text style={styles.heading}>Friend requests</Text>
    {requests.slice(0, expanded ? requests.length : 3).map((request) => <View key={request.friendship_id} style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={`View ${request.display_name}'s profile`} onPress={() => onProfile(request.profile_id)} style={styles.person}>
        <View style={styles.avatar}><ProfileAvatar name={request.display_name} uri={request.avatar_url} size={34} /></View>
        <View style={styles.copy}>
          <Text numberOfLines={1} style={styles.name}>{request.display_name}</Text>
          {request.handle ? <Text numberOfLines={1} style={styles.handle}>@{request.handle}</Text> : null}
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Decline friend request from ${request.display_name}`} disabled={working.has(request.friendship_id)} hitSlop={4} onPress={() => void answer(request, false)} style={[styles.action, working.has(request.friendship_id) && styles.busy]}><Ionicons name="close" size={19} color={colors.muted} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Accept friend request from ${request.display_name}`} disabled={working.has(request.friendship_id)} hitSlop={4} onPress={() => void answer(request, true)} style={[styles.action, styles.accept]}>{working.has(request.friendship_id) ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons name="checkmark" size={19} color={colors.inverse} />}</Pressable>
    </View>)}
    {requests.length > 3 ? <Pressable accessibilityRole="button" onPress={() => setExpanded((value) => !value)} style={styles.more}><Text style={styles.moreText}>{expanded ? 'Show fewer requests' : `View all ${requests.length} requests`}</Text></Pressable> : null}
  </View>;
}
const styles = StyleSheet.create({
  section: { marginBottom: 20 }, heading: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 62, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  person: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  avatar: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, image: { width: '100%', height: '100%' }, initial: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 12 },
  copy: { flex: 1, minWidth: 0 }, name: { fontFamily: fonts.medium, color: colors.ink, fontSize: 12 }, handle: { fontFamily: fonts.regular, color: colors.muted, fontSize: 10, marginTop: 2 }, action: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, accept: { backgroundColor: colors.ink }, busy: { opacity: .45 },
  more: { minHeight: 44, justifyContent: 'center' }, moreText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11 }, retry: { minHeight: 44, justifyContent: 'center' }, retryText: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11 },
});
