import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton, SpringPressable } from './Motion';
import { colors, fonts } from '../theme';

export function LoadFailure({ title = 'Couldn’t connect.', message = 'Check your connection and try again.', onRetry, onBack }: { title?: string; message?: string; onRetry: () => void; onBack?: () => void }) {
  return <SafeAreaView style={styles.screen}>
    {onBack ? <IconButton accessibilityLabel="Go back" name="arrow-back" size={22} color={colors.ink} onPress={onBack} style={styles.back} /> : null}
    <View style={styles.body}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      <SpringPressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.retryText}>Try again</Text></SpringPressable>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  back: { margin: 22, width: 44, height: 44, justifyContent: 'center' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, paddingBottom: 90 },
  title: { fontFamily: fonts.medium, fontSize: 28, color: colors.ink, letterSpacing: -1 },
  message: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, color: colors.muted, textAlign: 'center', marginTop: 12, marginBottom: 24 },
  retry: { borderRadius: 18, paddingVertical: 17, paddingHorizontal: 30, backgroundColor: colors.ink },
  retryText: { fontFamily: fonts.semibold, color: colors.inverse, fontSize: 13 },
});
