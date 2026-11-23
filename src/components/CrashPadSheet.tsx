import type { ReactNode, RefObject } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetGrip, SmoothModal } from './SmoothModal';
import { useKeyboardInset } from './useKeyboardInset';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  kicker?: string;
  title: string;
  children: ReactNode;
  /** Pinned under the scroll area (above the keyboard), e.g. a Save button. */
  footer?: ReactNode;
  scrollRef?: RefObject<ScrollViewInstance | null>;
};

/**
 * The Stayover slide-up sheet: grip, scrim, spring-in from SmoothModal. The heading scrolls with the
 * content (nothing sticky), and the sheet shrinks above the keyboard so fields are never covered.
 */
export function CrashPadSheet({ visible, onClose, kicker, title, children, footer, scrollRef }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { height } = useWindowDimensions();
  const dismiss = () => { Keyboard.dismiss(); onClose(); };
  // With the keyboard up, keep a comfortable gap between it and the footer button (or last field).
  const bottomPad = keyboard ? KEYBOARD_GAP : Math.max(insets.bottom, 14) + 4;
  return <SmoothModal motion="sheet" onRequestClose={dismiss} scrimColor={colors.scrim} statusBarTranslucent visible={visible}>
    <View style={[s.host, { paddingBottom: keyboard }]}>
      <Pressable accessibilityLabel="Close sheet" onPress={dismiss} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { maxHeight: Math.max(220, height - keyboard - insets.top - 10), paddingBottom: bottomPad }]}>
        <SheetGrip style={s.grip} />
        <ScrollView bounces={false} contentContainerStyle={s.content} keyboardDismissMode="none" keyboardShouldPersistTaps="handled" ref={scrollRef} showsVerticalScrollIndicator={false} style={s.scroll}>
          <View style={s.head}>
            <View style={s.headCopy}>
              {kicker ? <Text style={s.kicker}>{kicker}</Text> : null}
              <Text accessibilityRole="header" style={s.title}>{title}</Text>
            </View>
            <Pressable accessibilityLabel="Close" accessibilityRole="button" hitSlop={8} onPress={dismiss} style={({ pressed }) => [s.close, pressed && s.closePressed]}><Ionicons color={colors.ink} name="close" size={19} /></Pressable>
          </View>
          {children}
        </ScrollView>
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </View>
    </View>
  </SmoothModal>;
}

const KEYBOARD_GAP = 18;

const s = StyleSheet.create({
  host: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingTop: 10, boxShadow: '0 -6px 24px rgba(0, 0, 0, 0.10)' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 6 },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: 22, paddingBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingTop: 10, marginBottom: 4 },
  headCopy: { flex: 1, minWidth: 0 },
  kicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 38, letterSpacing: -1.2, marginTop: 3 },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  closePressed: { backgroundColor: colors.surfacePressed },
  footer: { paddingHorizontal: 22, paddingTop: 8 },
});
