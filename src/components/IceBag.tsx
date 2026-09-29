import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

type Props = { level: number };

const BAG_SHAPE = 'M22 24 C16 27 13 37 12 48 L8 73 C7 83 17 88 35 88 C53 88 63 83 62 73 L59 48 C58 37 54 27 47 24 C41 27 28 27 22 24 Z';

const CUBES = [
  { x: 13, y: 67, size: 15, rotation: -11 },
  { x: 28, y: 69, size: 14, rotation: 9 },
  { x: 43, y: 66, size: 13, rotation: -7 },
  { x: 17, y: 53, size: 14, rotation: 13 },
  { x: 34, y: 53, size: 15, rotation: -10 },
  { x: 12, y: 39, size: 13, rotation: 6 },
  { x: 27, y: 38, size: 14, rotation: -14 },
  { x: 43, y: 40, size: 12, rotation: 10 },
];

/** A tied, soft-sided party ice sack with loose cubes visible through the plastic. */
export function IceBag({ level }: Props) {
  const normalizedLevel = Math.max(0, Math.min(1, level));
  const filled = Math.round(normalizedLevel * CUBES.length);
  const slump = useRef(new Animated.Value(normalizedLevel)).current;

  useEffect(() => {
    Animated.spring(slump, {
      toValue: normalizedLevel,
      damping: 14,
      stiffness: 120,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [normalizedLevel, slump]);

  return (
    <Animated.View
      style={[
        styles.bag,
        {
          transform: [
            { scaleY: slump.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            { scaleX: slump.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] }) },
          ],
        },
      ]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 70 92">
        <Defs>
          <LinearGradient id="bagFill" x1="0" y1="0" x2="0.8" y2="1">
            <Stop offset="0" stopColor="#FBFEFF" stopOpacity="0.96" />
            <Stop offset="0.58" stopColor="#E4F5FA" stopOpacity="0.8" />
            <Stop offset="1" stopColor="#BFDDEA" stopOpacity="0.74" />
          </LinearGradient>
          <LinearGradient id="iceFill" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.96" />
            <Stop offset="1" stopColor="#CFEAF4" stopOpacity="0.88" />
          </LinearGradient>
          <ClipPath id="bagClip">
            <Path d={BAG_SHAPE} />
          </ClipPath>
        </Defs>

        <Path d={BAG_SHAPE} fill="url(#bagFill)" stroke="#8CB8C9" strokeWidth="1.5" />

        <G clipPath="url(#bagClip)">
          {CUBES.map((cube, index) => (
            <G
              key={`${cube.x}-${cube.y}`}
              opacity={index < filled ? 0.92 : 0.08}
              transform={`rotate(${cube.rotation} ${cube.x + cube.size / 2} ${cube.y + cube.size / 2})`}
            >
              <Rect
                x={cube.x}
                y={cube.y}
                width={cube.size}
                height={cube.size}
                rx="3.5"
                fill="url(#iceFill)"
                stroke="#A8CFDD"
                strokeWidth="1"
              />
              <Path
                d={`M${cube.x + 3} ${cube.y + 5} Q${cube.x + cube.size / 2} ${cube.y + 2} ${cube.x + cube.size - 3} ${cube.y + 4}`}
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity="0.9"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </G>
          ))}

          <Path d="M15 75 C24 81 47 82 57 74" fill="none" stroke="#7FAFC1" strokeOpacity="0.36" strokeWidth="1.1" />
          <Path d="M16 36 C19 46 18 62 14 76" fill="none" stroke="#FFFFFF" strokeOpacity="0.8" strokeWidth="2.4" strokeLinecap="round" />
          <Path d="M52 34 C48 46 51 59 57 70" fill="none" stroke="#6E9EAF" strokeOpacity="0.25" strokeWidth="1" />
          <Path d="M25 28 C23 39 26 47 24 59" fill="none" stroke="#7BA8BA" strokeOpacity="0.22" strokeWidth="0.9" />
          <Path d="M45 28 C47 35 43 44 45 52" fill="none" stroke="#FFFFFF" strokeOpacity="0.62" strokeWidth="1.2" />
        </G>

        <Path d="M22 24 C28 27 41 27 47 24" fill="none" stroke="#7FAFC0" strokeOpacity="0.72" strokeWidth="1.2" />
        <Path d="M25 25 C29 21 30 18 30 15 M44 25 C41 21 40 18 40 15" fill="none" stroke="#92BCCA" strokeWidth="1.1" strokeLinecap="round" />

        <Path
          d="M30 18 C27 13 26 7 30 3 C34 7 35 12 35 17 C38 11 43 7 48 9 C46 15 42 19 40 21 Z"
          fill="#EAF7FB"
          fillOpacity="0.9"
          stroke="#8EB8C8"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <Path d="M30 18 C34 20 38 20 41 18 L42 22 C38 24 32 24 28 21 Z" fill="#B9DBE7" stroke="#7DAABC" strokeWidth="1.1" />
        <Path d="M32 8 C34 12 34 15 34 18 M44 11 C40 14 38 17 37 20" fill="none" stroke="#FFFFFF" strokeOpacity="0.8" strokeWidth="1" strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bag: {
    width: 66,
    height: 88,
    transformOrigin: 'bottom',
  },
});
