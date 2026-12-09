import { Fragment, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { useMarketEnabled } from '../lib/marketSwitch';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { IconButton, SpringPressable } from '../components/Motion';
import { PlatinumBadge } from '../components/PlatinumBadge';
import { PlatinumPass } from '../components/PlatinumPass';
import { PlatinumCelebration } from '../components/PlatinumCelebration';
import { AppAlert as Alert } from '../lib/dialogs';
import {
  getPlatinumPrice, manageSubscription, PLATINUM_FALLBACK_PRICE, purchasePlatinum, purchasesAvailable, restorePlatinum, syncPlatinum, usePlatinum, type PlatinumStatus,
} from '../lib/platinum';
import { getMyProfile } from '../lib/profile';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Platinum'>;
type Perk = { icon: keyof typeof Ionicons.glyphMap | 'platinum'; title: string };

// Only what is live today. Add a perk here when it ships, never before.
const PERKS: Perk[] = [
  { icon: 'mic-outline', title: 'Voice to drink' },
  { icon: 'trending-up-outline', title: 'Price market' },
  { icon: 'scan-outline', title: 'AI bar scan' },
  { icon: 'podium-outline', title: 'Global leaderboard' },
  { icon: 'platinum', title: 'The blue diamond' },
];

const DANGER = '#D93025';
/** The shared image is just the card: a PNG with transparent rounded corners, no background. */
const EXPORT_WIDTH = 1440;

const formatDate = (iso: string) => {
  try { return new Date(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return iso.slice(0, 10); }
};

export function PlatinumScreen({ navigation }: Props) {
  const { platinum, refresh } = usePlatinum();
  const marketOn = useMarketEnabled();
  const [price, setPrice] = useState(PLATINUM_FALLBACK_PRICE);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [name, setName] = useState('');
  const [memberId, setMemberId] = useState<string | undefined>(undefined);
  const [exporting, setExporting] = useState<'save' | 'share' | null>(null);
  const [saved, setSaved] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const cardRef = useRef<ViewInstance>(null);
  const cardSize = useRef({ width: 0, height: 0 });
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const member = platinum?.active === true;
  // Only store subscriptions can be managed or cancelled in Google Play; referral, promotional and manual time can't.
  const paying = member && (platinum?.store === 'play_store' || platinum?.store === 'app_store' || platinum?.store === 'stripe');

  // Opening the page without Platinum: check with the store once, in case a purchase's webhook went missing.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || !platinum || platinum.active || !purchasesAvailable()) return;
    checked.current = true;
    void syncPlatinum().then(() => refresh());
  }, [platinum, refresh]);

  useEffect(() => {
    let alive = true;
    void getPlatinumPrice().then((next) => { if (alive) setPrice(next); });
    void getMyProfile().then(({ profile }) => { if (alive) { setName(profile?.display_name || 'drink2 member'); setMemberId(profile?.id); } }).catch(() => { if (alive) setName('drink2 member'); });
    return () => { alive = false; if (savedTimer.current) clearTimeout(savedTimer.current); };
  }, []);

  const capture = async () => {
    const { width, height } = cardSize.current;
    if (!cardRef.current || !width || !height) throw new Error('Card not ready');
    return captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile', width: EXPORT_WIDTH, height: Math.round(EXPORT_WIDTH * height / width) });
  };

  const saveCard = async () => {
    if (exporting) return;
    setExporting('save');
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) { Alert.alert('Photo access needed', 'Allow drink2 to save your card to your photos.'); return; }
      }
      await MediaLibrary.saveToLibraryAsync(await capture());
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2200);
    } catch {
      Alert.alert('Could not save your card', 'Try again in a moment.');
    } finally { setExporting(null); }
  };

  const shareCard = async () => {
    if (exporting) return;
    setExporting('share');
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert('Sharing unavailable', 'Save the card to your photos instead.'); return; }
      await Sharing.shareAsync(await capture(), { dialogTitle: 'Share your Platinum card', mimeType: 'image/png', UTI: 'public.png' });
    } catch {
      Alert.alert('Could not share your card', 'Try again in a moment.');
    } finally { setExporting(null); }
  };

  const subscribe = async () => {
    if (busy) return;
    if (!purchasesAvailable()) {
      Alert.alert('Not available here', 'Subscriptions work in the Google Play version of drink2. Install it from Google Play to join Platinum.');
      return;
    }
    setBusy('buy');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      const outcome = await purchasePlatinum();
      if (outcome === 'subscribed') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setCelebrate(true);
      } else if (outcome === 'pending') {
        Alert.alert('Almost there', 'Google Play confirmed your subscription. Platinum will unlock within a minute.');
      }
    } catch (error) {
      Alert.alert('Could not subscribe', error instanceof Error ? error.message : 'Please try again.');
    } finally { setBusy(null); }
  };

  const restore = async () => {
    if (busy) return;
    if (!purchasesAvailable()) { Alert.alert('Not available here', 'Restoring works in the Google Play version of drink2.'); return; }
    setBusy('restore');
    try {
      const result = await restorePlatinum();
      Alert.alert(
        result === 'none' ? 'Nothing to restore' : result === 'pending' ? 'Restoring' : 'Restored',
        result === 'none' ? 'We could not find a Platinum subscription on this Google account.'
          : result === 'pending' ? 'Your subscription was found. Platinum will unlock within a minute.'
          : 'Your Platinum membership is back.',
      );
    } catch (error) {
      Alert.alert('Could not restore', error instanceof Error ? error.message : 'Please try again.');
    } finally { setBusy(null); }
  };

  return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
    <View style={s.header}>
      <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={s.headerButton} />
      <Text accessibilityRole="header" style={s.headerTitle}>Platinum</Text>
      <View style={s.headerButton} />
    </View>

    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <Animated.View entering={FadeInDown.duration(520).springify().damping(18)}>
        {/* Captured exactly at the card's edge with no background, so the image has clear corners. */}
        <View ref={cardRef} collapsable={false} onLayout={(event) => { cardSize.current = event.nativeEvent.layout; }} style={s.capture}>
          <PlatinumPass platinum={platinum} name={name || ' '} memberId={memberId} showJoin={false} />
        </View>
      </Animated.View>

      {member ? <Animated.View entering={FadeIn.delay(180).duration(360)} style={s.cardActions}>
        <SpringPressable accessibilityRole="button" accessibilityLabel="Save card to photos" disabled={exporting !== null} onPress={() => void saveCard()} containerStyle={{ flex: 1 }} style={s.cardAction}>
          {exporting === 'save' ? <ActivityIndicator color={colors.ink} size="small" /> : <>
            <Ionicons color={colors.ink} name={saved ? 'checkmark' : 'arrow-down'} size={16} />
            <Text style={s.cardActionText}>{saved ? 'Saved' : 'Save'}</Text>
          </>}
        </SpringPressable>
        <SpringPressable accessibilityRole="button" accessibilityLabel="Share card" disabled={exporting !== null} onPress={() => void shareCard()} containerStyle={{ flex: 1 }} style={s.cardAction}>
          {exporting === 'share' ? <ActivityIndicator color={colors.ink} size="small" /> : <>
            <Ionicons color={colors.ink} name="arrow-up" size={16} />
            <Text style={s.cardActionText}>Share</Text>
          </>}
        </SpringPressable>
      </Animated.View> : <Animated.View entering={FadeIn.delay(160).duration(360)} style={s.pitch}>
        <Text style={s.pitchTitle}>More from every night.</Text>
        <Text style={s.pitchBody}><Text style={s.pitchPrice}>{price}</Text> a month · cancel anytime</Text>
      </Animated.View>}

      <Animated.View entering={FadeIn.delay(240).duration(380)}>
        <Text style={s.sectionLabel}>{member ? 'INCLUDED' : 'WHAT YOU GET'}</Text>
        <View style={s.list}>
          {PERKS.filter((perk) => marketOn || perk.title !== 'Price market').map((perk, index) => <Fragment key={perk.title}>
            {index ? <View style={s.rule} /> : null}
            <View style={s.perk}>
              <View style={s.perkIcon}>{perk.icon === 'platinum' ? <PlatinumBadge size={17} /> : <Ionicons color={colors.ink} name={perk.icon} size={18} />}</View>
              <Text style={[s.perkTitle, { flex: 1 }]}>{perk.title}</Text>
              {member ? <Ionicons color={colors.ink} name="checkmark" size={16} /> : null}
            </View>
          </Fragment>)}
        </View>
      </Animated.View>

      {member && platinum ? <Animated.View entering={FadeIn.delay(300).duration(380)}><MembershipPanel platinum={platinum} price={price} /></Animated.View> : null}
    </ScrollView>

    {platinum === null ? <View style={s.dock}><View style={s.primary}><ActivityIndicator color={colors.inverse} /></View></View>
      : !paying && !(member && platinum.store === 'manual') ? <View style={s.dock}>
        <SpringPressable accessibilityRole="button" accessibilityLabel={`Subscribe to drink2 Platinum for ${price} a month`} disabled={busy !== null} onPress={() => void subscribe()} style={[s.primary, busy !== null && s.busy]}>
          {busy === 'buy' ? <ActivityIndicator color={colors.inverse} /> : <Text style={s.primaryText}>{member ? 'Keep Platinum' : 'Join Platinum'} · {price}/month</Text>}
        </SpringPressable>
        <View style={s.dockLinks}>
          <Pressable accessibilityRole="button" disabled={busy !== null} hitSlop={8} onPress={() => void restore()}>
            {busy === 'restore' ? <ActivityIndicator color={colors.muted} size="small" /> : <Text style={s.dockLink}>Restore</Text>}
          </Pressable>
          <Text style={s.dockDot}>·</Text>
          <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://drink2.co/terms')} style={s.dockLink}>Terms</Text>
          <Text style={s.dockDot}>·</Text>
          <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://drink2.co/privacy')} style={s.dockLink}>Privacy</Text>
        </View>
        <Text style={s.legal}>Billed monthly by Google Play. Renews until you cancel, at least 24 hours before renewal.</Text>
      </View> : null}
    <PlatinumCelebration visible={celebrate} onClose={() => setCelebrate(false)} />
  </SafeAreaView>;
}

