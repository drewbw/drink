import { memo, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';

const GREEN_CAN = require('../../assets/drinks/v-green.png');
const BLUE_CAN = require('../../assets/drinks/v-blue.png');

/** Generated product cutouts referenced from the real Original and Blue packaging. */
export const VEnergyCan = memo(function VEnergyCan({ blue = false, height = 100 }: { blue?: boolean; height?: number }) {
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
  return <Animated.View style={{ width: height * .72, height, transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5] }) }, { rotate: motion.interpolate({ inputRange: [0, 1], outputRange: ['-.7deg', '.7deg'] }) }] }}>
    <Image source={blue ? BLUE_CAN : GREEN_CAN} resizeMode="contain" style={{ width: '100%', height: '100%' }} accessible={false} />
  </Animated.View>;
});
