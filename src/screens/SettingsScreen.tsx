import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, AppState, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LiquidToggle } from '../components/LiquidSwitch';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Entrance, IconButton, SpringPressable } from '../components/Motion';
import { LoadFailure } from '../components/LoadFailure';
import { getMyProfile, updateProfileSettings } from '../lib/profile';
import type { MessageAccess } from '../lib/profile';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences, type NotificationPreferences } from '../lib/preferences';
import { getNotificationAccess, previewNotificationBell, registerPushNotifications } from '../lib/notifications';
import { playSound } from '../lib/sounds';
import { withTimeout } from '../lib/network';
import { setShowPresence } from '../lib/presence';
import { setPlatinumBadge, usePlatinum } from '../lib/platinum';
import { getPriceCountry, PRICE_COUNTRIES, setPriceCountry, type PriceCountry } from '../lib/priceMarket';
import { FlagImage } from '../components/ProfileFlag';
import { setVolumeUnit, useVolumeUnit } from '../lib/units';
import { canShareMusic, musicSharingOn, openMusicAccessSettings, setMusicSharing } from '../lib/eventMusic';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;
const CATEGORIES: Array<{ key: keyof NotificationPreferences; label: string; detail: string }> = [
  { key: 'price_drops', label: 'Price drops', detail: 'Opt-in alerts for drinks on your market watchlist.' },
  { key: 'bartender_invites', label: 'Event invitations', detail: 'When someone adds you to an event or invites you to the bar.' },
  { key: 'drink_ready', label: 'Your drink delivered', detail: 'When it’s delivered or ready for collection.' },
  { key: 'new_orders', label: 'Someone ordered a drink', detail: 'When you’re hosting or working the bar.' },
  { key: 'order_nudges', label: 'Order nudges', detail: 'When someone waiting for a drink nudges the bar.' },
  { key: 'event_ended', label: 'Event ended', detail: 'When an event you’re part of ends.' },
  { key: 'important_activity', label: 'Important updates', detail: 'Stock, limited drinks, pacing and ride reminders, event changes and access decisions.' },
];

