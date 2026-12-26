import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from './Motion';
import { RiseIn } from './RiseIn';
import { AppAlert as Alert } from '../lib/dialogs';
import { copyReferralLink, getMyReferrals, REFERRAL_GOAL, REFERRAL_REWARD_DAYS, shareReferral, type ReferralSummary } from '../lib/referrals';
import { colors, fonts } from '../theme';

const formatDay = (iso: string) => {
  try { return new Date(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }); } catch { return iso.slice(0, 10); }
};

/** One segment of the 5-friend bar; fills in turn with a soft spring. */
function Segment({ filled, index, settled }: { filled: boolean; index: number; settled: boolean }) {
  const fill = useSharedValue(0);
  useEffect(() => {
    fill.value = filled ? withDelay(settled ? 0 : 260 + index * 120, withSpring(1, { damping: 18, stiffness: 140, mass: .8 })) : withTiming(0, { duration: 220 });
  }, [fill, filled, index, settled]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }], opacity: .35 + fill.value * .65 }));
  return <View style={s.segment}><Animated.View style={[s.segmentFill, style]} /></View>;
}

/**
 * Your own profile: share your invite link and watch the bar fill. Friends are credited by installing
 * from the link (there is no code to type), and every 5 earns a free week of Platinum.
 */
export function ReferralCard({ shown = true, order = 0, onReady }: {
  /** The profile brings the cards in together: this one waits, already in place, until then. */
  shown?: boolean; order?: number;
  /** Its numbers are in (or can't be had): it won't change size any more. */
  onReady?: () => void;
}) {
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [settled, setSettled] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try { setSummary(await getMyReferrals()); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const known = summary !== null || failed;
  const ready = useRef(onReady); ready.current = onReady;
  useEffect(() => { if (known) ready.current?.(); }, [known]);
  // After the first fill, later changes animate without the staggered entrance.
  useEffect(() => { if (!summary || !shown) return; const timer = setTimeout(() => setSettled(true), 1200); return () => clearTimeout(timer); }, [shown, summary]);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  if (failed && !summary) return null;

  const progress = summary?.progress ?? 0;
  const remaining = REFERRAL_GOAL - progress;
  const footnote = summary?.platinumUntil ? `Free Platinum until ${formatDay(summary.platinumUntil)}`
    : summary && summary.count > 0 ? `${summary.count} ${summary.count === 1 ? 'friend' : 'friends'} joined · ${summary.daysEarned} days earned` : null;

  const copy = () => {
    if (!summary) return;
    copyReferralLink(summary.code);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1600);
  };
  const share = () => {
    if (!summary) return;
    void shareReferral(summary.code).catch(() => Alert.alert('Could not open sharing', 'Copy your invite link and send it to a friend instead.'));
  };

  return <RiseIn order={order} shown={shown} style={s.card}>
    <View style={s.head}>
      <Text style={s.title}>Invite friends</Text>
      <Text style={s.count}>{summary ? <><Text style={s.countStrong}>{progress}</Text>/{REFERRAL_GOAL}</> : ' '}</Text>
    </View>
    <Text style={s.subtitle}>Get {REFERRAL_REWARD_DAYS} days of Platinum for every {REFERRAL_GOAL} friends who download drink2 from your link.</Text>

    <View accessible accessibilityRole="progressbar" accessibilityLabel={`${progress} of ${REFERRAL_GOAL} friends joined, ${remaining} more for your next free week`} accessibilityValue={{ min: 0, max: REFERRAL_GOAL, now: progress }} style={s.segments}>
      {Array.from({ length: REFERRAL_GOAL }, (_, index) => <Segment key={index} filled={shown && index < progress} index={index} settled={settled} />)}
    </View>

    <View style={s.field}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Copy your invite link" disabled={!summary} onPress={copy} scaleTo={.97} containerStyle={{ flex: 1 }} style={s.link}>
        {summary ? <>
          <Ionicons color={colors.muted} name={copied ? 'checkmark' : 'link'} size={16} />
          {copied
            ? <Animated.Text entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} key="done" style={s.linkTextDone}>Link copied</Animated.Text>
            : <Animated.Text entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} key="copy" numberOfLines={1} style={s.linkText}>Copy invite link</Animated.Text>}
        </> : <ActivityIndicator color={colors.muted} size="small" />}
      </SpringPressable>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Share your invite link" disabled={!summary} onPress={share} scaleTo={.95} style={[s.share, !summary && s.disabled]}>
        <Text style={s.shareText}>Share</Text>
        <Ionicons color={colors.inverse} name="arrow-up" size={14} />
      </SpringPressable>
    </View>

    {footnote ? <Text style={s.foot}>{footnote}</Text> : null}
  </RiseIn>;
}

const s = StyleSheet.create({
  card: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.canvas, padding: 18 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  count: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 13, fontVariant: ['tabular-nums'] },
  countStrong: { color: colors.ink, fontFamily: fonts.bold },
  subtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, marginTop: 3 },
  segments: { flexDirection: 'row', gap: 4, marginTop: 16 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfacePressed, overflow: 'hidden' },
  segmentFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 2, backgroundColor: colors.ink, transformOrigin: 'left' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 52, borderRadius: 16, backgroundColor: colors.surface, padding: 6, paddingLeft: 0, marginTop: 16 },
  link: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  linkText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5 },
  linkTextDone: { flexShrink: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 13.5 },
  share: { minHeight: 40, borderRadius: 11, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13.5 },
  disabled: { opacity: .5 },
  foot: { color: colors.muted, fontFamily: fonts.medium, fontSize: 11.5, marginTop: 12 },
});
