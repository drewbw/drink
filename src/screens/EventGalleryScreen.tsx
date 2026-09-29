import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { exportEventGallery, getEventPhotos, type EventPhoto } from '../lib/gallery';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';

type Props = NativeStackScreenProps<RootStackParamList, 'EventGallery'>;

export function EventGalleryScreen({ navigation, route }: Props) {
  const { eventId, eventTitle, canUpload } = route.params;
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(0);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setPhotos(await getEventPhotos(eventId));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [eventId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const downloadGallery = async () => {
    if (!photos.length || exporting) return;
    setExporting(true);
    setExported(0);
    try {
      // The screen may have stayed open longer than a storage URL's lifetime.
      const fresh = await getEventPhotos(eventId);
      setPhotos(fresh);
      if (!fresh.length) {
        Alert.alert('Gallery changed', 'There are no photos to download now.');
        return;
      }
      const total = await exportEventGallery(fresh, eventTitle, (done) => setExported(done));
      Alert.alert('Gallery downloaded', `${total} ${total === 1 ? 'photo was' : 'photos were'} saved in timestamp order.`);
    } catch {
      Alert.alert('Could not download gallery', 'Allow photo access, check your connection, and try again.');
    } finally {
      setExporting(false);
    }
  };

  if (loadError) return <LoadFailure onBack={() => navigation.goBack()} onRetry={() => { setLoading(true); void load(); }} />;
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>GALLERY</Text>
        {canUpload
          ? <IconButton accessibilityLabel="Open event camera" color={colors.ink} hitSlop={12} name="camera-outline" onPress={() => navigation.navigate('EventCamera', { eventId })} size={22} style={styles.headerButton} />
          : <View style={styles.headerButton} />}
      </View>

      <FlatList
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.content}
        data={loading ? [] : photos}
        keyExtractor={(photo) => photo.id}
        ListHeaderComponent={<>
          <Text numberOfLines={1} style={styles.eventTitle}>{eventTitle}</Text>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={styles.title}>Shared moments.</Text>
            <Text style={styles.count}>{photos.length.toString().padStart(2, '0')}</Text>
          </View>
          {photos.length ? <SpringPressable disabled={exporting} onPress={() => void downloadGallery()} style={[styles.downloadButton, exporting && styles.dimmed]}>
            {exporting ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="download-outline" size={18} />}
            <Text style={styles.downloadText}>{exporting ? `Saving ${exported} of ${photos.length}` : 'Download gallery'}</Text>
            {!exporting ? <Text style={styles.downloadMeta}>Original timestamps</Text> : null}
          </SpringPressable> : null}
        </>}
        ListEmptyComponent={loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : <View style={styles.empty}>
          <View style={styles.emptyIcon}><Ionicons color={colors.inverse} name="images-outline" size={23} /></View>
          <Text style={styles.emptyTitle}>No photos yet</Text>
          <Text style={styles.emptyText}>{canUpload ? 'Open the drink2 camera and capture the first moment.' : 'The host and bartenders can add photos here.'}</Text>
        </View>}
        numColumns={2}
        refreshControl={<RefreshControl onRefresh={() => { setRefreshing(true); void load(); }} refreshing={refreshing} tintColor={colors.ink} />}
        renderItem={({ item: photo, index }) => <Image
          accessibilityLabel={`Event photo ${index + 1}`}
          contentFit="cover"
          source={{ uri: photo.signed_url }}
          style={styles.photo}
          transition={180}
        />}
        showsVerticalScrollIndicator={false}
      />

      {canUpload ? (
        <View style={styles.footer}>
          <SpringPressable onPress={() => navigation.navigate('EventCamera', { eventId })} style={styles.cameraButton}>
            <WiggleIcon color={colors.inverse} name="camera" size={20} />
            <Text style={styles.cameraText}>Take a photo</Text>
          </SpringPressable>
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
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 35, lineHeight: 43, letterSpacing: -1.5 },
  count: { color: colors.faint, fontFamily: fonts.medium, fontSize: 12 },
  loader: { marginTop: 70 },
  downloadButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 17, marginBottom: 18, flexDirection: 'row', alignItems: 'center', gap: 9 },
  downloadText: { flex: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  downloadMeta: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8 },
  gridRow: { gap: 4, marginBottom: 4 },
  photo: { width: '49.3%', aspectRatio: 0.82, borderRadius: 16, backgroundColor: colors.surface },
  empty: { alignItems: 'center', paddingTop: 70, paddingHorizontal: 32 },
  emptyIcon: { width: 54, height: 54, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, marginTop: 18 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 7 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 18, backgroundColor: colors.canvas },
  cameraButton: { height: 58, borderRadius: 21, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  cameraText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  dimmed: { opacity: .6 },
  pressed: { opacity: .65 },
});
