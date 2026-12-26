import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { Children, Fragment, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, AppState, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LiquidToggle } from '../components/LiquidSwitch';
import Reanimated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LiquidSegmented } from '../components/LiquidSegmented';
import { Entrance, IconButton, SpringPressable } from '../components/Motion';
import { LoadFailure } from '../components/LoadFailure';
import { SOFT_LINE } from '../components/RoleAvatar';
import { getMyProfile, updateProfileSettings } from '../lib/profile';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences, type NotificationPreferences } from '../lib/preferences';
import { getNotificationAccess, previewNotificationBell, registerPushNotifications } from '../lib/notifications';
import { playSound } from '../lib/sounds';
import { withTimeout } from '../lib/network';
import { setShowPresence } from '../lib/presence';
import { setPlatinumBadge, usePlatinum } from '../lib/platinum';
import { useMarketEnabled } from '../lib/marketSwitch';
import { getPriceCountry, PRICE_COUNTRIES, setPriceCountry, type PriceCountry } from '../lib/priceMarket';
import { FlagImage } from '../components/ProfileFlag';
import { setVolumeUnit, useVolumeUnit } from '../lib/units';
import { canShareMusic, musicSharingOn, openMusicAccessSettings, setMusicSharing } from '../lib/eventMusic';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;
type IconName = keyof typeof Ionicons.glyphMap;
const CATEGORIES: Array<{ key: keyof NotificationPreferences; icon: IconName; label: string; detail: string }> = [
  { key: 'price_drops', icon: 'pricetag-outline', label: 'Price drops', detail: 'Drinks on your watchlist' },
  { key: 'bartender_invites', icon: 'mail-outline', label: 'Event invitations', detail: 'When you’re added to an event or the bar' },
  { key: 'drink_ready', icon: 'checkmark-circle-outline', label: 'Your drink delivered', detail: 'Delivered, or ready to collect' },
  { key: 'new_orders', icon: 'wine-outline', label: 'Someone ordered a drink', detail: 'When you’re hosting or on the bar' },
  { key: 'order_nudges', icon: 'hand-left-outline', label: 'Order nudges', detail: 'When someone waiting nudges the bar' },
  { key: 'event_ended', icon: 'flag-outline', label: 'Event ended', detail: 'When an event you’re part of ends' },
  { key: 'important_activity', icon: 'information-circle-outline', label: 'Important updates', detail: 'Stock, pacing, rides and event changes' },
];
/** What Save sends, as one comparable value: the Save button only shows while this differs from what's stored. */
const snapshot = (preferences: NotificationPreferences, allowRequests: boolean, showPresence: boolean) =>
  JSON.stringify([Object.entries(preferences).sort(([a], [b]) => a.localeCompare(b)), allowRequests, showPresence]);