const openPlay = () => void manageSubscription().catch(() => Alert.alert('Could not open Google Play', 'Open the Google Play app, tap your profile picture, then Payments & subscriptions > Subscriptions > drink2.'));

/** A member's own subscription: status, plan, payment method and cancelling (Google Play does the cancelling). */
function MembershipPanel({ platinum, price }: { platinum: PlatinumStatus; price: string }) {
  const referral = platinum.store === 'referral';
  const manual = platinum.store === 'manual' || referral;
  const cancelled = platinum.status === 'cancelled';
  const until = platinum.expiresAt ? formatDate(platinum.expiresAt) : null;
  const status = referral ? 'Earned with invites'
    : manual ? 'Granted by drink2'
    : cancelled ? 'Cancelled'
    : platinum.status === 'billing_issue' ? 'Payment problem'
    : 'Active';
  const dateLabel = referral ? 'Free until' : cancelled ? 'Ends' : 'Renews';

  const cancel = () => Alert.alert(
    'Cancel drink2 Platinum?',
    `${until ? `You keep Platinum until ${until}, and you won’t be charged again.` : 'You won’t be charged again.'} Google Play handles cancelling, so we’ll take you there to finish. Tap Cancel subscription on the next screen.`,
    [
      { text: 'Keep Platinum', style: 'cancel' },
      { text: 'Continue to Google Play', style: 'destructive', onPress: openPlay },
    ],
  );

  return <View>
    <Text style={s.sectionLabel}>MEMBERSHIP</Text>
    <View style={s.list}>
      <Row label="Status" value={status} warn={platinum.status === 'billing_issue'} />
      {until && !(platinum.store === 'manual') ? <><View style={s.rule} /><Row label={dateLabel} value={until} /></> : null}
      {!manual ? <>
        <View style={s.rule} />
        <Row label="Plan" value={`${price} / month`} />
        <View style={s.rule} />
        <ActionRow label="Payment method" onPress={openPlay} />
        <View style={s.rule} />
        {cancelled ? <ActionRow label="Resubscribe" onPress={openPlay} /> : <ActionRow label="Cancel subscription" danger onPress={cancel} />}
      </> : null}
    </View>
    <Text style={s.note}>
      {referral ? 'Earned by inviting friends, so there is nothing to pay or cancel. Every 5 more friends adds 7 days.'
        : manual ? 'Given to you by drink2, so there is nothing to pay or cancel.'
        : 'Cancelling stops renewal. You keep Platinum until the end of the period you paid for. Refunds are handled by Google Play.'}
    </Text>
  </View>;
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <View style={s.row}>
    <Text style={s.rowLabel}>{label}</Text>
    <Text numberOfLines={1} style={[s.rowValue, warn && { color: DANGER }]}>{value}</Text>
  </View>;
}

