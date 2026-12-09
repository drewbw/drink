import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useReducedMotion } from '../lib/motionPreferences';
import { fonts } from '../theme';

const particles = ['#D6ECD9', '#FFE5A0', '#D7D3FF', '#FFFFFF', '#FFCDB9', '#D6ECD9'];
export function MomentSendCelebration({ thumbnail, streak, onFinished }: { thumbnail: string; streak: number | null; onFinished: () => void }) {
  const reduced = useReducedMotion();
  const flight = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const veil = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let live = true;
    const animation = reduced
      ? Animated.parallel([Animated.timing(veil, { toValue: 1, duration: 140, useNativeDriver: true, isInteraction: false }), Animated.timing(reveal, { toValue: 1, duration: 140, useNativeDriver: true, isInteraction: false })])
      : Animated.parallel([
        Animated.timing(veil, { toValue: 1, duration: 360, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
        Animated.timing(flight, { toValue: 1, duration: 760, easing: Easing.bezier(.22, 1, .36, 1), useNativeDriver: true, isInteraction: false }),
        Animated.sequence([Animated.delay(370), Animated.spring(reveal, { toValue: 1, damping: 18, stiffness: 190, mass: .8, useNativeDriver: true, isInteraction: false })]),
        Animated.sequence([Animated.delay(430), Animated.timing(burst, { toValue: 1, duration: 980, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false })]),
      ]);
    const completion = setTimeout(() => { if (live) onFinished(); }, reduced ? 650 : 2050);
    animation.start();
    return () => { live = false; clearTimeout(completion); animation.stop(); };
  }, [reduced, onFinished, flight, reveal, burst, veil]);
  return <View accessibilityRole="alert" accessibilityLabel="Moment sent" style={s.layer}>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#101010F0', opacity: veil }]} />
    {!reduced ? <Animated.View pointerEvents="none" style={[s.postcard, { opacity: flight.interpolate({ inputRange: [0, .12, .65, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [65, -90] }) }, { scale: flight.interpolate({ inputRange: [0, 1], outputRange: [1.25, .66] }) }, { rotate: flight.interpolate({ inputRange: [0, .6, 1], outputRange: ['-7deg', '3deg', '0deg'] }) }] }]}><Image source={{ uri: thumbnail }} contentFit="cover" cachePolicy="none" style={s.photo} /></Animated.View> : null}
    <View pointerEvents="none" style={s.center}>
      {!reduced ? <>
        <Animated.View style={[s.ring, { opacity: burst.interpolate({ inputRange: [0, .15, 1], outputRange: [0, .5, 0] }), transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [.65, 2.7] }) }] }]} />
        {particles.map((color, index) => { const angle = (index * 60 - 90) * Math.PI / 180; return <Animated.View key={index} style={[s.particle, { backgroundColor: color, opacity: burst.interpolate({ inputRange: [0, .12, .7, 1], outputRange: [0, 1, .6, 0] }), transform: [{ translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * 120] }) }, { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * 120] }) }, { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1, .3] }) }] }]} />; })}
      </> : null}
      <Animated.View style={[s.mark, { opacity: reveal, transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [.5, 1] }) }, { translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}><Ionicons name="checkmark" size={42} color="#20452D" /></Animated.View>
    </View>
    <Animated.View style={[s.label, { opacity: reveal, transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}><Text style={s.sent}>Sent</Text>{streak ? <View style={s.streak}><Ionicons name="flame" size={18} color="#E6A66B" /><Text style={s.streakText}>{streak}</Text></View> : null}</Animated.View>
  </View>;
}
const s = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  postcard: { position: 'absolute', width: 180, height: 230, padding: 4, borderRadius: 25, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  photo: { flex: 1, borderRadius: 21 }, center: { width: 88, height: 88, alignItems: 'center', justifyContent: 'center' },
  mark: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#D6ECD9', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 88, height: 88, borderRadius: 44, borderWidth: 1, borderColor: '#D6ECD9' },
  particle: { position: 'absolute', width: 7, height: 7, borderRadius: 4 },
  label: { position: 'absolute', top: '50%', marginTop: 64, alignItems: 'center', gap: 12 },
  sent: { fontFamily: fonts.semibold, fontSize: 30, letterSpacing: -1, color: '#FFFFFF' },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4 }, streakText: { fontFamily: fonts.semibold, fontSize: 16, color: '#E6A66B' },
});
