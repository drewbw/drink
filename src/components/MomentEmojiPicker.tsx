import { useContext, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { MomentSheet, momentSheetStyles as s } from './MomentSheets';
import catalog from '../../assets/moments/emoji-catalog.json';
import { ModalTransitionContext } from '../lib/modalTransition';

export function MomentEmojiPicker({ close, onPick }: { close: () => void; onPick: (emoji: string) => void }) {
  const [search, setSearch] = useState('');
  const transitioning = useContext(ModalTransitionContext);
  const matches = useMemo(() => {
    const words = search.toLocaleLowerCase().trim().split(/\s+/);
    return catalog.filter(item => words.every(word => `${item.name} ${item.group} ${item.emoji}`.toLocaleLowerCase().includes(word)));
  }, [search]);
  return <MomentSheet title="Emoji" close={close} scroll={false}>
    <TextInput accessibilityLabel="Search all emoji" placeholder="Search emoji" value={search} onChangeText={setSearch} style={s.input} autoCorrect={false} />
    <FlatList data={matches} numColumns={7} keyExtractor={item => item.emoji} style={{ height: 380, flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={8} maxToRenderPerBatch={6} windowSize={transitioning ? 1 : 3} getItemLayout={(_data, index) => ({ length: 48, offset: 48 * index, index })} renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.name} onPress={() => onPick(item.emoji)} style={{ flex: 1, maxWidth: '14.2857%', height: 48, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 27 }}>{item.emoji}</Text></Pressable>} ListEmptyComponent={<View><Text style={s.empty}>No emoji found</Text></View>} />
  </MomentSheet>;
}
