import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MomentSheet, momentSheetStyles as sheet } from './MomentSheets';
import { MOMENT_CAPTION_MAX } from '../lib/moments';
import { colors, fonts } from '../theme';

/**
 * Slide-up caption editor for the author's own moment. Keyboard clearance comes from
 * MomentSheet's useKeyboardInset padding (KeyboardAvoidingView is unreliable inside an
 * Android Modal), the same measurement the composer uses.
 */
export function MomentCaptionSheet({ initial, close, onSave }: { initial: string; close: () => void; onSave: (caption: string) => void }) {
  const [caption, setCaption] = useState(initial);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Focus after the sheet's entrance so the keyboard and sheet don't fight over layout.
  useEffect(() => { const timer = setTimeout(() => input.current?.focus(), 280); return () => clearTimeout(timer); }, []);
  const trimmed = caption.trim();
  const changed = trimmed !== initial.trim();
  const remaining = MOMENT_CAPTION_MAX - caption.length;
  const save = () => { if (!changed || remaining < 0) return; Keyboard.dismiss(); onSave(trimmed); };
  return <MomentSheet title="Edit caption" close={close} scroll={false}>
    <View style={c.field}>
      <TextInput ref={input} accessibilityLabel="Moment caption" value={caption} onChangeText={setCaption} maxLength={MOMENT_CAPTION_MAX} placeholder="Add a caption…" placeholderTextColor="#9A9A93" selectionColor={colors.ink} multiline style={c.input} />
      {caption ? <Pressable accessibilityRole="button" accessibilityLabel="Clear caption" hitSlop={8} onPress={() => setCaption('')} style={c.clear}><Ionicons name="close-circle" size={18} color="#B5B5AE" /></Pressable> : null}
    </View>
    <Text accessibilityLiveRegion="polite" style={[c.count, remaining <= 10 && c.countLow]}>{caption.length}/{MOMENT_CAPTION_MAX}</Text>
    <View style={c.actions}>
      <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); close(); }} style={c.cancel}><Text style={c.cancelText}>Cancel</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !changed }} disabled={!changed} onPress={save} style={[sheet.primary, c.save, !changed && { opacity: .35 }]}><Text style={sheet.primaryText}>Save</Text><Ionicons name="checkmark" size={18} color="#FFFFFF" /></Pressable>
    </View>
  </MomentSheet>;
}

const c = StyleSheet.create({
  field: { minHeight: 56, borderRadius: 18, paddingLeft: 16, paddingRight: 10, flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#F4F4F1' },
  input: { flex: 1, minHeight: 56, maxHeight: 140, paddingTop: 16, paddingBottom: 16, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, textAlignVertical: 'top' },
  clear: { width: 32, height: 56, alignItems: 'center', justifyContent: 'center' },
  count: { alignSelf: 'flex-end', marginTop: 8, marginRight: 4, fontFamily: fonts.medium, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  countLow: { color: '#C17036' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancel: { flex: 1, minHeight: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F4F1' },
  cancelText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  save: { flex: 1 },
});
