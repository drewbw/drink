import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SpringPressable } from './Motion';
import { PlatinumBadge } from './PlatinumBadge';
import { PLATINUM_FALLBACK_PRICE, type PlatinumStatus } from '../lib/platinum';
import { fonts } from '../theme';

const WHITE = '#FFFFFF';
const SOFT = '#D6D7DC';
const MUTED = '#7E8088';

/** A stable member code from the account id, so the same member always carries the same code. */
export const memberCode = (id: string) => {
  const hex = id.replace(/[^a-f0-9]/gi, '').toUpperCase().padEnd(12, '0');
  return `${hex.slice(0, 4)}  ${hex.slice(4, 8)}  ${hex.slice(8, 12)}`;
};

/** Bank-card style month/year, e.g. 12/26. */
const monthYear = (iso: string) => {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getFullYear()).slice(-2)}` : '';
};

/**
 * The drink2 Platinum membership card, laid out like a bank card: wordmark and diamond up top, the
 * member code as the card number, then the holder's name and the date. No labels, nothing extra.
 */
export function PlatinumPass({ platinum, name, memberId, onPress, showJoin = true }: {
  platinum: PlatinumStatus | null;
  name: string;
  /** Accepted for callers; the card shows only the name. */
  handle?: string | null;
  /** The account id; printed on the card as the member code. */
  memberId?: string;
  /** Tappable card on the profile; omit on the Platinum page, where the card is just shown. */
  onPress?: () => void;
  showJoin?: boolean;
}) {
  const id = 'pass' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const member = platinum?.active === true;
  const expiry = platinum?.expiresAt ? monthYear(platinum.expiresAt) : '';
  const dateLabel = platinum?.store === 'referral' ? 'FREE UNTIL' : platinum?.status === 'cancelled' ? 'ENDS' : 'RENEWS';
  const date = platinum?.store === 'manual' && !expiry ? { label: '', value: 'LIFETIME' } : expiry ? { label: dateLabel, value: expiry } : { label: '', value: 'ACTIVE' };
  const code = memberId ? memberCode(memberId) : null;

  return <SpringPressable
    accessibilityRole="button"
    accessibilityLabel={member ? `drink2 Platinum card for ${name}${code ? `, member code ${code.replace(/\s+/g, ' ').split('').join(' ')}` : ''}, ${date.label.toLowerCase()} ${date.value.toLowerCase()}. Manage membership` : `drink2 Platinum. Join for ${PLATINUM_FALLBACK_PRICE} a month`}
    onPress={onPress}
    disabled={!onPress}
    scaleTo={.98}
    style={s.pass}
  >
    {/* A full-bleed layer: an Svg sized "100%" directly inside the padded card would only cover the
        content box, leaving a flat strip along the right and bottom edges. */}
    <View pointerEvents="none" style={s.fill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`${id}-base`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#202125" />
            <Stop offset="1" stopColor="#0E0E10" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id}-base)`} />
      </Svg>
    </View>

    <View style={s.top}>
      <Text style={s.brand}>drink2<Text style={s.tier}>  PLATINUM</Text></Text>
      <PlatinumBadge size={22} />
    </View>

    {member ? <>
      <Text style={s.code}>{code ?? ' '}</Text>
      <View style={s.bottom}>
        <Text numberOfLines={1} style={s.name}>{name.toUpperCase()}</Text>
        <Text style={s.date}>{date.label ? <Text style={s.dateLabel}>{date.label}  </Text> : null}{date.value}</Text>
      </View>
    </> : <>
      <Text style={s.offer}>{PLATINUM_FALLBACK_PRICE}<Text style={s.offerPer}> / month</Text></Text>
      <View style={s.bottom}>
        <Text style={s.name}>PRICE MARKET · AI SCAN · LEADERBOARD</Text>
        {showJoin ? <View style={s.join}><Text style={s.joinText}>Join</Text></View> : null}
      </View>
    </>}
  </SpringPressable>;
}

const s = StyleSheet.create({
  pass: { aspectRatio: 1.586, borderRadius: 20, overflow: 'hidden', backgroundColor: '#0E0E10', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 20, justifyContent: 'space-between' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: WHITE, fontFamily: fonts.extraBold, fontSize: 18, letterSpacing: -.6 },
  tier: { color: MUTED, fontFamily: fonts.bold, fontSize: 9, letterSpacing: 3 },
  code: { color: SOFT, fontFamily: fonts.medium, fontSize: 18, letterSpacing: 2.6, fontVariant: ['tabular-nums'], marginTop: 8 },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  name: { flex: 1, color: SOFT, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.6 },
  date: { color: SOFT, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.2, fontVariant: ['tabular-nums'] },
  dateLabel: { color: MUTED, fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1.4 },
  offer: { color: WHITE, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -.6, marginTop: 8 },
  offerPer: { color: MUTED, fontFamily: fonts.medium, fontSize: 13, letterSpacing: 0 },
  join: { minHeight: 32, borderRadius: 999, backgroundColor: WHITE, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  joinText: { color: '#111113', fontFamily: fonts.bold, fontSize: 12.5 },
});
