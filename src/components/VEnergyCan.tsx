import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, Image } from 'react-native';
import { useAmbientMotion } from '../lib/motionActivity';

const GREEN_CAN = require('../../assets/drinks/v-green.png');
const BLUE_CAN = require('../../assets/drinks/v-blue.png');

/** Generated cartoon versions of the real packaging, animated without moving their controls. */
export const VEnergyCan = memo(function VEnergyCan({ blue = false, height = 100 }: { blue?: boolean; height?: number }) {
  const active = useAmbientMotion();
  const motion = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    motion.setValue(0);
    if (!active) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(motion, { toValue: 1, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(motion, { toValue: 0, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start(); return () => { loop.stop(); motion.stopAnimation(); };
  }, [active, motion]);
  return <Animated.View style={{ width: height * .72, height, transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }, { rotate: motion.interpolate({ inputRange: [0, 1], outputRange: ['-1.25deg', '1.25deg'] }) }] }}>
    <Image source={blue ? BLUE_CAN : GREEN_CAN} resizeMode="contain" style={{ width: '100%', height: '100%' }} accessible={false} />
  </Animated.View>;
});