export function SettingsScreen({ navigation, route }: Props) {
  // Opened from an event's music card: go to the music switch and outline it for a moment.
  const toMusic = route?.params?.focus === 'music';
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const musicFound = useRef(false);
  const [pointAtMusic, setPointAtMusic] = useState(false);
  const pointTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => pointTimers.current.forEach(clearTimeout), []);
  const findMusic = (y: number) => {
    if (!toMusic || musicFound.current) return;
    musicFound.current = true;
    setPointAtMusic(true);
    // Once the page has slid in.
    pointTimers.current.push(setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, y - 120), animated: true }), 350), setTimeout(() => setPointAtMusic(false), 3200));
  };
  const volumeUnit = useVolumeUnit();
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFERENCES);
  const [allowRequests, setAllowRequests] = useState(true);
  const [showPresence, setShowPresenceValue] = useState(true);
  // Platinum members choose whether the blue diamond shows beside their name.
  const { platinum } = usePlatinum();
  const member = platinum?.active === true;
  const marketOn = useMarketEnabled();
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
  const [deviceStatus, setDeviceStatus] = useState<string | null>(null);
  const [stored, setStored] = useState<string | null>(null);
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
      if (next === 'on') { setPreferences((previous) => ({ ...previous, push_enabled: true })); setDeviceStatus(result.registered ? 'This phone is connected' : result.reason ?? 'Notifications are on.'); }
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
      setShowPresenceValue((profile as { show_presence?: boolean }).show_presence !== false);
      setPreferences(next);
      setStored(snapshot(next, profile.allow_friend_requests, (profile as { show_presence?: boolean }).show_presence !== false));
    }).catch(() => { if (active) setLoadError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const enableDevice = async () => {
    setRegistering(true);
    try {
      const result = await registerPushNotifications(true);
      setDeviceStatus(result.registered ? 'This phone is connected' : result.reason ?? 'Could not register this phone.');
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
      await withTimeout(updateProfileSettings({ profile_visibility: 'everyone', allow_friend_requests: allowRequests, friend_request_alerts: preferences.friend_requests }));
      await withTimeout(setShowPresence(showPresence));
      if (platinum?.active && showDiamond !== null && showDiamond !== platinum.showBadge) await setPlatinumBadge(showDiamond);
      await savePreferences(preferences);
      setStored(snapshot(preferences, allowRequests, showPresence));
      playSound('success');
      if (preferences.push_enabled) {
        const result = await registerPushNotifications(true);
        if (!result.registered) { setDeviceStatus(result.reason ?? 'Not connected yet'); Alert.alert('Settings saved', result.reason ?? 'This phone is not yet registered for notifications.'); return; }
      }
      goBackSafely(navigation);
    } catch { Alert.alert('Could not save all settings', 'Check your connection and try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  };

  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => setAttempt((value) => value + 1)} />;
  const change = (key: keyof NotificationPreferences, value: boolean) => setPreferences((previous) => ({ ...previous, [key]: value }));
  const diamondChanged = platinum?.active === true && showDiamond !== null && showDiamond !== platinum.showBadge;
  const changed = stored !== null && (diamondChanged || snapshot(preferences, allowRequests, showPresence) !== stored);
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><IconButton accessibilityLabel="Go back" name="arrow-back" color={colors.ink} onPress={() => goBackSafely(navigation)} style={styles.headerButton} /></View>
    {/* The header stays put while settings load; the list then rises (or fades, if slow) into the same frame. */}
    {loading ? <View style={styles.loading}><ActivityIndicator color={colors.ink} /></View> : <Entrance distance={8} style={styles.body}>
    <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text accessibilityRole="header" style={styles.title}>Settings</Text>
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
      <Section title="Notifications">
        <SettingSwitch icon="notifications-outline" label="Push notifications" detail="Alerts even when drink2 is closed" value={preferences.push_enabled} onChange={(value) => change('push_enabled', value)} disabled={saving} />
        {CATEGORIES.filter(({ key }) => marketOn || key !== 'price_drops').map(({ key, icon, label, detail }) => <SettingSwitch key={key} icon={icon} label={label} detail={detail} value={preferences[key]} onChange={(value) => change(key, value)} disabled={saving || !preferences.push_enabled} />)}
        <SettingSwitch icon="musical-note-outline" label="Notification bell" detail="A soft glass bell, or silent when off" value={preferences.notification_sound} onChange={(value) => change('notification_sound', value)} disabled={saving || !preferences.push_enabled} />
      </Section>
      <Section>
        <SettingLink icon="play-outline" label="Hear the bell" detail="Sends a test to this phone" onPress={() => void previewNotificationBell().catch(() => Alert.alert('Enable notifications', 'Allow notifications in your phone settings first.'))} />
        <SettingLink busy={registering} disabled={registering || saving} icon="phone-portrait-outline" label="Connect this phone" detail={deviceStatus ?? 'If alerts aren’t arriving, tap to reconnect'} onPress={() => void enableDevice()} />
        <SettingLink icon="open-outline" label="Phone settings" detail="Permissions for drink2" onPress={() => void Linking.openSettings()} />
      </Section>

      <Section title="Ordering">
        <SettingSwitch icon="checkmark-done-outline" label="Confirm orders" detail="Review a drink before it goes to the bar" value={preferences.confirm_orders} onChange={(value) => change('confirm_orders', value)} disabled={saving} />
        <SettingSwitch icon="repeat-outline" label="Runner mode by default" detail="Back to the drink picker after each order" value={preferences.runner_mode} onChange={(value) => change('runner_mode', value)} disabled={saving} />
        {/* A phone setting, not an account one: it applies the moment it's tapped, without Save. */}
        <SettingRow icon="beaker-outline" label="Units" detail="For pours and recipes">
          <View style={styles.units}>
            <LiquidSegmented<'ml' | 'oz'> accessibilityLabel="Units" activeColor={colors.ink} fontSize={13} height={38} inactiveColor={colors.muted} onChange={setVolumeUnit} options={UNITS} radius={19} style={styles.unitsTrack} thumbColor="#F1F1EF" value={volumeUnit} />
          </View>
        </SettingRow>
      </Section>

      {/* Expo Go can't share, but shows the switch when sent here, to try the way in. */}
      {canShareMusic() || (__DEV__ && toMusic) ? <Section onTop={findMusic} pointed={pointAtMusic} title="Music">
        <SettingSwitch icon="musical-notes-outline" label="Share my music at events" detail="Everyone there sees what’s playing and can skip songs" value={musicOn} onChange={(value) => { void changeMusic(value); }} />
      </Section> : null}

      <Section title="Privacy">
        <SettingSwitch icon="person-add-outline" label="Allow friend requests" detail="Your profile and stats are always public" value={allowRequests} onChange={setAllowRequests} disabled={saving} />
        <SettingSwitch icon="eye-outline" label="Show when I'm online" detail="When off, others’ status is hidden too" value={showPresence} onChange={setShowPresenceValue} disabled={saving} />
        {platinum?.active ? <SettingSwitch icon="diamond-outline" label="Show Platinum diamond" detail="The blue diamond beside your name" value={diamondValue} onChange={setShowDiamond} disabled={saving} /> : null}
      </Section>

      <Section title="Sound and motion">
        <SettingSwitch icon="volume-medium-outline" label="App sound effects" detail="Soft taps and pour sounds" value={preferences.sound_effects} onChange={(value) => change('sound_effects', value)} disabled={saving} />
        <SettingSwitch icon="flash-outline" label="Instant page entrances" detail="Skip the page animations" value={preferences.quiet_entrances} onChange={(value) => change('quiet_entrances', value)} disabled={saving} />
      </Section>

      {member && marketOn ? <Section title="Price market">
        <View style={styles.country}>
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
      </Section> : null}
    </ScrollView>
    {/* Only there while something is unsaved, so it's never missed and never in the way. */}
    {changed || saving ? <Reanimated.View entering={FadeInDown.duration(260)} exiting={FadeOutDown.duration(180)} style={styles.saveBar}>
      <SpringPressable accessibilityRole="button" disabled={saving} onPress={() => void save()} style={styles.save}>{saving ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.saveText}>Save settings</Text>}</SpringPressable>
    </Reanimated.View> : null}
    </Entrance>}
  </SafeAreaView>;
}

const UNITS = [{ value: 'ml', label: 'mL' }, { value: 'oz', label: 'oz' }] as const;

/** A titled card of rows, with a fine line between each. */
function Section({ title, pointed, onTop, children }: { title?: string; pointed?: boolean; onTop?: (y: number) => void; children: ReactNode }) {
  const rows = Children.toArray(children);
  return <View onLayout={onTop ? (event) => onTop(event.nativeEvent.layout.y) : undefined} style={title ? styles.section : styles.sectionNext}>
    {title ? <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text> : null}
    <View style={[styles.card, pointed && styles.cardPointed]}>
      {rows.map((row, index) => <Fragment key={index}>{index ? <View style={styles.rule} /> : null}{row}</Fragment>)}
    </View>
  </View>;
}

function SettingRow({ icon, label, detail, dimmed, children }: { icon: IconName; label: string; detail: string; dimmed?: boolean; children?: ReactNode }) {
  return <View style={[styles.row, dimmed && styles.dimmed]}>
    <View style={styles.icon}><Ionicons color={colors.ink} name={icon} size={21} /></View>
    <View style={styles.copy}><Text style={styles.label}>{label}</Text><Text style={styles.detail}>{detail}</Text></View>
    {children}
  </View>;
}

function SettingSwitch({ icon, label, detail, value, onChange, disabled }: { icon: IconName; label: string; detail: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <SettingRow detail={detail} dimmed={disabled} icon={icon} label={label}><LiquidToggle accessibilityLabel={label} disabled={disabled} value={value} onChange={onChange} offColor={colors.line} /></SettingRow>;
}

function SettingLink({ icon, label, detail, busy, disabled, onPress }: { icon: IconName; label: string; detail: string; busy?: boolean; disabled?: boolean; onPress: () => void }) {
  return <SpringPressable accessibilityLabel={`${label}. ${detail}`} accessibilityRole="button" disabled={disabled} onPress={onPress} scaleTo={.985}>
    <SettingRow detail={detail} icon={icon} label={label}>{busy ? <ActivityIndicator color={colors.ink} size="small" /> : <Ionicons color={colors.faint} name="chevron-forward" size={17} />}</SettingRow>
  </SpringPressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, body: { flex: 1 },
  header: { minHeight: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center' }, headerButton: { width: 40, height: 40, justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 112 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 54, letterSpacing: -1.9, marginTop: 6, marginLeft: 4 },
  section: { marginTop: 32 }, sectionNext: { marginTop: 12 },
  sectionTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24, letterSpacing: -.4, marginLeft: 4, marginBottom: 12 },
  card: { borderRadius: 26, borderWidth: 1, borderColor: '#EBEBE8', backgroundColor: colors.canvas, paddingHorizontal: 18, paddingVertical: 4 }, cardPointed: { borderColor: colors.ink },
  rule: { height: 1, marginLeft: 36, backgroundColor: SOFT_LINE },
  row: { minHeight: 70, flexDirection: 'row', alignItems: 'center', paddingVertical: 13 }, icon: { width: 36 }, copy: { flex: 1, paddingRight: 14 },
  label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, lineHeight: 20, letterSpacing: -.2 }, detail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 1 },
  units: { width: 112, borderRadius: 20, borderWidth: 1, borderColor: '#EBEBE8' }, unitsTrack: { backgroundColor: 'transparent' },
  enableCard: { flexDirection: 'row', gap: 14, marginTop: 24, padding: 18, borderRadius: 26, borderWidth: 1, borderColor: '#EBEBE8', backgroundColor: colors.canvas },
  enableIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#FCF4E6', alignItems: 'center', justifyContent: 'center' },
  enableCopy: { flex: 1 },
  enableTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  enableBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 4 },
  enableButton: { alignSelf: 'flex-start', minHeight: 40, marginTop: 12, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  enableButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12.5 },
  country: { paddingVertical: 14, gap: 12 },
  optionRow: { flexDirection: 'row', gap: 10 },
  optionOn: { borderColor: colors.ink },
  optionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12.5 },
  optionLabelOn: { color: colors.ink },
  countryOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: '#EBEBE8', backgroundColor: colors.canvas, paddingHorizontal: 10 },
  saveBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: SOFT_LINE, backgroundColor: colors.canvas },
  save: { minHeight: 56, borderRadius: 28, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 15 }, dimmed: { opacity: .45 },
});
