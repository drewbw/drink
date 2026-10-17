import { memo, useEffect, useId, useRef, useState } from 'react';
import { Animated, AppState, Easing } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useReducedMotion } from '../lib/motionPreferences';

/** Illustrated from the manufacturer's Original/Blue cans. Only the two V cans move. */
export const VEnergyCan = memo(function VEnergyCan({ blue = false, height = 100 }: { blue?: boolean; height?: number }) {
  const id = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const motion = useRef(new Animated.Value(0)).current;
  useEffect(() => { const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => sub.remove(); }, []);
  useEffect(() => {
    motion.setValue(0);
    if (reduced || !foreground) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(motion, { toValue: 1, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(motion, { toValue: 0, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start(); return () => { loop.stop(); motion.stopAnimation(); };
  }, [foreground, motion, reduced]);
  const body = `v-can-${id}`;
  const ink = '#1A2220';
  return <Animated.View style={{ width: height * .72, height, transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5] }) }, { rotate: motion.interpolate({ inputRange: [0, 1], outputRange: ['-.7deg', '.7deg'] }) }] }}>
    <Svg width="100%" height="100%" viewBox="0 0 96 140" accessible={false}>
      <Defs><LinearGradient id={body} x1="0" y1="0" x2="1" y2="0"><Stop stopColor={blue ? '#0779AB' : '#4B961D'} /><Stop offset=".3" stopColor={blue ? '#36C4E5' : '#B7E64A'} /><Stop offset=".72" stopColor={blue ? '#159BD3' : '#83BF29'} /><Stop offset="1" stopColor={blue ? '#0878AC' : '#4F941F'} /></LinearGradient></Defs>
      <Ellipse cx="49" cy="130" rx="23" ry="3" fill={ink} opacity=".08" />
      <Path d="M26 26Q25 19 32 18H65Q72 20 70 28L72 117Q72 125 64 126H33Q24 125 24 117Z" fill={`url(#${body})`} stroke={ink} strokeWidth="1.8" strokeLinejoin="round" />
      <G stroke={blue ? '#A0E8F2' : '#E0F276'} strokeWidth=".8" fill="none" opacity=".55">{Array.from({ length: 5 }, (_, row) => Array.from({ length: 6 }, (_, col) => <Path key={`${row}-${col}`} d={`M${29 + col * 7} ${48 + row * 12}l2 4 2-4`} />))}</G>
      <Path d="M30 30L29 113" stroke="white" strokeWidth="2.7" opacity=".35" strokeLinecap="round" />
      <Ellipse cx="48" cy="21" rx="22" ry="4.5" fill="#DAE0DE" stroke={ink} strokeWidth="1.5" /><Ellipse cx="48" cy="21" rx="15" ry="2.3" fill="#9BA9A6" /><Ellipse cx="49" cy="21" rx="5" ry="1.5" fill="#E9EFEB" />
      <SvgText x="48" y="37" textAnchor="middle" fontSize={blue ? 8 : 7} fontWeight="800" fill={ink}>{blue ? 'BLUE' : 'ORIGINAL'}</SvgText>
      <Path d="M30 61L42 57 48 86 53 83 54 52 66 47 64 84 55 102 43 96Z" fill="#161C1A" stroke="#F2F5ED" strokeWidth="2.6" strokeLinejoin="round" />
      <Path d="M33 63L43 89 47 92" fill="none" stroke="#65716A" strokeWidth="1.4" strokeLinecap="round" />
      <SvgText x="48" y="110" textAnchor="middle" fontSize="5.3" fontWeight="800" fill={blue ? '#E5F7F5' : '#B9252B'}>GUARANA</SvgText><SvgText x="48" y="117" textAnchor="middle" fontSize="5" fontWeight="800" fill={ink}>ENERGY DRINK</SvgText>
      <Path d="M27 121Q48 127 69 121" fill="none" stroke="#CFD7D0" strokeWidth="3" /><Path d="M28 123Q48 128 68 123" fill="none" stroke={ink} strokeWidth=".8" />
      <G fill="#F1F9DF" opacity=".6"><Circle cx="33" cy="43" r="1.3" /><Circle cx="62" cy="39" r="1.1" /><Circle cx="64" cy="105" r="1.2" /></G>
    </Svg>
  </Animated.View>;
});
