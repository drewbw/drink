import { useCallback, useMemo, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton } from '../components/Motion';
import { useEnteringPicker } from '../components/ScreenMotion';
import { SpringChevron, SpringDisclosure } from '../components/GuideDisclosure';
import { AppAlert as Alert } from '../lib/dialogs';
import { tickHaptic } from '../lib/liquid';
import { GUIDE_FAQ, GUIDE_SECTIONS, type GuideBlock, type GuideFaq, type GuideSection } from '../lib/guideContent';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Guide'>;

const SUPPORT_EMAIL = 'support.drink2@gmail.com';

/** Plain text of a section, for search. */
function blockText(block: GuideBlock) {
  switch (block.type) {
    case 'bullets':
    case 'steps': return block.items.join(' ');
    case 'pairs': return block.rows.map((row) => row.join(' ')).join(' ');
    default: return block.text;
  }
}
const sectionText = (section: GuideSection) => [section.title, section.summary, ...section.blocks.map(blockText)].join(' ').replace(/\*\*/g, '').toLowerCase();
const faqText = (item: GuideFaq) => `${item.q} ${item.a}`.toLowerCase();
const matches = (haystack: string, words: string[]) => words.every((word) => haystack.includes(word));

function toggleIn<T>(set: Set<T>, key: T) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}

export function GuideScreen({ navigation }: Props) {
  const [query, setQuery] = useState('');
  const [openSections, setOpenSections] = useState<Set<string>>(() => new Set());
  const [openFaq, setOpenFaq] = useState<Set<number>>(() => new Set());

  const index = useMemo(() => ({
    sections: GUIDE_SECTIONS.map((section) => ({ section, text: sectionText(section) })),
    faq: GUIDE_FAQ.map((item, position) => ({ item, position, text: faqText(item) })),
  }), []);
  const words = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const searching = words.length > 0;
  const sections = searching ? index.sections.filter((entry) => matches(entry.text, words)).map((entry) => entry.section) : GUIDE_SECTIONS;
  const faq = searching ? index.faq.filter((entry) => matches(entry.text, words)) : index.faq;
  const nothing = searching && !sections.length && !faq.length;

  const toggleSection = useCallback((id: string) => {
    tickHaptic();
    setOpenSections((current) => toggleIn(current, id));
  }, []);
  const toggleFaq = useCallback((position: number) => {
    tickHaptic();
    setOpenFaq((current) => toggleIn(current, position));
  }, []);

  const contactSupport = () => {
    void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
      Alert.alert('Could not open email', `You can reach us at ${SUPPORT_EMAIL}.`);
    });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Entrance distance={8}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.back} />
          <Text accessibilityRole="header" style={styles.title}>Guide</Text>
        </Entrance>

        <Entrance delay={60}>
          <View style={styles.search}>
            <Ionicons color={colors.faint} name="search" size={16} />
            <TextInput
              accessibilityLabel="Search the guide"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="never"
              onChangeText={setQuery}
              placeholder="Search"
              placeholderTextColor={colors.faint}
              returnKeyType="search"
              selectionColor={colors.ink}
              style={styles.searchInput}
              value={query}
            />
            {query ? <IconButton accessibilityLabel="Clear search" color={colors.faint} hitSlop={6} name="close-circle" onPress={() => setQuery('')} size={17} style={styles.clear} /> : null}
          </View>
        </Entrance>

        <Entrance delay={120}>
          {nothing ? <View style={styles.empty}>
            <Text accessibilityLiveRegion="polite" style={styles.emptyText}>Nothing for “{query.trim()}”.</Text>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setQuery('')}>
              <Text style={styles.link}>Clear search</Text>
            </Pressable>
          </View> : null}

          {sections.length ? <View style={styles.group}>
            {sections.map((section) => (
              <SectionRow key={section.id} onToggle={() => toggleSection(section.id)} open={searching || openSections.has(section.id)} section={section} />
            ))}
          </View> : null}

          {faq.length ? <>
            <Text accessibilityRole="header" style={styles.label}>FAQ</Text>
            <View style={styles.group}>
              {faq.map(({ item, position }) => (
                <FaqRow key={position} item={item} onToggle={() => toggleFaq(position)} open={searching || openFaq.has(position)} />
              ))}
            </View>
          </> : null}

          {!searching ? <Pressable accessibilityHint="Opens your email app" accessibilityRole="button" onPress={contactSupport} style={({ pressed }) => [styles.footer, pressed && styles.pressed]}>
            <Text style={styles.footerText}>Still stuck? <Text style={styles.link}>Email support</Text></Text>
          </Pressable> : null}
        </Entrance>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, open, hint, onToggle, children }: { label: string; open: boolean; hint?: string; onToggle: () => void; children: React.ReactNode }) {
  // Rows that come back after a search arrive with a still crossfade, never a second entrance.
  const pick = useEnteringPicker();
  return (
    <Reanimated.View entering={pick(undefined)} style={styles.row}>
      <Pressable
        accessibilityHint={open ? undefined : hint}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={({ pressed }) => [styles.rowHead, pressed && styles.pressed]}
      >
        <Text style={styles.rowTitle}>{label}</Text>
        <SpringChevron color={colors.faint} open={open} size={15} style={styles.chevron} />
      </Pressable>
      <SpringDisclosure open={open}>
        <View style={styles.rowBody}>{children}</View>
      </SpringDisclosure>
    </Reanimated.View>
  );
}

