import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { CHASE_TINT, formatDistance, radarPoint, radarRange, type ChasePing, type ChasePlayer, type Fix } from '../lib/chase';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

type Props = { size: number; me: Fix | null; heading: number | null; pings: ChasePing[]; players: ChasePlayer[]; pingNo: number | null };
const initial = (name: string) => Array.from(name.trim() || '?')[0].toLocaleUpperCase();

/** A heading-up dial: you are the centre, each free robber sits where they were at the last ping. */
export function ChaseRadar({ size, me, heading, pings, players, pingNo }: Props) {
  const radius = size / 2 - 22, centre = size / 2, turn = heading ?? 0;
  const located = pings.filter((p): p is ChasePing & Fix => p.lat !== null && p.lng !== null);
  const blips = me ? located.map(ping => ({ ping, ...radarPoint(me, ping, 1, 1, turn) })) : [];
  const range = radarRange(Math.max(40, ...blips.map(b => b.metres)));
  const pulse = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (pingNo === null || reduced) return;
    pulse.setValue(0);
    const animation = Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start(); return () => animation.stop();
  }, [pingNo, pulse, reduced]);
  const north = { x: centre + Math.sin(-turn * Math.PI / 180) * (radius + 12), y: centre - Math.cos(-turn * Math.PI / 180) * (radius + 12) };
  return <View accessible accessibilityLabel={me ? `Radar. ${blips.length} of ${pings.length} robbers located, out to ${formatDistance(range)}.` : 'Radar. Waiting for your location.'} style={{ width: size, height: size, alignSelf: 'center' }}>
    <Svg width={size} height={size}>
      <Circle cx={centre} cy={centre} r={radius} fill={colors.surface} />
      {[1 / 3, 2 / 3, 1].map(step => <Circle key={step} cx={centre} cy={centre} r={radius * step} fill="none" stroke={colors.line} strokeWidth={1} />)}
      <Line x1={centre} y1={centre - radius} x2={centre} y2={centre + radius} stroke={colors.line} strokeWidth={1} />
      <Line x1={centre - radius} y1={centre} x2={centre + radius} y2={centre} stroke={colors.line} strokeWidth={1} />
      <SvgText x={north.x} y={north.y + 4} fontSize={11} fontFamily={fonts.semibold} fill={colors.ink} textAnchor="middle">N</SvgText>
      {me ? <SvgText x={centre + 5} y={centre - radius + 14} fontSize={10} fontFamily={fonts.regular} fill={colors.muted}>{formatDistance(range)}</SvgText> : null}
      {blips.map(({ ping }) => {
        const at = radarPoint(me!, ping, range, radius, turn), player = players.find(p => p.id === ping.id);
        const halo = ping.accuracy ? Math.min(radius / 3, Math.max(0, ping.accuracy / range * radius)) : 0;
        return <G key={ping.id}>
          {halo > 15 ? <Circle cx={centre + at.x} cy={centre + at.y} r={halo} fill={CHASE_TINT.robber} opacity={.35} /> : null}
          <Circle cx={centre + at.x} cy={centre + at.y} r={13} fill={CHASE_TINT.robber} stroke={colors.ink} strokeWidth={1.5} />
          <SvgText x={centre + at.x} y={centre + at.y + 4} fontSize={11} fontFamily={fonts.semibold} fill={colors.ink} textAnchor="middle">{initial(player?.name ?? '?')}</SvgText>
        </G>;
      })}
      {/* You: a chevron pointing the way the phone points. */}
      <Circle cx={centre} cy={centre} r={11} fill={colors.ink} />
      <Path d={`M${centre} ${centre - 6}l4.5 10-4.5-2.6-4.5 2.6Z`} fill="white" />
    </Svg>
    <Animated.View pointerEvents="none" style={[styles.pulse, { left: centre - radius, top: centre - radius, width: radius * 2, height: radius * 2, borderRadius: radius, opacity: pulse.interpolate({ inputRange: [0, .1, 1], outputRange: [0, .9, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [.08, 1] }) }] }]} />
    {!me ? <View pointerEvents="none" style={styles.cover}><Text style={styles.coverText}>Finding your location…</Text></View> : null}
  </View>;
}
const styles = StyleSheet.create({
  pulse: { position: 'absolute', borderWidth: 2, borderColor: colors.ink },
  cover: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 54 },
  coverText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
});
