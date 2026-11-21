import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton, SpringPressable } from '../components/Motion';
import { LoadFailure } from '../components/LoadFailure';
import { getMyProfile, updateProfileSettings } from '../lib/profile';
import type { MessageAccess } from '../lib/profile';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences, type NotificationPreferences } from '../lib/preferences';
import { previewNotificationBell, registerPushNotifications } from '../lib/notifications';
import { playSound } from '../lib/sounds';
import { withTimeout } from '../lib/network';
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
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFERENCES);
  const [messageAccess, setMessageAccess] = useState<MessageAccess>('on');
  const [allowRequests, setAllowRequests] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState('Enable notifications on this phone.');

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(false);
    void withTimeout(Promise.all([getMyProfile(), loadPreferences()])).then(([{ profile, error }, next]) => {
      if (!active) return;
      if (error || !profile) throw error ?? new Error('Profile unavailable');
      setAllowRequests(profile.allow_friend_requests);
      setMessageAccess(profile.message_access ?? 'on');
      setPreferences(next);
    }).catch(() => { if (active) setLoadError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const enableDevice = async () => {
    setRegistering(true);
    try {
      const result = await registerPushNotifications(true);
      setDeviceStatus(result.registered ? 'This phone is registered for notifications.' : result.reason ?? 'Could not register this phone.');
    } finally { setRegistering(false); }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await withTimeout(updateProfileSettings({ profile_visibility: 'everyone', allow_friend_requests: allowRequests, message_access: messageAccess, friend_request_alerts: preferences.friend_requests }));
      await savePreferences(preferences);
      playSound('success');
      if (preferences.push_enabled) {
        const result = await registerPushNotifications(true);
        if (!result.registered) { setDeviceStatus(result.reason ?? 'Enable notifications on this phone.'); Alert.alert('Settings saved', result.reason ?? 'This phone is not yet registered for notifications.'); return; }
      }
      goBackSafely(navigation);
    } catch { Alert.alert('Could not save all settings', 'Check your connection and try again.'); }
    finally { setSaving(false); }
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => setAttempt((value) => value + 1)} />;
  const change = (key: keyof NotificationPreferences, value: boolean) => setPreferences((previous) => ({ ...previous, [key]: value }));
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><IconButton accessibilityLabel="Go back" name="arrow-back" color={colors.ink} onPress={() => goBackSafely(navigation)} style={styles.headerButton} /><Text style={styles.wordmark}>SETTINGS</Text><View style={styles.headerButton} /></View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.section}>ORDERING & EVENTS</Text>
      <View style={styles.group}>
        <SettingSwitch label="Runner mode by default" detail="Return to the drink picker after each order." value={preferences.runner_mode} onChange={(value) => change('runner_mode', value)} disabled={saving} />
        <SettingSwitch label="Confirm orders" detail="Review before sending a drink to the bar." value={preferences.confirm_orders} onChange={(value) => change('confirm_orders', value)} disabled={saving} />
        <SettingSwitch label="Instant page entrances" detail="Show page content without entrance animations." value={preferences.quiet_entrances} onChange={(value) => change('quiet_entrances', value)} disabled={saving} />
      </View>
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
        <SettingSwitch label="Push notifications" detail="Alerts on this phone, even when DRINK2 is closed." value={preferences.push_enabled} onChange={(value) => change('push_enabled', value)} disabled={saving} />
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
        <SettingSwitch label="Allow friend requests" detail="Your profile and statistics are visible to everyone in DRINK2." value={allowRequests} onChange={setAllowRequests} disabled={saving} />
      </View>
      <SpringPressable onPress={() => void previewNotificationBell().catch(() => Alert.alert('Enable notifications', 'Allow notifications in your phone settings first.'))} style={styles.preview}><Text style={styles.smallText}>Preview saved notification sound</Text></SpringPressable>
      <SpringPressable disabled={saving} onPress={() => void save()} style={styles.save}>{saving ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.saveText}>Save settings</Text>}</SpringPressable>
    </ScrollView>
  </SafeAreaView>;
}

function SettingSwitch({ label, detail, value, onChange, disabled }: { label: string; detail: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={[styles.row, disabled && styles.dimmed]}><View style={styles.copy}><Text style={styles.label}>{label}</Text><Text style={styles.detail}>{detail}</Text></View><Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange} trackColor={{ false: colors.line, true: colors.ink }} thumbColor={colors.inverse} /></View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  header: { minHeight: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, justifyContent: 'center' }, wordmark: { fontFamily: fonts.semibold, flexShrink: 1, fontSize: 10, letterSpacing: 2.3, color: colors.ink },
  content: { paddingHorizontal: 24, paddingBottom: 28 }, section: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 28, marginBottom: 14 }, group: { backgroundColor: colors.surface, borderRadius: 22, paddingHorizontal: 18 },
  row: { minHeight: 82, flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }, copy: { flex: 1, paddingRight: 14 }, label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, detail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, marginTop: 4 },
  status: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 16 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }, smallButton: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface }, smallText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, preview: { alignItems: 'center', padding: 18, marginVertical: 8 },
  save: { minHeight: 56, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 10 }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 14 }, dimmed: { opacity: .45 },
});
