import { LinearGradient as Fade } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

const BOX = { w: 120, h: 80 };

/**
 * A satin present bow: two puffed loops with their dark insides and folded front lips, a creased knot and two
 * notched tails, lit from above. Flat brand, so the light is in the ribbon itself (gradients), never a cast shadow.
 * The knot sits about 0.39 of the way down, so place the bow's top that far above the edge it is tied onto.
 */
export function GiftBow({ size = 70, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  const height = size * BOX.h / BOX.w;
  return <View pointerEvents="none" style={[styles.wrap, { width: size, height }, style]}>
    <Svg width={size} height={height} viewBox={`0 0 ${BOX.w} ${BOX.h}`}>
      <Defs>
      <LinearGradient id="gb-loop" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#F03A4E"/><Stop offset=".5" stopColor="#C8102E"/><Stop offset="1" stopColor="#7E0819"/></LinearGradient>
      <LinearGradient id="gb-inner" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#4E030E"/><Stop offset="1" stopColor="#8E0B20"/></LinearGradient>
      <LinearGradient id="gb-lip" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#E4243B"/><Stop offset="1" stopColor="#9A0C22"/></LinearGradient>
      <LinearGradient id="gb-knot" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#7E0819"/><Stop offset=".42" stopColor="#E52A40"/><Stop offset=".6" stopColor="#C8102E"/><Stop offset="1" stopColor="#6E0615"/></LinearGradient>
      <LinearGradient id="gb-tailL" x1="1" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#6E0615"/><Stop offset=".35" stopColor="#C8102E"/><Stop offset=".7" stopColor="#E0263C"/><Stop offset="1" stopColor="#9A0C22"/></LinearGradient>
      <LinearGradient id="gb-tailR" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#6E0615"/><Stop offset=".3" stopColor="#B50E29"/><Stop offset=".65" stopColor="#D81C34"/><Stop offset="1" stopColor="#860A1C"/></LinearGradient>
      </Defs>
      <Path d="M54 36 C48 47 42 59 31 75 L40 72 L44 80 C52 64 59 50 64 38 Z" fill="url(#gb-tailL)"/>
      <Path d="M66 36 C72 47 79 58 90 73 L81 71.5 L79 79.5 C71 64 62 50 56 38 Z" fill="url(#gb-tailR)"/>
      <G>
      <Path d="M58 30 C50 14 30 1 14 7 C2 12 3 30 16 36 C28 42 46 38 58 32 Z" fill="url(#gb-loop)"/>
      <Path d="M54 29 C46 20 32 12 21.5 15.5 C13.5 18.5 14.5 28 24 31 C34 34 46 32 54 29 Z" fill="url(#gb-inner)"/>
      <Path d="M16 36 C28 42 46 38 58 32 C47 34.5 31 36 21 31.5 C18 30 16.5 28 16 26 C14.5 30 14.8 33.5 16 36 Z" fill="url(#gb-lip)"/>
      <Path d="M20 9.5 C31 7 43 13.5 52 22.5 C42 16.5 31 11.5 20 11.5 Z" fill="#FFFFFF" opacity=".38"/>
      <Path d="M10 16 C9 22 11 28 15 31" stroke="#FFFFFF" strokeOpacity=".22" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
      </G>
      <G transform="translate(120 0) scale(-1 1)">
      <Path d="M58 30 C50 14 30 1 14 7 C2 12 3 30 16 36 C28 42 46 38 58 32 Z" fill="url(#gb-loop)"/>
      <Path d="M54 29 C46 20 32 12 21.5 15.5 C13.5 18.5 14.5 28 24 31 C34 34 46 32 54 29 Z" fill="url(#gb-inner)"/>
      <Path d="M16 36 C28 42 46 38 58 32 C47 34.5 31 36 21 31.5 C18 30 16.5 28 16 26 C14.5 30 14.8 33.5 16 36 Z" fill="url(#gb-lip)"/>
      <Path d="M20 9.5 C31 7 43 13.5 52 22.5 C42 16.5 31 11.5 20 11.5 Z" fill="#FFFFFF" opacity=".22"/>
      </G>
      <Path d="M51.5 22 C56 19.5 64 19.5 68.5 22 C70.5 28 70.5 34 68.5 40 C64 42.5 56 42.5 51.5 40 C49.5 34 49.5 28 51.5 22 Z" fill="url(#gb-knot)"/>
      <Path d="M55 23 C54 29 54 34 55 39" stroke="#5A0410" strokeOpacity=".45" strokeWidth="1.1" fill="none" strokeLinecap="round"/>
      <Path d="M65.5 23.5 C66.5 29 66.5 34 65.5 39" stroke="#5A0410" strokeOpacity=".35" strokeWidth="1.1" fill="none" strokeLinecap="round"/>
      <Path d="M58 22.5 C57.4 28 57.4 34 58 39.5" stroke="#FFFFFF" strokeOpacity=".45" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
    </Svg>
  </View>;
}

/** The ribbon running down the wrapped thing: satin, bright down its middle and dark at its edges. */
export function GiftRibbon({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Fade pointerEvents="none" colors={['#7E0819', '#C8102E', '#EE3A4F', '#D21733', '#8E0B20']} locations={[0, .22, .45, .62, 1]} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={style} />;
}

const styles = StyleSheet.create({ wrap: { position: 'absolute', zIndex: 2 } });
