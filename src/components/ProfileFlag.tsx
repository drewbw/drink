import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Reanimated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { flagImageUrl, usePlatinumBadge, useProfileFlag } from '../lib/flags';
import { PlatinumBadge } from './PlatinumBadge';
import { VerifiedBadge } from './VerifiedBadge';
import { FLAG_ASSETS, FLAG_RATIOS } from '../lib/flagAssets';
import { useReducedMotion } from '../lib/motionPreferences';

/**
 * A flat 2D flag: full-bleed artwork clipped to softly rounded corners, with a hairline stroke drawn
 * on top of the flag's own edge (not around it), so white flags still read and no second line shows.
 */
export function FlagImage({ code, height = 14 }: { code: string; height?: number }) {
  // Exact 4:3 (not rounded) so the frame matches the artwork and nothing is cropped.
  const width = height * (FLAG_RATIOS[code] ?? 4 / 3);
  const radius = Math.max(2, Math.round(height * .18));
  const [failed, setFailed] = useState(false);
  return <View accessible accessibilityLabel={`${code} flag`} style={[s.frame, { width, height, borderRadius: radius }]}>
    {failed ? <Text allowFontScaling={false} style={[s.code, { fontSize: height * .58 }]}>{code}</Text>
      : <Image source={FLAG_ASSETS[code] ?? { uri: flagImageUrl(code) }} style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="memory-disk" onError={() => setFailed(true)} />}
    <View pointerEvents="none" style={[s.edge, { borderRadius: radius }]} />
  </View>;
}

/** Gap between the verified tick and the Platinum diamond: they read as one pair everywhere. */
export const NAME_MARK_GAP = 3;
/** The diamond is drawn at the same size as the tick beside it (both glyphs fill ~90% of their box). */
export const nameMarkSize = (flagSize: number) => Math.round(flagSize * 1.25);

/**
 * The icons after someone's name, in one fixed order and spacing: verified tick, Platinum diamond,
 * then their flag (only if they turned it on). Pass `verifiedSize` when the person is verified.
 * With `reveal`, the flag rolls in the way the verified badge does on a profile.
 */
export function ProfileFlag({ profileId, size = 14, reveal = false, delay = 200, code: known, hidePlatinum = false, verifiedSize }: { profileId: string | null | undefined; size?: number; reveal?: boolean; delay?: number; code?: string | null; hidePlatinum?: boolean; verifiedSize?: number }) {
  const looked = useProfileFlag(known === undefined ? profileId : null);
  const platinum = usePlatinumBadge(hidePlatinum ? null : profileId);
  const code = known === undefined ? looked : known;
  const flag = code ? (reveal ? <RevealFlag code={code} size={size} delay={delay} /> : <FlagImage code={code} height={size} />) : null;
  const markSize = verifiedSize ?? nameMarkSize(size);
  const tick = verifiedSize ? <View accessible accessibilityLabel="Verified"><VerifiedBadge size={verifiedSize} /></View> : null;
  const diamond = platinum ? <View accessible accessibilityLabel="drink2 Platinum member"><PlatinumBadge size={markSize} /></View> : null;
  if (!tick && !diamond) return flag;
  return <View style={s.icons}>
    <View style={s.marks}>{tick}{diamond}</View>
    {flag}
  </View>;
}

export function RevealFlag({ code, size, delay }: { code: string; size: number; delay: number }) {
  const reduced = useReducedMotion();
  const travel = Math.PI * size;
  const x = useSharedValue(reduced ? 0 : travel);
  const fade = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    x.value = withDelay(delay, withSpring(0, { damping: 13, stiffness: 120, mass: .8 }));
    fade.value = withDelay(delay, withTiming(1, { duration: 220 }));
  }, [delay, fade, reduced, travel, x]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateX: x.value }, { rotate: `${(x.value / travel) * 360}deg` }] }));
  return <Reanimated.View style={style}><FlagImage code={code} height={size} /></Reanimated.View>;
}

const s = StyleSheet.create({
  icons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  marks: { flexDirection: 'row', alignItems: 'center', gap: NAME_MARK_GAP },
  frame: { overflow: 'hidden', backgroundColor: '#EEECE6', alignItems: 'center', justifyContent: 'center' },
  edge: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: StyleSheet.hairlineWidth, borderColor: '#0000002E' },
  code: { fontWeight: '700', color: '#55554F', includeFontPadding: false },
});