export function SettingsScreen({ navigation }: Props) {
  const volumeUnit = useVolumeUnit();
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFERENCES);
  const [messageAccess, setMessageAccess] = useState<MessageAccess>('on');
  const [allowRequests, setAllowRequests] = useState(true);
  const [showPresence, setShowPresenceValue] = useState(true);
  // Platinum members choose whether the blue diamond shows beside their name.
  const { platinum } = usePlatinum();
  const member = platinum?.active === true;
  const [priceCountry, setPriceCountryValue] = useState<PriceCountry | null>(null);
  const [savingCountry, setSavingCountry] = useState(false);
  const countryTouched = useRef(false);
  // The saved country, unless the member already tapped one while it was loading.
  useEffect(() => { if (member) void getPriceCountry().then((saved) => { if (!countryTouched.current) setPriceCountryValue(saved); }).catch(() => undefined); }, [member]);
  const changeCountry = async (next: PriceCountry) => {
    // One save at a time, so quick taps can't land on the server out of order.
    if (savingCountry || next === priceCountry) return;
    countryTouched.current = true;
    const before = priceCountry;
    setPriceCountryValue(next); setSavingCountry(true);
    try { await setPriceCountry(next); } catch (error) { setPriceCountryValue(before); Alert.alert('Could not change country', error instanceof Error ? error.message : 'Please try again.'); }
    finally { setSavingCountry(false); }
  };
  const [showDiamond, setShowDiamond] = useState<boolean | null>(null);
  const diamondValue = showDiamond ?? platinum?.showBadge ?? true;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [registering, setRegistering] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState('Enable notifications on this phone.');
  // Phone-level notification access, re-checked when returning from phone settings.
  const [access, setAccess] = useState<'on' | 'off' | 'blocked' | 'unsupported' | null>(null);
  useEffect(() => {
    const check = () => { void getNotificationAccess().then(setAccess); };
    check();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => sub.remove();
  }, []);
  // Event music: a phone setting (applies straight away). Android only lets drink2 see the music once
  // notification access is on, so turning it on may take a trip to the phone's settings and back.
  const [musicOn, setMusicOn] = useState(false);
  const wantsMusic = useRef(false);
  useEffect(() => {
    if (!canShareMusic()) return;
    const check = () => {
      void musicSharingOn().then(async (on) => {
        if (!on && wantsMusic.current) {
          wantsMusic.current = false;
          await setMusicSharing(true);
          on = await musicSharingOn();
        }
        setMusicOn(on);
      });
    };
    check();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => sub.remove();
  }, []);
  const changeMusic = async (on: boolean) => {
    if (!on) { setMusicOn(false); await setMusicSharing(false); return; }
    await setMusicSharing(true);
    if (await musicSharingOn()) { setMusicOn(true); return; }
    Alert.alert('Share your music', 'To show your event what you’re playing and let people skip songs, Android needs notification access turned on for drink2. It only reads what’s playing, never your notifications.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => { wantsMusic.current = true; void openMusicAccessSettings(); } },
    ]);
  };
  const turnOnNotifications = async () => {
    if (access === 'blocked') { void Linking.openSettings(); return; }
    setRegistering(true);
    try {
      const result = await registerPushNotifications(true);
      const next = await getNotificationAccess();
      setAccess(next);
      if (next === 'on') { setPreferences((previous) => ({ ...previous, push_enabled: true })); setDeviceStatus(result.registered ? 'This phone is registered for notifications.' : result.reason ?? 'Notifications are on.'); }
      else if (next === 'blocked') Alert.alert('Notifications are off', 'Turn on notifications for drink2 in your phone settings.', [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } }]);
    } finally { setRegistering(false); }
  };

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(false);
    void withTimeout(Promise.all([getMyProfile(), loadPreferences()])).then(([{ profile, error }, next]) => {
      if (!active) return;
      if (error || !profile) throw error ?? new Error('Profile unavailable');
      setAllowRequests(profile.allow_friend_requests);
      setMessageAccess(profile.message_access ?? 'on');
      setShowPresenceValue((profile as { show_presence?: boolean }).show_presence !== false);
      setPreferences(next);
    }).catch(() => { if (active) setLoadError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const enableDevice = async () => {
    setRegistering(true);
    try {
      const result = await registerPushNotifications(true);
      setDeviceStatus(result.registered ? 'This phone is registered for notifications.' : result.reason ?? 'Could not register this phone.');
      // The permission prompt may have just been answered: the "Turn on notifications" card follows it.
      setAccess(await getNotificationAccess());
    } finally { setRegistering(false); }
  };

  const save = async () => {
    // A quick double tap must not save twice and then go back twice (past the page underneath).
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await withTimeout(updateProfileSettings({ profile_visibility: 'everyone', allow_friend_requests: allowRequests, message_access: messageAccess, friend_request_alerts: preferences.friend_requests }));
      await withTimeout(setShowPresence(showPresence));
      if (platinum?.active && showDiamond !== null && showDiamond !== platinum.showBadge) await setPlatinumBadge(showDiamond);
      await savePreferences(preferences);
      playSound('success');
      if (preferences.push_enabled) {
        const result = await registerPushNotifications(true);
        if (!result.registered) { setDeviceStatus(result.reason ?? 'Enable notifications on this phone.'); Alert.alert('Settings saved', result.reason ?? 'This phone is not yet registered for notifications.'); return; }
      }
      goBackSafely(navigation);
    } catch { Alert.alert('Could not save all settings', 'Check your connection and try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  };

  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => setAttempt((value) => value + 1)} />;
  const change = (key: keyof NotificationPreferences, value: boolean) => setPreferences((previous) => ({ ...previous, [key]: value }));
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><IconButton accessibilityLabel="Go back" name="arrow-back" color={colors.ink} onPress={() => goBackSafely(navigation)} style={styles.headerButton} /><Text style={styles.wordmark}>SETTINGS</Text><View style={styles.headerButton} /></View>
    {/* The header stays put while settings load; the list then rises (or fades, if slow) into the same frame. */}
    {loading ? <View style={styles.loading}><ActivityIndicator color={colors.ink} /></View> : <Entrance distance={8} style={styles.body}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {access === 'off' || access === 'blocked' ? <View style={styles.enableCard}>
        <View style={styles.enableIcon}><Ionicons name="notifications-outline" size={22} color={colors.ink} /></View>
        <View style={styles.enableCopy}>
          <Text style={styles.enableTitle}>Turn on notifications</Text>
          <Text style={styles.enableBody}>Know when your drink is ready, when someone messages you, and when your host posts an update.</Text>
          <SpringPressable accessibilityRole="button" disabled={registering} onPress={() => void turnOnNotifications()} style={styles.enableButton}>
            {registering ? <ActivityIndicator color={colors.inverse} size="small" /> : <Text style={styles.enableButtonText}>{access === 'blocked' ? 'Open phone settings' : 'Enable notifications'}</Text>}
          </SpringPressable>
        </View>
      </View> : null}
      {member ? <>
        <Text style={styles.section}>PRICE MARKET</Text>
        <View style={[styles.group, styles.choiceGroup]}>
          <Text style={styles.label}>Country</Text>
          <View accessibilityRole="radiogroup" style={styles.optionRow}>
            {(['NZ', 'AU'] as const).map((code) => <SpringPressable key={code} accessibilityRole="radio" accessibilityLabel={PRICE_COUNTRIES[code].name}
              accessibilityState={{ checked: priceCountry === code }} onPress={() => void changeCountry(code)} scaleTo={.97}
              containerStyle={{ flex: 1 }} style={[styles.countryOption, priceCountry === code && styles.optionOn]}>
              <FlagImage code={code} height={16} />
              <Text style={[styles.optionLabel, priceCountry === code && styles.optionLabelOn]}>{PRICE_COUNTRIES[code].name}</Text>
            </SpringPressable>)}
          </View>
          <Text style={styles.detail}>{priceCountry ? `Prices from ${PRICE_COUNTRIES[priceCountry].stores}.` : 'Pick where you shop to track prices there.'}</Text>
        </View>
      </> : null}
      <Text style={styles.section}>ORDERING & EVENTS</Text>
      <View style={styles.group}>
        <SettingSwitch label="Runner mode by default" detail="Return to the drink picker after each order." value={preferences.runner_mode} onChange={(value) => change('runner_mode', value)} disabled={saving} />
        <SettingSwitch label="Confirm orders" detail="Review before sending a drink to the bar." value={preferences.confirm_orders} onChange={(value) => change('confirm_orders', value)} disabled={saving} />
        <SettingSwitch label="Instant page entrances" detail="Show page content without entrance animations." value={preferences.quiet_entrances} onChange={(value) => change('quiet_entrances', value)} disabled={saving} />
      </View>
      {/* A phone setting, not an account one: it applies the moment it's tapped, without Save. */}
      <View style={[styles.group, { marginTop: 20, paddingVertical: 14, gap: 8 }]}>
        <Text style={styles.smallText}>Units</Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
          {(['ml', 'oz'] as const).map((option) => <SpringPressable key={option} accessibilityRole="radio" accessibilityLabel={option === 'ml' ? 'Millilitres' : 'Ounces'}
            accessibilityState={{ checked: volumeUnit === option }} onPress={() => setVolumeUnit(option)}
            style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, backgroundColor: volumeUnit === option ? colors.ink : colors.canvas }}>
            <Text style={{ color: volumeUnit === option ? colors.inverse : colors.ink, fontFamily: fonts.semibold, fontSize: 12 }}>{option === 'ml' ? 'mL' : 'oz'}</Text>
          </SpringPressable>)}
        </View>
      </View>
      {canShareMusic() ? <View style={[styles.group, { marginTop: 20 }]}>
        <SettingSwitch label="Share my music at events" detail="Show the event what’s playing on your phone, and let everyone there skip songs." value={musicOn} onChange={(value) => { void changeMusic(value); }} />
      </View> : null}
      <View style={[styles.group, { marginTop: 20, paddingVertical: 14, gap: 8 }]}>
        <Text style={styles.smallText}>Anyone can message me</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['on', 'friends', 'off'] as const).map((option) => <SpringPressable key={option} accessibilityRole="radio"
            accessibilityState={{ checked: messageAccess === option }} disabled={saving} onPress={() => setMessageAccess(option)}
            style={{ paddingHorizontal: 11, paddingVertical: 9, borderRadius: 16, backgroundColor: messageAccess === option ? colors.ink : colors.canvas }}>
            <Text style={{ color: messageAccess === option ? colors.inverse : colors.ink, fontFamily: fonts.semibold, fontSize: 12 }}>
              {{ on: 'On', friends: 'Only friends', off: 'Off' }[option]}
            </Text>
          </SpringPressable>)}
        </View>
      </View>
      <Text style={styles.section}>NOTIFICATIONS</Text>
      <View style={styles.group}>
        <SettingSwitch label="Push notifications" detail="Alerts on this phone, even when drink2 is closed." value={preferences.push_enabled} onChange={(value) => change('push_enabled', value)} disabled={saving} />
        {CATEGORIES.map(({ key, label, detail }) => <SettingSwitch key={key} label={label} detail={detail} value={preferences[key]} onChange={(value) => change(key, value)} disabled={saving || !preferences.push_enabled} />)}
        <SettingSwitch label="Notification bell" detail="A soft glass bell. Turn off for silent alerts." value={preferences.notification_sound} onChange={(value) => change('notification_sound', value)} disabled={saving || !preferences.push_enabled} />
      </View>
      <Text style={styles.status}>{deviceStatus}</Text>
      <View style={styles.actions}>
        <SpringPressable disabled={registering || saving} onPress={() => void enableDevice()} style={styles.smallButton}><Text style={styles.smallText}>{registering ? 'Connecting…' : 'Enable on this phone'}</Text></SpringPressable>
        <SpringPressable onPress={() => void Linking.openSettings()} style={styles.smallButton}><Text style={styles.smallText}>Phone settings</Text></SpringPressable>
      </View>
      <Text style={styles.section}>SOUND & PROFILE</Text>
      <View style={styles.group}>
        <SettingSwitch label="App sound effects" detail="Soft taps, transitions, and pour confirmations." value={preferences.sound_effects} onChange={(value) => change('sound_effects', value)} disabled={saving} />
        <SettingSwitch label="Allow friend requests" detail="Your profile and statistics are visible to everyone in drink2." value={allowRequests} onChange={setAllowRequests} disabled={saving} />
        <SettingSwitch label="Show when I'm online" detail="People you chat with see Online or Last seen. Turn off to hide yours; you won't see theirs either." value={showPresence} onChange={setShowPresenceValue} disabled={saving} />
        {platinum?.active ? <SettingSwitch label="Show Platinum diamond" detail="The blue diamond beside your name, everywhere it appears." value={diamondValue} onChange={setShowDiamond} disabled={saving} /> : null}
      </View>
      <SpringPressable onPress={() => void previewNotificationBell().catch(() => Alert.alert('Enable notifications', 'Allow notifications in your phone settings first.'))} style={styles.preview}><Text style={styles.smallText}>Preview saved notification sound</Text></SpringPressable>
      <SpringPressable disabled={saving} onPress={() => void save()} style={styles.save}>{saving ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.saveText}>Save settings</Text>}</SpringPressable>
    </ScrollView>
    </Entrance>}
  </SafeAreaView>;
}

