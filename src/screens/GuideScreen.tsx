import { useCallback, useMemo, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { useEnteringPicker } from '../components/ScreenMotion';
import { SpringChevron, SpringDisclosure } from '../components/GuideDisclosure';
import { AppAlert as Alert } from '../lib/dialogs';
import { tickHaptic } from '../lib/liquid';
import { GUIDE_FAQ, GUIDE_SECTIONS, type GuideBlock, type GuideFaq, type GuideSection } from '../lib/guideContent';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Guide'>;

const FAQ_ID = 'faq';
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

export function GuideScreen({ navigation }: Props) {
  const [query, setQuery] = useState('');
  const [openSections, setOpenSections] = useState<Set<string>>(() => new Set());
  const [openFaq, setOpenFaq] = useState<Set<number>>(() => new Set());
  const scroll = useRef<ScrollViewInstance>(null);
  const bodyTop = useRef(0);
  const listTop = useRef(0);
  const faqTop = useRef(0);
  const sectionTops = useRef(new Map<string, number>());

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
    setOpenSections((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const toggleFaq = useCallback((position: number) => {
    tickHaptic();
    setOpenFaq((current) => {
      const next = new Set(current);
      if (next.has(position)) next.delete(position); else next.add(position);
      return next;
    });
  }, []);

  const jumpTo = (id: string) => {
    if (id === FAQ_ID) {
      scroll.current?.scrollTo({ y: Math.max(0, bodyTop.current + faqTop.current - 12), animated: true });
      return;
    }
    setOpenSections((current) => current.has(id) ? current : new Set(current).add(id));
    const top = sectionTops.current.get(id);
    if (top != null) scroll.current?.scrollTo({ y: Math.max(0, bodyTop.current + listTop.current + top - 12), animated: true });
  };

  const contactSupport = () => {
    void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
      Alert.alert('Could not open email', `You can reach us at ${SUPPORT_EMAIL}.`);
    });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* The header scrolls away with the page, like the rest of the app. */}
        <Entrance distance={8}>
          <View style={styles.header}>
            <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
            <Text style={styles.wordmark}>GUIDE</Text>
            <View style={styles.headerButton} />
          </View>
        </Entrance>

        <Entrance delay={40}>
          <View style={styles.hero}>
            <View style={styles.heroIcon}><WiggleIcon color={colors.inverse} name="information-circle-outline" size={24} /></View>
            <Text style={styles.eyebrow}>THE GUIDE</Text>
            <Text accessibilityRole="header" style={styles.title}>How drink2 works.</Text>
            <Text style={styles.lede}>Everything you can do, from your first order to running the bar and hosting the night after.</Text>
          </View>
        </Entrance>

        <Entrance delay={90}>
          <View style={styles.search}>
            <Ionicons color={colors.muted} name="search" size={18} />
            <TextInput
              accessibilityLabel="Search the guide"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="never"
              onChangeText={setQuery}
              placeholder="Search the guide"
              placeholderTextColor={colors.faint}
              returnKeyType="search"
              selectionColor={colors.ink}
              style={styles.searchInput}
              value={query}
            />
            {query ? <IconButton accessibilityLabel="Clear search" color={colors.muted} hitSlop={6} name="close-circle" onPress={() => setQuery('')} size={19} style={styles.clearButton} /> : null}
          </View>
        </Entrance>

        {!searching ? <Entrance delay={130}>
          <Text accessibilityRole="header" style={styles.label}>TOPICS</Text>
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.chipScroller} contentContainerStyle={styles.chips}>
            {GUIDE_SECTIONS.map((section) => (
              <SpringPressable key={section.id} accessibilityLabel={`Jump to ${section.title}`} accessibilityRole="button" containerStyle={styles.chipWrap} onPress={() => jumpTo(section.id)} scaleTo={.94} style={styles.chip}>
                <WiggleIcon color={colors.ink} name={section.icon} size={15} />
                <Text style={styles.chipText}>{section.chip}</Text>
              </SpringPressable>
            ))}
            <SpringPressable accessibilityLabel="Jump to questions" accessibilityRole="button" containerStyle={styles.chipWrap} onPress={() => jumpTo(FAQ_ID)} scaleTo={.94} style={[styles.chip, styles.chipInk]}>
              <WiggleIcon color={colors.inverse} name="help-circle-outline" size={15} />
              <Text style={[styles.chipText, styles.chipTextInk]}>FAQ</Text>
            </SpringPressable>
          </ScrollView>
        </Entrance> : null}

        <View onLayout={(event) => { bodyTop.current = event.nativeEvent.layout.y; }}>
        <Entrance delay={170}>
          {searching ? <Text accessibilityLiveRegion="polite" style={styles.resultCount}>
            {nothing ? 'No matches' : `${sections.length + faq.length} ${sections.length + faq.length === 1 ? 'match' : 'matches'}`}
          </Text> : null}
          {nothing ? <View style={styles.empty}>
            <View style={styles.emptyIcon}><WiggleIcon color={colors.ink} name="search-outline" size={20} /></View>
            <Text accessibilityRole="header" style={styles.emptyTitle}>Nothing for “{query.trim()}”.</Text>
            <Text style={styles.emptyText}>Try another word, like “coffee”, “bartender” or “Wi-Fi”.</Text>
            <SpringPressable accessibilityRole="button" containerStyle={styles.emptyButtonWrap} onPress={() => setQuery('')} style={styles.emptyButton}>
              <Text style={styles.emptyButtonText}>Clear search</Text>
            </SpringPressable>
          </View> : null}

          <View onLayout={(event) => { listTop.current = event.nativeEvent.layout.y; }} style={styles.list}>
            {sections.map((section) => (
              <SectionCard
                key={section.id}
                onLayoutTop={(y) => sectionTops.current.set(section.id, y)}
                onToggle={() => toggleSection(section.id)}
                open={searching || openSections.has(section.id)}
                section={section}
              />
            ))}
          </View>

          {faq.length ? <View onLayout={(event) => { faqTop.current = event.nativeEvent.layout.y; }} style={styles.faq}>
            <Text style={styles.label}>FAQ</Text>
            <Text accessibilityRole="header" style={styles.faqTitle}>Questions people ask.</Text>
            <View style={styles.faqGroup}>
              {faq.map(({ item, position }, row) => (
                <FaqRow key={position} first={row === 0} item={item} onToggle={() => toggleFaq(position)} open={searching || openFaq.has(position)} />
              ))}
            </View>
          </View> : null}

          {!searching ? <View style={styles.footer}>
            <Text accessibilityRole="header" style={styles.footerTitle}>Still stuck?</Text>
            <Text style={styles.footerText}>Send us a note and we’ll help. Ideas for drink2 are welcome too.</Text>
            <SpringPressable accessibilityHint="Opens your email app" accessibilityRole="button" containerStyle={styles.supportWrap} onPress={contactSupport} style={styles.support}>
              <WiggleIcon color={colors.inverse} name="mail-outline" size={18} />
              <Text style={styles.supportText}>Email support</Text>
            </SpringPressable>
          </View> : null}
        </Entrance>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionCard({ section, open, onToggle, onLayoutTop }: { section: GuideSection; open: boolean; onToggle: () => void; onLayoutTop: (y: number) => void }) {
  // Cards that come back after a search arrive with a still crossfade, never a second entrance.
  const pick = useEnteringPicker();
  return (
    <Reanimated.View entering={pick(undefined)} onLayout={(event) => onLayoutTop(event.nativeEvent.layout.y)} style={styles.card}>
      <SpringPressable
        accessibilityHint={open ? 'Collapses this topic' : section.summary}
        accessibilityLabel={section.title}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        scaleTo={.985}
        style={styles.cardHead}
      >
        <View style={styles.cardIcon}><WiggleIcon color={colors.inverse} name={section.icon} size={19} /></View>
        <View style={styles.cardCopy}>
          <Text accessibilityRole="header" style={styles.cardTitle}>{section.title}</Text>
          <Text numberOfLines={2} style={styles.cardSummary}>{section.summary}</Text>
        </View>
        <SpringChevron color={colors.ink} open={open} style={styles.chevron} />
      </SpringPressable>
      <SpringDisclosure open={open}>
        <View style={styles.cardBody}>
          {section.blocks.map((block, position) => <Block key={position} block={block} />)}
        </View>
      </SpringDisclosure>
    </Reanimated.View>
  );
}

function FaqRow({ item, open, first, onToggle }: { item: GuideFaq; open: boolean; first: boolean; onToggle: () => void }) {
  const pick = useEnteringPicker();
  return (
    <Reanimated.View entering={pick(undefined)} style={[styles.faqRow, !first && styles.faqRule]}>
      <Pressable
        accessibilityLabel={item.q}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={({ pressed }) => [styles.faqHead, pressed && styles.pressed]}
      >
        <Text style={styles.faqQ}>{item.q}</Text>
        <SpringChevron color={colors.muted} open={open} size={16} style={styles.chevron} />
      </Pressable>
      <SpringDisclosure open={open}>
        <Text style={styles.faqA}>{item.a}</Text>
      </SpringDisclosure>
    </Reanimated.View>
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
      return <View style={styles.tip}>
        <Ionicons color={colors.ink} name="bulb-outline" size={16} style={styles.tipIcon} />
        <Rich style={styles.tipText} text={block.text} />
      </View>;
    case 'bullets':
      return <View style={styles.bullets}>
        {block.items.map((item, position) => <View key={position} style={styles.bulletRow}>
          <View style={styles.dot} />
          <Rich style={styles.bulletText} text={item} />
        </View>)}
      </View>;
    case 'steps':
      return <View style={styles.bullets}>
        {block.items.map((item, position) => <View key={position} style={styles.bulletRow}>
          <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{position + 1}</Text></View>
          <Rich style={styles.bulletText} text={item} />
        </View>)}
      </View>;
    case 'pairs':
      return <View style={styles.pairs}>
        {block.rows.map(([label, value], position) => <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={[styles.pairRow, position > 0 && styles.pairRule]}>
          <Text style={styles.pairLabel}>{label}</Text>
          <Text style={styles.pairValue}>{value}</Text>
        </View>)}
      </View>;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -4 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.3 },
  hero: { paddingTop: 26, paddingBottom: 22 },
  heroIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  eyebrow: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 36, lineHeight: 46, letterSpacing: -1.6, marginTop: 8 },
  lede: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, marginTop: 10, maxWidth: 330 },
  search: { minHeight: 54, borderRadius: 17, backgroundColor: colors.surface, paddingLeft: 17, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, minHeight: 54, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, paddingVertical: 0 },
  clearButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 26, marginBottom: 12 },
  chipScroller: { marginHorizontal: -24 },
  chips: { paddingHorizontal: 24, gap: 8 },
  chipWrap: { alignSelf: 'auto' },
  chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.surface },
  chipInk: { backgroundColor: colors.ink },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  chipTextInk: { color: colors.inverse },
  resultCount: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 24, textTransform: 'uppercase' },
  list: { gap: 10, marginTop: 22 },
  card: { borderRadius: 22, backgroundColor: colors.surface, overflow: 'hidden' },
  cardHead: { minHeight: 76, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 14 },
  cardIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  cardCopy: { flex: 1 },
  cardTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.3 },
  cardSummary: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 3 },
  chevron: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  cardBody: { paddingHorizontal: 18, paddingBottom: 20, paddingTop: 2 },
  sub: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13, letterSpacing: -.1, marginTop: 16, marginBottom: 2 },
  para: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21, marginTop: 8 },
  strong: { color: colors.ink, fontFamily: fonts.semibold },
  tip: { flexDirection: 'row', gap: 10, borderRadius: 16, backgroundColor: colors.canvas, padding: 14, marginTop: 12 },
  tipIcon: { marginTop: 2 },
  tipText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 19 },
  bullets: { gap: 8, marginTop: 10 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.ink, marginTop: 8.5, marginLeft: 2 },
  bulletText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21 },
  stepNumber: { width: 21, height: 21, borderRadius: 11, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 0 },
  stepNumberText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 10 },
  pairs: { borderRadius: 16, backgroundColor: colors.canvas, paddingHorizontal: 14, marginTop: 12 },
  pairRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  pairRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  pairLabel: { width: 112, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  pairValue: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18 },
  faq: { marginTop: 18 },
  faqTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, lineHeight: 34, letterSpacing: -1.1, marginBottom: 14 },
  faqGroup: { borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 18 },
  faqRow: {},
  faqRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  faqHead: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  faqQ: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 19 },
  faqA: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, paddingBottom: 16, paddingRight: 28 },
  pressed: { opacity: .55 },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 20 },
  emptyIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 22, letterSpacing: -.8, marginTop: 16, textAlign: 'center' },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, marginTop: 6, textAlign: 'center' },
  emptyButtonWrap: { alignSelf: 'center', marginTop: 18 },
  emptyButton: { minHeight: 48, borderRadius: 24, paddingHorizontal: 22, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  footer: { alignItems: 'center', marginTop: 34, paddingTop: 28, borderTopWidth: 1, borderTopColor: colors.line },
  footerTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 22, letterSpacing: -.8 },
  footerText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, marginTop: 6, textAlign: 'center', maxWidth: 280 },
  supportWrap: { alignSelf: 'center', marginTop: 18 },
  support: { minHeight: 52, borderRadius: 26, paddingHorizontal: 22, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 10 },
  supportText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
