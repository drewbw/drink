import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '../theme';

type BrandProps = {
  compact?: boolean;
  inverse?: boolean;
};

export function Brand({ compact = false, inverse = false }: BrandProps) {
  const foreground = inverse ? colors.inverse : colors.ink;
  const background = inverse ? colors.inverse : colors.ink;
  const markText = inverse ? colors.ink : colors.inverse;

  return (
    <View style={styles.row}>
      <View style={[styles.mark, compact && styles.compactMark, { backgroundColor: background }]}>
        <Text style={[styles.markText, compact && styles.compactMarkText, { color: markText }]}>D</Text>
      </View>
      <Text style={[styles.wordmark, compact && styles.compactWordmark, { color: foreground }]}>DRINK2</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mark: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactMark: {
    width: 32,
    height: 32,
    borderRadius: 10,
  },
  markText: {
    fontFamily: fonts.extraBold,
    fontSize: 18,
    lineHeight: 20,
    letterSpacing: -0.8,
  },
  compactMarkText: {
    fontSize: 15,
    lineHeight: 17,
  },
  wordmark: {
    fontFamily: fonts.extraBold,
    fontSize: 15,
    letterSpacing: 2.3,
  },
  compactWordmark: {
    fontSize: 13,
    letterSpacing: 2,
  },
});
