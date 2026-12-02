import { useCallback, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getMomentSummary, subscribeMomentChanges } from '../lib/moments';
import { getSessionUser } from '../lib/supabase';
import { colors, fonts } from '../theme';
import { SpringPressable } from './Motion';

/** How many moments you haven't seen yet: live (realtime nudges), re-counted on focus, on foreground and every 30 s. */
export function useUnseenMoments() {
  const [unseen, setUnseen] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let pending = false;
    // A change that lands while a count is loading asks again once it returns: that load may predate the change,
    // and dropping the nudge left the badge stale (a new moment not counted) until the next 30 s poll.
    let again = false;
    const refresh = () => {
      if (!active) return;
      if (pending) { again = true; return; }
      pending = true; again = false;
      void getMomentSummary().then((summary) => { if (active) setUnseen(summary.unseen); }).catch(() => undefined)
        .finally(() => { pending = false; if (again) refresh(); });
    };
    refresh(); const timer = setInterval(refresh, 30_000);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    void getSessionUser().then(({ data }) => { if (active && data.user) unsubscribe = subscribeMomentChanges(data.user.id, refresh); }).catch(() => undefined);
    return () => { active = false; clearInterval(timer); foreground.remove(); unsubscribe?.(); };
  }, []));
  return unseen;
}

export function HomeMomentsEntry({ onPress }: { onPress: () => void }) {
  const unseen = useUnseenMoments();
  return <SpringPressable accessibilityRole="button" accessibilityLabel={unseen ? `Open Moments, ${unseen} unseen` : 'Open Moments'} onPress={onPress} hitSlop={{ top: 0, bottom: 0, left: 10, right: 10 }} style={s.button}>
    <Ionicons name="aperture-outline" size={23} color={colors.ink} />
    {unseen > 0 ? <View style={s.badge}><Text style={s.count}>{unseen > 99 ? '99+' : unseen}</Text></View> : null}
  </SpringPressable>;
}
const s = StyleSheet.create({
  // No side padding: the header spaces its icons by their drawn size, and hitSlop keeps the tap target wide.
  button: { height: 44, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  badge: { minWidth: 20, minHeight: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  count: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 11, fontVariant: ['tabular-nums'] },
});
