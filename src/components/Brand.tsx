import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '../theme';

type BrandProps = {
  compact?: boolean;
  inverse?: boolean;
};

export function Brand({ compact = false, inverse = false }: BrandProps) {
  const foreground = inverse ? colors.inverse : colors.ink;

  return (
    <View style={styles.row}>
      <Text style={[styles.wordmark, compact && styles.compactWordmark, { color: foreground }]}>drink2</Text>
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
    fontSize: 24,
    letterSpacing: -1.5,
  },
  compactWordmark: {
    fontSize: 20,
    letterSpacing: -1.2,
  },
});
