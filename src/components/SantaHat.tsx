import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { colors } from '../theme';

/** The one festive colour: a deep, slightly cool red that sits well beside the brand's ink. */
export const CHRISTMAS_RED = '#C8102E';
/** The same red in the fold of the hat, so it reads as cloth rather than a flat cone. */
const FOLD_RED = '#9A0C22';

/** Festive season: 1–26 December, local time. */
export function isChristmasSeason(date = new Date()) {
  return date.getMonth() === 11 && date.getDate() <= 26;
}

/** A classic Santa hat: the crown droops over to one side and ends in a pompom. Decorative only. */
export function SantaHat({ size = 24, rotate = 0, style }: { size?: number; rotate?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, transform: [{ rotate: `${rotate}deg` }] }, style]}>
      <Svg height={size} viewBox="0 0 32 32" width={size}>
        <Path d="M5.5 22.5 C5.5 13 10 6.5 16.5 5.6 C21.8 4.9 26 7.6 27.6 12.4 C28.4 15 28.1 17.6 27.2 19.8 C26.2 16.8 24.6 14.6 22.6 14 C21.2 16.6 21.4 19.6 21.9 22.5 Z" fill={CHRISTMAS_RED} />
        <Path d="M22.6 14 C24.6 14.6 26.2 16.8 27.2 19.8 C27.9 17.2 27.7 14.6 26.6 12.5 C25.2 12.7 23.8 13.2 22.6 14 Z" fill={FOLD_RED} />
        <Rect fill={colors.inverse} height={6} rx={3} stroke={colors.line} strokeWidth={.8} width={22} x={3} y={20.5} />
        <Circle cx={27.2} cy={21.6} fill={colors.inverse} r={3} stroke={colors.line} strokeWidth={.8} />
      </Svg>
    </View>
  );
}
