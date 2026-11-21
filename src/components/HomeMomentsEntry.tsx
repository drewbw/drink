import { useCallback, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getMomentSummary } from '../lib/moments';
import { getSessionUser, supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';
import { SpringPressable } from './Motion';

export function HomeMomentsEntry({ onPress }: { onPress: () => void }) {
  const [unseen, setUnseen] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    let pending = false;
    const refresh = () => { if (pending || !active) return; pending = true; void getMomentSummary().then((summary) => { if (active) setUnseen(summary.unseen); }).catch(() => undefined).finally(() => { pending = false; }); };
    refresh(); const timer = setInterval(refresh, 30_000);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    if (supabase) { const client = supabase; void getSessionUser().then(({ data }) => { if (active && data.user) channel = client.channel(`moments:${data.user.id}`, { config: { private: true } }).on('broadcast', { event: 'change' }, refresh).subscribe(); }).catch(() => undefined); }
    return () => { active = false; clearInterval(timer); foreground.remove(); if (channel && supabase) void supabase.removeChannel(channel); };
  }, []));
  return <SpringPressable accessibilityRole="button" accessibilityLabel={unseen ? `Open Moments, ${unseen} unseen` : 'Open Moments'} onPress={onPress} style={s.button}>
    <Ionicons name="aperture-outline" size={24} color={colors.ink} />
    {unseen > 0 ? <View style={s.badge}><Text style={s.count}>{unseen > 99 ? '99+' : unseen}</Text></View> : null}
  </SpringPressable>;
}
const s = StyleSheet.create({
  button: { minWidth: 44, height: 44, flexDirection: 'row', gap: 5, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  badge: { minWidth: 20, minHeight: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  count: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 11, fontVariant: ['tabular-nums'] },
});
