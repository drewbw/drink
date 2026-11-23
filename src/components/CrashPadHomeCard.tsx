import { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { Entrance, SpringPressable, WiggleIcon } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { copyText, getActiveCrashPads, getAnnouncementsSeen, getLatestAnnouncements, postTime, stayTime, type ActiveCrashPad, type LatestAnnouncement } from '../lib/crashPad';
import { bedSummary, getMyStayRooms, type HostRoom } from '../lib/crashPadRooms';
import { getCurrentUserId } from '../lib/events';
import { withTimeout } from '../lib/network';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

/**
 * Home's own entry for any Stayover you host or are staying at. It loads itself and sits beside the
 * "back to the event" card, so a sleepover never displaces the party you're at.
 */
export function CrashPadHomeCards() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [pads, setPads] = useState<ActiveCrashPad[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<Record<string, HostRoom>>({});
  const [news, setNews] = useState<Record<string, LatestAnnouncement>>({});
  useFocusEffect(useCallback(() => {
    let active = true;
    void withTimeout(Promise.all([getActiveCrashPads(), getCurrentUserId()]))
      .then(async ([next, id]) => {
        if (!active) return;
        const shown = next.slice(0, 2);
        setPads(shown); setUserId(id);
        const staying = shown.filter((pad) => pad.event.owner_id !== id).map((pad) => pad.event.id);
        if (!id || !staying.length) { setNews({}); return; }
        const [mine, latest] = await Promise.all([getMyStayRooms(staying, id).catch(() => null), getLatestAnnouncements(staying).catch(() => null)]);
        if (!active) return;
        if (mine) setRooms(mine);
        if (latest) {
          // Only announcements posted since this guest last opened the Stayover.
          const unread: Record<string, LatestAnnouncement> = {};
          for (const post of Object.values(latest)) {
            const seen = await getAnnouncementsSeen(post.event_id, id);
            if (post.author_id !== id && (!seen || post.created_at > seen)) unread[post.event_id] = post;
          }
          if (active) setNews(unread);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []));
  if (!pads.length) return null;
  return <>{pads.map((pad, index) => <Entrance delay={240 + index * 30} distance={20} fade={false} key={pad.event.id} style={styles.wrap}>
    <CrashPadCard
      isHost={pad.event.owner_id === userId}
      onMessage={() => navigation.navigate('Chat', { peerId: pad.event.owner_id })}
      onOpen={() => navigation.navigate('CrashPad', { eventId: pad.event.id })}
      news={news[pad.event.id] ?? null}
      pad={pad}
      room={rooms[pad.event.id] ?? null}
    />
  </Entrance>)}</>;
}

function CrashPadCard({ isHost, news, onMessage, onOpen, pad, room }: { isHost: boolean; news: LatestAnnouncement | null; onMessage: () => void; onOpen: () => void; pad: ActiveCrashPad; room: HostRoom | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(timer); }, [copied]);
  const { details, host } = pad;
  const hostName = host?.display_name?.trim() || 'your host';
  const hostFirst = host?.display_name?.trim().split(/\s+/)[0] || 'host';
  const checkout = stayTime(details?.check_out_at);
  const wifi = details?.wifi_password || details?.wifi_name;
  return <SpringPressable accessibilityLabel={`Open Stayover${isHost ? '' : ` hosted by ${hostName}`}`} accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); onOpen(); }} style={styles.card}>
    <View style={styles.head}>
      <Ionicons color={colors.ink} name="bed-outline" size={12} />
      <Text style={styles.kicker}>{isHost ? 'YOU’RE HOSTING' : 'STAYING OVER'}</Text>
    </View>
    <View style={styles.titleRow}>
      <ProfileAvatar name={host?.display_name ?? 'Host'} size={40} uri={host?.avatar_url} />
      <View style={styles.titleCopy}>
        <Text style={styles.title}>Stayover</Text>
        <Text numberOfLines={1} style={styles.meta}>{isHost ? pad.event.title : `with ${hostName}`}{checkout ? ` · out ${checkout}` : ''}</Text>
      </View>
      <WiggleIcon color={colors.ink} name="arrow-forward" size={17} />
    </View>
    {room && !isHost ? <View style={styles.room}>
      <View style={styles.roomThumb}><Ionicons color={colors.inverse} name="bed" size={18} />{room.photo_url ? <Image cachePolicy="memory-disk" contentFit="cover" recyclingKey={room.photo_url} source={{ uri: room.photo_url }} style={StyleSheet.absoluteFill} transition={160} /> : null}</View>
      <View style={styles.titleCopy}>
        <Text style={styles.roomKicker}>YOUR ROOM</Text>
        <Text numberOfLines={1} style={styles.roomName}>{room.name}</Text>
        <Text numberOfLines={1} style={styles.meta}>{[bedSummary(room.beds), room.location].filter(Boolean).join(' · ') || `Sleeps ${room.sleeps}`}</Text>
      </View>
    </View> : null}
    {news && !isHost ? <View accessibilityLabel={`New announcement from ${hostFirst}: ${news.body}`} style={styles.news}>
      <View style={styles.newsDot} />
      <View style={styles.titleCopy}>
        <Text numberOfLines={2} style={styles.newsBody}>{news.body}</Text>
        <Text numberOfLines={1} style={styles.meta}>{hostFirst} · {postTime(news.created_at)}</Text>
      </View>
    </View> : null}
    {wifi || !isHost ? <View style={styles.actions}>
      {!isHost ? <SpringPressable accessibilityHint="Opens a chat with your host" accessibilityLabel={`Message ${hostName}`} accessibilityRole="button" containerStyle={styles.actionWrap} onPress={onMessage} style={[styles.action, styles.actionDark]}>
        <Ionicons color={colors.inverse} name="chatbubble" size={15} />
        <Text numberOfLines={1} style={[styles.actionText, styles.actionTextDark]}>Message {hostFirst}</Text>
      </SpringPressable> : null}
      {wifi ? <SpringPressable accessibilityLabel={details?.wifi_password ? 'Copy Wi-Fi password' : 'Copy Wi-Fi network name'} accessibilityRole="button" containerStyle={styles.actionWrap} onPress={() => { copyText(wifi); setCopied(true); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }} style={styles.action}>
        <Ionicons color={colors.ink} name={copied ? 'checkmark' : 'wifi-outline'} size={16} />
        <Text numberOfLines={1} style={styles.actionText}>{copied ? 'Copied' : 'Copy Wi-Fi'}</Text>
      </SpringPressable> : null}
    </View> : null}
  </SpringPressable>;
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  card: { borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.25 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  titleCopy: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 22, lineHeight: 30, letterSpacing: -.8 },
  meta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 1 },
  room: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 12, borderRadius: 16, backgroundColor: colors.canvas, padding: 7 },
  roomThumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  roomKicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7.5, letterSpacing: 1.2 },
  roomName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 1 },
  news: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 12, borderRadius: 16, backgroundColor: colors.canvas, paddingHorizontal: 12, paddingVertical: 10 },
  newsDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink, marginTop: 6 },
  newsBody: { color: colors.ink, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  actionWrap: { flex: 1 },
  action: { minHeight: 44, borderRadius: 14, backgroundColor: colors.canvas, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  actionDark: { backgroundColor: colors.ink },
  actionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  actionTextDark: { color: colors.inverse },
});
