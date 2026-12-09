import { useEffect, useRef } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { Moment } from '../lib/moments';
import { useReducedMotion } from '../lib/motionPreferences';

export function MomentGallery({ posts, refreshing, onRefresh, onMore, onOpen, initialOffset, onOffset, topInset, bottomInset }: { posts: Moment[]; refreshing: boolean; onRefresh: () => void; onMore: () => void; onOpen: (post: Moment) => void; initialOffset: number; onOffset: (offset: number) => void; topInset: number; bottomInset: number }) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const size = (width - 20) / 3;
  return <FlatList keyboardShouldPersistTaps="handled" accessibilityLabel="Your moments gallery" data={posts} numColumns={3} keyExtractor={(post) => post.id}
    contentContainerStyle={[s.grid, { paddingTop: topInset + 4, paddingBottom: bottomInset + 12 }]} showsVerticalScrollIndicator={false} initialNumToRender={15} maxToRenderPerBatch={9} windowSize={5}
    refreshing={refreshing} onRefresh={onRefresh} progressViewOffset={topInset} onEndReached={onMore} onEndReachedThreshold={.8}
    contentOffset={{ x: 0, y: initialOffset }} onScroll={(event) => onOffset(event.nativeEvent.contentOffset.y)} scrollEventThrottle={32}
    renderItem={({ item, index }) => <GalleryTile post={item} index={index} size={size} onOpen={onOpen} reduced={reduced} />} />;
}
function GalleryTile({ post, index, size, onOpen, reduced }: { post: Moment; index: number; size: number; onOpen: (post: Moment) => void; reduced: boolean }) {
  const reveal = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { reveal.setValue(1); return; }
    const entrance = Animated.spring(reveal, { toValue: 1, delay: Math.min(index, 8) * 22, damping: 24, stiffness: 230, mass: .7, useNativeDriver: true });
    entrance.start(); return () => entrance.stop();
  }, [index, reduced, reveal]);
  return <Animated.View style={{ width: size, height: size * 1.25, padding: 2, opacity: reveal, transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }, { scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [.96, 1] }) }] }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open your ${post.kind} from ${new Date(post.published_at).toLocaleDateString()}${post.caption ? `: ${post.caption}` : ''}`} onPress={() => onOpen(post)} style={({ pressed }) => [s.tile, pressed && { transform: [{ scale: .97 }] }]}>
      <Image source={{ uri: post.thumbnail_url || post.media_url, cacheKey: post.thumbnail_url ? post.thumbnail_path : post.media_path }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory-disk" recyclingKey={post.id} />
      {post.kind === 'video' ? <View style={s.video}><Ionicons name="play" size={13} color="#FFFFFF" /></View> : null}
    </Pressable>
  </Animated.View>;
}
const s = StyleSheet.create({
  grid: { paddingHorizontal: 10, paddingTop: 4, paddingBottom: 12 },
  tile: { flex: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: '#F4F4F1' },
  video: { position: 'absolute', right: 7, bottom: 7, width: 24, height: 24, borderRadius: 12, backgroundColor: '#00000055', justifyContent: 'center', alignItems: 'center' },
});
