import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LIQUID } from '../lib/liquid';
import { STICKER_EMOJI, STICKER_STYLES, STICKER_TEXT_MAX, type MomentSticker } from '../lib/momentStickers';
import { useReducedMotion } from '../lib/motionPreferences';
import { fonts } from '../theme';
import { TransformLayer } from './MomentPollSticker';

const LABEL_GRADIENTS: Record<string, [string, string]> = {
  sunset: ['#FF3C83', '#FFB347'], ocean: ['#5B3CF5', '#28C8F0'], lime: ['#00B37A', '#A6E84B'], ink: ['#11110F', '#3A3A36'],
};
const NEON: [string, string, string] = ['#FF3C83', '#7B5CFF', '#28C8F0'];

/** One sticker, drawn at its natural size (the layer around it scales and turns it). */
export function StickerView({ sticker }: { sticker: Pick<MomentSticker, 'kind' | 'value' | 'style'> }) {
  if (sticker.kind === 'emoji') return <Text allowFontScaling={false} style={s.emoji}>{sticker.value}</Text>;
  if (sticker.kind === 'time') {
    const [time, day] = sticker.value.split(' · ');
    const dark = sticker.style === 'dark';
    const glass = sticker.style === 'glass';
    return <View style={[s.time, dark && s.timeDark, glass && s.timeGlass]}>
      <Text allowFontScaling={false} style={[s.timeText, (dark || glass) && s.light]}>{time}</Text>
      {day ? <Text allowFontScaling={false} style={[s.timeDay, (dark || glass) && s.lightMuted]}>{day.toUpperCase()}</Text> : null}
    </View>;
  }
  if (sticker.kind === 'label') {
    return <LinearGradient colors={LABEL_GRADIENTS[sticker.style] ?? LABEL_GRADIENTS.sunset} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.label}>
      <Text allowFontScaling={false} style={s.labelText}>{sticker.value}</Text>
    </LinearGradient>;
  }
  // Text.
  if (sticker.style === 'neon') return <LinearGradient colors={NEON} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.textBox}>
    <Text allowFontScaling={false} style={[s.text, s.light]}>{sticker.value}</Text>
  </LinearGradient>;
  return <View style={[s.textBox, sticker.style === 'ink' && s.textInk, sticker.style === 'clear' && s.textClear]}>
    <Text allowFontScaling={false} style={[s.text, sticker.style !== 'pill' && s.light, sticker.style === 'clear' && s.textShadow]}>{sticker.value}</Text>
  </View>;
}

/** The next style in a sticker's cycle (tapping a time or label sticker). */
export const nextStickerStyle = (sticker: MomentSticker) => {
  const styles = STICKER_STYLES[sticker.kind];
  return styles[(styles.indexOf(sticker.style) + 1) % styles.length] ?? styles[0];
};

// ---- On the draft ------------------------------------------------------------------------------------------

/** A sticker on the draft photo: drag, pinch, twist, bin; a tap edits text or changes the colour. */
export function DraftStickerLayer({ sticker, box, onChange, onTap, onRemove, onDragging }: {
  sticker: MomentSticker; box: { top: number; left: number; width: number; height: number };
  onChange: (next: MomentSticker) => void; onTap: () => void; onRemove: () => void; onDragging: (dragging: boolean) => void;
}) {
  return <TransformLayer
    box={box} hint={sticker.kind === 'text' ? 'Drag to move, pinch and twist with two fingers, tap to edit.' : 'Drag to move, pinch and twist with two fingers, tap to change its colour.'}
    label={`${sticker.kind} sticker: ${sticker.value}`} maxScale={3} minScale={.3}
    onChange={(next) => onChange({ ...sticker, ...next })} onDragging={onDragging} onRemove={onRemove} onTap={onTap}
    transform={{ x: sticker.x, y: sticker.y, scale: sticker.scale, rotation: sticker.rotation }}
  >
    <StickerView sticker={sticker} />
  </TransformLayer>;
}

// ---- In the feed ------------------------------------------------------------------------------------------