function SectionRow({ section, open, onToggle }: { section: GuideSection; open: boolean; onToggle: () => void }) {
  return (
    <Row hint={section.summary} label={section.title} onToggle={onToggle} open={open}>
      {section.blocks.map((block, position) => <Block key={position} block={block} />)}
    </Row>
  );
}

function FaqRow({ item, open, onToggle }: { item: GuideFaq; open: boolean; onToggle: () => void }) {
  return (
    <Row label={item.q} onToggle={onToggle} open={open}>
      <Text style={styles.para}>{item.a}</Text>
    </Row>
  );
}

/** Renders **bold** runs inside a paragraph. */
function Rich({ text, style }: { text: string; style: object }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <Text style={style}>{parts.map((part, position) => position % 2 ? <Text key={position} style={styles.strong}>{part}</Text> : part)}</Text>;
}

function Block({ block }: { block: GuideBlock }) {
  switch (block.type) {
    case 'sub':
      return <Text accessibilityRole="header" style={styles.sub}>{block.text}</Text>;
    case 'p':
      return <Rich style={styles.para} text={block.text} />;
    case 'tip':
      return <Rich style={styles.tip} text={`**Tip** · ${block.text}`} />;
    case 'bullets':
    case 'steps':
      return <View style={styles.list}>
        {block.items.map((item, position) => <View key={position} style={styles.listRow}>
          <Text style={styles.marker}>{block.type === 'steps' ? `${position + 1}.` : '–'}</Text>
          <Rich style={styles.listText} text={item} />
        </View>)}
      </View>;
    case 'pairs':
      return <View style={styles.list}>
        {block.rows.map(([label, value]) => <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={styles.pairRow}>
          <Text style={styles.pairLabel}>{label}</Text>
          <Text style={styles.pairValue}>{value}</Text>
        </View>)}
      </View>;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 48 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 34, lineHeight: 42, letterSpacing: -1.4, marginTop: 20 },

  search: { height: 44, borderRadius: 12, backgroundColor: colors.surface, paddingLeft: 14, paddingRight: 2, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20 },
  searchInput: { flex: 1, height: 44, color: colors.ink, fontFamily: fonts.regular, fontSize: 15, paddingVertical: 0 },
  clear: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },

  label: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.4, marginTop: 40, marginBottom: 4 },
  group: { marginTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowHead: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowTitle: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, letterSpacing: -.2 },
  chevron: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  rowBody: { paddingBottom: 20, paddingRight: 24 },

  sub: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, marginTop: 16 },
  para: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, marginTop: 6 },
  strong: { color: colors.ink, fontFamily: fonts.medium },
  tip: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21, marginTop: 12 },
  list: { gap: 6, marginTop: 8 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  marker: { minWidth: 14, color: colors.faint, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22 },
  listText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22 },
  pairRow: { flexDirection: 'row', gap: 14 },
  pairLabel: { width: 108, color: colors.ink, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 21 },
  pairValue: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21 },

  empty: { alignItems: 'flex-start', gap: 10, paddingVertical: 32 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 15 },
  link: { color: colors.ink, fontFamily: fonts.medium, textDecorationLine: 'underline' },

  footer: { marginTop: 40, paddingVertical: 8 },
  footerText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14 },
  pressed: { opacity: .5 },
});
