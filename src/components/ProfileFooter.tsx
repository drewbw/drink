import { Fragment } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable, WiggleIcon } from './Motion';
import { PlatinumPass } from './PlatinumPass';
import { ReferralCard } from './ReferralCard';
import { RiseIn } from './RiseIn';
import { AppAlert as Alert } from '../lib/dialogs';
import type { PlatinumStatus } from '../lib/platinum';
import { colors, fonts } from '../theme';

type Row = {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  hint?: string;
};

const openDonate = () => {
  const url = 'https://drink2.co/donate';
  try {
    const destination = new URL(url);
    if (destination.protocol !== 'https:' || destination.hostname !== 'drink2.co' || destination.pathname !== '/donate') throw new Error('Invalid donation destination');
    void Linking.openURL(destination.toString()).catch(() => Alert.alert('Could not open donations', 'Please try again.'));
  } catch { Alert.alert('Donations are being set up', 'The donation checkout will be available soon.'); }
};

const openFeatureRequest = () => void Linking.openURL('mailto:support.drink2@gmail.com').catch(() => {
  Alert.alert('Could not open email', 'You can send your feature request to support.drink2@gmail.com.');
});

/** The bottom of your own profile: Platinum up top, then everything else as one tidy group. */
export function ProfileFooter({ platinum, showReferrals, name, handle, memberId, shown = true, order = 0, onReferralsReady, onPlatinum, onGuide, onLogout }: {
  platinum: PlatinumStatus | null;
  /** Guests have no account to reward, so they don't get an invite card. */
  showReferrals: boolean;
  name: string;
  handle?: string | null;
  memberId: string;
  /** The cards rise in together once the page has everything, starting from this place in its cascade. */
  shown?: boolean;
  order?: number;
  onReferralsReady?: () => void;
  onPlatinum: () => void;
  onGuide: () => void;
  onLogout: () => void;
}) {
  // The price market and leaderboard live on the Home screen's top icons, so they are not repeated here.
  const rows: Row[] = [
    { key: 'feature', icon: 'bulb-outline', label: 'Feature request', hint: 'Opens your email app', onPress: openFeatureRequest },
    { key: 'donate', icon: 'heart-outline', label: 'Donate', onPress: openDonate },
    { key: 'guide', icon: 'information-circle-outline', label: 'How drink2 works', onPress: onGuide },
    { key: 'logout', icon: 'log-out-outline', label: 'Log out', onPress: onLogout },
  ];

  return <View style={s.footer}>
    {/* Members already have Platinum, so the invite-for-Platinum card would be noise. */}
    {showReferrals && platinum?.active !== true ? <ReferralCard onReady={onReferralsReady} order={order} shown={shown} /> : null}

    <RiseIn order={order + 1} shown={shown}><PlatinumPass platinum={platinum} name={name} handle={handle} memberId={memberId} onPress={onPlatinum} /></RiseIn>

    <RiseIn order={order + 2} shown={shown} style={s.group}>
      {rows.map((row, index) => <Fragment key={row.key}>
        {index ? <View style={s.separator} /> : null}
        <SpringPressable accessibilityRole="button" accessibilityLabel={row.label} accessibilityHint={row.hint} onPress={row.onPress} scaleTo={.985} style={s.row}>
          <View style={s.rowIcon}><WiggleIcon color={colors.ink} name={row.icon} size={18} /></View>
          <View style={s.rowCopy}>
            <Text numberOfLines={1} style={s.rowLabel}>{row.label}</Text>
          </View>
          {row.key !== 'logout' ? <Ionicons color={colors.faint} name="chevron-forward" size={16} /> : null}
        </SpringPressable>
      </Fragment>)}
    </RiseIn>
  </View>;
}

const s = StyleSheet.create({
  footer: { marginTop: 'auto', paddingTop: 26, gap: 14 },
  group: { borderRadius: 24, backgroundColor: colors.surface, paddingHorizontal: 6, paddingVertical: 4 },
  row: { minHeight: 54, borderRadius: 18, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center' },
  rowIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, marginLeft: 12, marginRight: 8 },
  rowLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginLeft: 58, marginRight: 10 },
});