/** A moment's stickers, exactly where they were left. `frame` is the media's box on the card. */
export function FeedStickerLayer({ stickers, frame }: { stickers: MomentSticker[]; frame: { top: number; bottom: number } }) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  return <View onLayout={(event) => setBox({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })} pointerEvents="none" style={[s.feedLayer, frame]}>
    {box ? stickers.map((sticker) => <PlacedSticker box={box} key={sticker.id} sticker={sticker} />) : null}
  </View>;
}
function PlacedSticker({ sticker, box }: { sticker: MomentSticker; box: { width: number; height: number } }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return <View
    onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setSize((was) => was.width === width && was.height === height ? was : { width, height }); }}
    style={{ position: 'absolute', opacity: size.width ? 1 : 0, left: sticker.x * box.width - size.width / 2, top: sticker.y * box.height - size.height / 2, transform: [{ rotate: `${sticker.rotation}rad` }, { scale: sticker.scale }] }}
  >
    <StickerView sticker={sticker} />
  </View>;
}

// ---- The picker --------------------------------------------------------------------------------------------

export type StickerChoice = { kind: 'poll' } | { kind: 'time' } | { kind: 'text' } | { kind: 'label'; value: string } | { kind: 'emoji'; value: string };

/** WhatsApp-style sticker tray: tools along the top (poll, time, text), then emoji. */
export function StickerPicker({ onPick, onClose, hasPoll }: { onPick: (choice: StickerChoice) => void; onClose: () => void; hasPoll: boolean }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const rise = useSharedValue(reduced ? 0 : 1);
  useEffect(() => { rise.value = reduced ? 0 : withSpring(0, LIQUID.sheet); }, [reduced, rise]);
  const tray = useAnimatedStyle(() => ({ transform: [{ translateY: rise.value * height * .5 }] }));
  return <View style={s.pickerHost}>
    <Pressable accessibilityLabel="Close stickers" onPress={onClose} style={StyleSheet.absoluteFill} />
    <Reanimated.View style={[s.tray, { maxHeight: height * .62, paddingBottom: Math.max(insets.bottom, 12) + 8 }, tray]}>
      <View style={s.grip} />
      <ScrollView contentContainerStyle={s.trayContent} showsVerticalScrollIndicator={false}>
        <View style={s.tools}>
          <Tool icon="stats-chart" label={hasPoll ? 'Edit poll' : 'Poll'} onPress={() => onPick({ kind: 'poll' })} />
          <Tool icon="time-outline" label="Time" onPress={() => onPick({ kind: 'time' })} />
          <Tool icon="text" label="Text" onPress={() => onPick({ kind: 'text' })} />
        </View>
        <Text style={s.section}>Emoji</Text>
        <View style={s.emojiGrid}>
          {STICKER_EMOJI.map((value) => <Pressable accessibilityLabel={`Add ${value} sticker`} accessibilityRole="button" key={value} onPress={() => onPick({ kind: 'emoji', value })} style={({ pressed }) => [s.emojiCell, pressed && s.pressed]}>
            <Text allowFontScaling={false} style={s.emojiPick}>{value}</Text>
          </Pressable>)}
        </View>
      </ScrollView>
    </Reanimated.View>
  </View>;
}
function Tool({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.tool, pressed && s.pressed]}>
    <View style={s.toolIcon}><Ionicons color="#FFFFFF" name={icon} size={22} /></View>
    <Text style={s.toolText}>{label}</Text>
  </Pressable>;
}

// ---- Text editor -------------------------------------------------------------------------------------------

