import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getEventPhotos, type EventPhoto } from '../lib/gallery';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventGallery'>;

export function EventGalleryScreen({ navigation, route }: Props) {
  const { eventId, eventTitle, canUpload } = route.params;
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setPhotos(await getEventPhotos(eventId));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [eventId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => navigation.goBack()} style={styles.headerButton}>
          <Ionicons color={colors.ink} name="arrow-back" size={21} />
        </Pressable>
        <Text style={styles.wordmark}>GALLERY</Text>
        {canUpload ? (
          <Pressable accessibilityLabel="Open event camera" hitSlop={12} onPress={() => navigation.navigate('EventCamera', { eventId })} style={styles.headerButton}>
            <Ionicons color={colors.ink} name="camera-outline" size={22} />
          </Pressable>
        ) : <View style={styles.headerButton} />}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl onRefresh={() => { setRefreshing(true); void load(); }} refreshing={refreshing} tintColor={colors.ink} />}
        showsVerticalScrollIndicator={false}
      >
        <Text numberOfLines={1} style={styles.eventTitle}>{eventTitle}</Text>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>Shared moments.</Text>
          <Text style={styles.count}>{photos.length.toString().padStart(2, '0')}</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.ink} style={styles.loader} />
        ) : photos.length ? (
          <View style={styles.grid}>
            {photos.map((photo, index) => (
              <Image
                accessibilityLabel={`Event photo ${index + 1}`}
                contentFit="cover"
                key={photo.id}
                source={{ uri: photo.signed_url }}
                style={styles.photo}
                transition={180}
              />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}><Ionicons color={colors.inverse} name="images-outline" size={23} /></View>
            <Text style={styles.emptyTitle}>No photos yet</Text>
            <Text style={styles.emptyText}>{canUpload ? 'Open the DRINK camera and capture the first moment.' : 'The host and bartenders can add photos here.'}</Text>
          </View>
        )}
      </ScrollView>

      {canUpload ? (
        <View style={styles.footer}>
          <Pressable onPress={() => navigation.navigate('EventCamera', { eventId })} style={({ pressed }) => [styles.cameraButton, pressed && styles.pressed]}>
            <Ionicons color={colors.inverse} name="camera" size={20} />
            <Text style={styles.cameraText}>Take a photo</Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 },
  content: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 22, paddingBottom: 112 },
  eventTitle: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', marginHorizontal: 6 },
  titleRow: { marginHorizontal: 6, marginTop: 10, marginBottom: 25, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 35, letterSpacing: -1.5 },
  count: { color: colors.faint, fontFamily: fonts.medium, fontSize: 12 },
  loader: { marginTop: 70 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  photo: { width: '49.3%', aspectRatio: 0.82, borderRadius: 16, backgroundColor: colors.surface },
  empty: { alignItems: 'center', paddingTop: 70, paddingHorizontal: 32 },
  emptyIcon: { width: 54, height: 54, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, marginTop: 18 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 7 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 18, backgroundColor: colors.canvas },
  cameraButton: { height: 58, borderRadius: 21, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  cameraText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  pressed: { opacity: .65 },
});
