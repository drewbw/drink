import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Reanimated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { flagImageUrl, useEliteDiamond, useProfileFlag } from '../lib/flags';
import { EliteDiamond } from './EliteStatus';
import { FLAG_ASSETS, FLAG_RATIOS } from '../lib/flagAssets';
import { useReducedMotion } from '../lib/motionPreferences';

/** A flat 2D flag with slightly rounded corners and a hairline edge so white flags still read. */
export function FlagImage({ code, height = 14 }: { code: string; height?: number }) {
  // Every flag keeps its own proportions (e.g. 2:1 for New Zealand), so nothing is ever cropped.
  const width = Math.round(height * (FLAG_RATIOS[code] ?? 1.5));
  const [failed, setFailed] = useState(false);
  return <View accessible accessibilityLabel={`${code} flag`} style={[s.frame, { width, height, borderRadius: Math.max(2, height * .16) }]}>
    {failed ? <Text allowFontScaling={false} style={[s.code, { fontSize: height * .58 }]}>{code}</Text>
      : <Image source={FLAG_ASSETS[code] ?? { uri: flagImageUrl(code) }} style={{ width, height }} contentFit="fill" cachePolicy="memory-disk" onError={() => setFailed(true)} />}
  </View>;
}

/**
 * Someone's national flag beside their name, only if they turned it on. With `reveal`, it rolls in
 * and spins into place the way the verified badge does on a profile.
 */
export function ProfileFlag({ profileId, size = 14, reveal = false, delay = 200, code: known, hideDiamond = false }: { profileId: string | null | undefined; size?: number; reveal?: boolean; delay?: number; code?: string | null; hideDiamond?: boolean }) {
  const looked = useProfileFlag(known === undefined ? profileId : null);
  const diamond = useEliteDiamond(hideDiamond ? null : profileId);
  const code = known === undefined ? looked : known;
  const flag = code ? (reveal ? <RevealFlag code={code} size={size} delay={delay} /> : <FlagImage code={code} height={size} />) : null;
  if (!diamond) return flag;
  // The elite diamond sits with the other name icons wherever they appear.
  return <View style={s.icons}>
    <View accessible accessibilityLabel="Elite member"><EliteDiamond size={Math.round(size * 1.15)} /></View>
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
  frame: { overflow: 'hidden', backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderColor: '#00000026', alignItems: 'center', justifyContent: 'center' },
  code: { fontWeight: '700', color: '#55554F', includeFontPadding: false },
});
