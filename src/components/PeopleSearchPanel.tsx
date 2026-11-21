import { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { AnimatedDisclosure } from './AnimatedDisclosure';

/** Search stays mounted while the measured results resize inside the same surface. */
export function PeopleSearchPanel({ search, children, showResults = true }: { search: ReactNode; children: ReactNode; showResults?: boolean }) {
  return <View style={styles.panel}>
    {search}
    <AnimatedDisclosure open={showResults}><View style={styles.divider} /><View style={styles.results}>{children}</View></AnimatedDisclosure>
  </View>;
}
const styles = StyleSheet.create({
  panel: { marginTop: 27, borderRadius: 20, backgroundColor: colors.surface, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginHorizontal: 16 },
  results: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
});