function ActionRow({ label, danger, onPress }: { label: string; danger?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: .55 }]}>
    <Text style={[s.rowAction, danger && { color: DANGER }]}>{label}</Text>
    <Ionicons color={colors.faint} name="open-outline" size={14} />
  </Pressable>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 4 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  content: { paddingHorizontal: 24, paddingBottom: 32, width: '100%', maxWidth: 560, alignSelf: 'center' },
  capture: { marginTop: 12, marginBottom: 14, borderRadius: 20, backgroundColor: 'transparent' },
  cardActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cardAction: { minHeight: 46, borderRadius: 999, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  cardActionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5 },
  pitch: { alignItems: 'center', marginTop: 14 },
  pitchTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -.7 },
  pitchBody: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13.5, marginTop: 6 },
  pitchPrice: { color: colors.ink, fontFamily: fonts.bold },
  sectionLabel: { color: colors.faint, fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.8, marginTop: 34, marginBottom: 6 },
  list: {},
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54 },
  perkIcon: { width: 22, alignItems: 'center' },
  perkTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, letterSpacing: -.2 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  rowLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13.5 },
  rowValue: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, textAlign: 'right' },
  rowAction: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  note: { color: colors.faint, fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 17, marginTop: 10 },
  dock: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 8, backgroundColor: colors.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  primary: { minHeight: 56, borderRadius: 999, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  busy: { opacity: .7 },
  primaryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  dockLinks: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 40, marginTop: 4 },
  dockLink: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  dockDot: { color: colors.faint, fontSize: 12 },
  legal: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15, textAlign: 'center' },
});
