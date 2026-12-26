import { StyleSheet, View } from 'react-native';

import { LiquidSegmented, type LiquidSegmentedOption } from './LiquidSegmented';
import { SOFT_LINE } from './RoleAvatar';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import { colors } from '../theme';

/** Three ways to answer "when": right now, later tonight, or pick a day. */
export type Schedule = 'now' | 'tonight' | 'custom';

const WHEN: Array<LiquidSegmentedOption<Schedule>> = [
  { value: 'now', label: 'Now', icon: 'flash-outline' },
  { value: 'tonight', label: 'Tonight', icon: 'moon-outline' },
  { value: 'custom', label: 'Schedule', icon: 'calendar-outline' },
];

const ROLE_ICONS = { host: 'star-outline', bartender: 'wine-outline', guest: 'person-outline' } as const;
const roleOptions = (icons: boolean): Array<LiquidSegmentedOption<EventRole>> => (['host', 'bartender', 'guest'] as const)
  .map((role) => ({ value: role, label: ROLE_LABELS[role].singular, icon: icons ? ROLE_ICONS[role] : undefined }));

/** The app's liquid slider on white. Deliberately colorless: the cards above and below carry the color. */
function ChoiceBar<T extends string>({ accessibilityLabel, onChange, options, value }: { accessibilityLabel: string; onChange: (value: T) => void; options: ReadonlyArray<LiquidSegmentedOption<T>>; value: T }) {
  return <View style={styles.frame}>
    <LiquidSegmented<T> accessibilityLabel={accessibilityLabel} activeColor={colors.ink} fontSize={13} gap={7} height={78} iconSize={21} inactiveColor={colors.muted} inset={5} onChange={onChange} options={options} radius={24} style={styles.track} thumbColor="#F3F3F3" value={value} vertical />
  </View>;
}

export function WhenBar({ onChange, value }: { onChange: (value: Schedule) => void; value: Schedule }) {
  return <ChoiceBar accessibilityLabel="When" onChange={onChange} options={WHEN} value={value} />;
}

export function OwnRoleBar({ onChange, value }: { onChange: (value: EventRole) => void; value: EventRole }) {
  return <ChoiceBar accessibilityLabel="Your role" onChange={onChange} options={roleOptions(true)} value={value} />;
}

/** The same slider as slim tabs: which role a QR code hands out. */
export function RoleTabs({ onChange, value }: { onChange: (value: EventRole) => void; value: EventRole }) {
  return <View style={styles.frame}>
    <LiquidSegmented<EventRole> accessibilityLabel="Invite role" activeColor={colors.ink} fontSize={13} height={46} inactiveColor={colors.muted} onChange={onChange} options={roleOptions(false)} radius={24} style={styles.track} thumbColor="#F3F3F3" value={value} />
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderRadius: 25, borderWidth: 1, borderColor: SOFT_LINE, backgroundColor: colors.canvas },
  track: { backgroundColor: 'transparent' },
});