function SettingSwitch({ label, detail, value, onChange, disabled }: { label: string; detail: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={[styles.row, disabled && styles.dimmed]}><View style={styles.copy}><Text style={styles.label}>{label}</Text><Text style={styles.detail}>{detail}</Text></View><LiquidToggle accessibilityLabel={label} disabled={disabled} value={value} onChange={onChange} offColor={colors.line} /></View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, body: { flex: 1 },
  header: { minHeight: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, justifyContent: 'center' }, wordmark: { fontFamily: fonts.semibold, flexShrink: 1, fontSize: 10, letterSpacing: 2.3, color: colors.ink },
  content: { paddingHorizontal: 24, paddingBottom: 28 }, section: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 28, marginBottom: 14 }, group: { backgroundColor: colors.surface, borderRadius: 22, paddingHorizontal: 18 },
  row: { minHeight: 82, flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }, copy: { flex: 1, paddingRight: 14 }, label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, detail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, marginTop: 4 },
  status: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 16 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }, smallButton: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface }, smallText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, preview: { alignItems: 'center', padding: 18, marginVertical: 8 },
  enableCard: { flexDirection: 'row', gap: 14, marginTop: 8, padding: 18, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.canvas },
  enableIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  enableCopy: { flex: 1 },
  enableTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  enableBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 4 },
  enableButton: { alignSelf: 'flex-start', minHeight: 40, marginTop: 12, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  enableButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12.5 },
  choiceGroup: { paddingVertical: 16, gap: 12 },
  optionRow: { flexDirection: 'row', gap: 10 },
  optionOn: { borderColor: colors.ink },
  optionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12.5 },
  optionLabelOn: { color: colors.ink },
  countryOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 16, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.canvas, paddingHorizontal: 10 },
  save: { minHeight: 56, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 10 }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 14 }, dimmed: { opacity: .45 },
});