/** Typing a text sticker, with its four styles along the bottom. */
export function TextStickerEditor({ initial, onDone, onCancel }: { initial: MomentSticker | null; onDone: (value: string, style: string) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(initial?.value ?? '');
  const [style, setStyle] = useState(initial?.style || 'pill');
  const ready = value.trim().length > 0;
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.editor}>
    <Pressable accessibilityLabel="Cancel" onPress={onCancel} style={StyleSheet.absoluteFill} />
    <View pointerEvents="box-none" style={[s.editorTop, { paddingTop: insets.top + 10 }]}>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onCancel} style={s.editorTextButton}><Text style={s.editorTextLabel}>Cancel</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={() => onDone(value.trim(), style)} style={[s.done, !ready && s.doneOff]}>
        <Text style={s.doneText}>Done</Text>
      </Pressable>
    </View>
    <View pointerEvents="box-none" style={s.editorCenter}>
      <View style={[s.textBox, style === 'ink' && s.textInk, style === 'clear' && s.textClear, style === 'neon' && s.textNeonBase]}>
        {style === 'neon' ? <LinearGradient colors={NEON} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} /> : null}
        <TextInput
          accessibilityLabel="Sticker text" autoFocus maxLength={STICKER_TEXT_MAX} multiline onChangeText={setValue} placeholder="Type something"
          placeholderTextColor={style === 'pill' ? '#11110F66' : '#FFFFFF99'} selectionColor={style === 'pill' ? '#11110F' : '#FFFFFF'}
          style={[s.text, s.textInput, style !== 'pill' && s.light, style === 'clear' && s.textShadow]} textAlign="center" value={value}
        />
      </View>
    </View>
    <View pointerEvents="box-none" style={[s.styleRow, { paddingBottom: Math.max(insets.bottom, 12) + 14 }]}>
      {STICKER_STYLES.text.map((key) => <Pressable accessibilityLabel={`${key} style`} accessibilityRole="radio" accessibilityState={{ checked: style === key }} key={key} onPress={() => setStyle(key)} style={[s.styleChip, style === key && s.styleChipOn]}>
        {key === 'neon' ? <LinearGradient colors={NEON} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.styleSwatch} /> : <View style={[s.styleSwatch, { backgroundColor: key === 'pill' ? '#FFFFFF' : key === 'ink' ? '#11110F' : 'transparent', borderWidth: key === 'clear' ? 1.5 : 0, borderColor: '#FFFFFF' }]} />}
      </Pressable>)}
    </View>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  emoji: { fontSize: 72, lineHeight: 86, textAlign: 'center' },
  time: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', shadowColor: '#000', shadowOpacity: .2, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  timeDark: { backgroundColor: '#11110F' },
  timeGlass: { backgroundColor: '#FFFFFF2E', borderWidth: 1.5, borderColor: '#FFFFFF80', shadowOpacity: 0, elevation: 0 },
  timeText: { color: '#11110F', fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  timeDay: { color: '#6F706B', fontFamily: fonts.bold, fontSize: 11, letterSpacing: 2.4, marginTop: 1 },
  light: { color: '#FFFFFF' },
  lightMuted: { color: '#FFFFFFB3' },
  label: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 12, transform: [{ rotate: '-3deg' }] },
  labelText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 20, letterSpacing: 1.2 },
  textBox: { maxWidth: 280, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 14, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  textInk: { backgroundColor: '#11110F' },
  textClear: { backgroundColor: 'transparent' },
  textNeonBase: { backgroundColor: '#7B5CFF' },
  text: { color: '#11110F', fontFamily: fonts.bold, fontSize: 22, lineHeight: 28, textAlign: 'center' },
  textShadow: { textShadowColor: '#000000A6', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  textInput: { padding: 0, minWidth: 120 },
  feedLayer: { position: 'absolute', left: 0, right: 0, zIndex: 5, elevation: 5 },
  pickerHost: { ...StyleSheet.absoluteFill, zIndex: 40, elevation: 40, justifyContent: 'flex-end', backgroundColor: '#00000059' },
  tray: { borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: '#1B1B19', paddingTop: 10 },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF40', marginBottom: 8 },
  trayContent: { paddingHorizontal: 18, paddingBottom: 6 },
  tools: { flexDirection: 'row', gap: 10, marginTop: 6 },
  tool: { flex: 1, height: 86, borderRadius: 20, backgroundColor: '#FFFFFF12', alignItems: 'center', justifyContent: 'center', gap: 8 },
  toolIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  toolText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 13 },
  section: { color: '#FFFFFF99', fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginTop: 22, marginBottom: 12 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  labelPreview: { transform: [{ scale: .78 }], marginHorizontal: -10, marginVertical: -4 },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  emojiCell: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  emojiPick: { fontSize: 30 },
  pressed: { opacity: .55 },
  editor: { ...StyleSheet.absoluteFill, zIndex: 40, elevation: 40, backgroundColor: '#000000B3' },
  editorTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  editorTextButton: { minWidth: 72, height: 40, justifyContent: 'center' },
  editorTextLabel: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15 },
  done: { minWidth: 72, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneOff: { opacity: .35 },
  doneText: { color: '#111B21', fontFamily: fonts.semibold, fontSize: 15 },
  editorCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  styleRow: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
  styleChip: { width: 42, height: 42, borderRadius: 21, padding: 4, borderWidth: 2, borderColor: '#00000000' },
  styleChipOn: { borderColor: '#FFFFFF' },
  styleSwatch: { flex: 1, borderRadius: 15 },
});
