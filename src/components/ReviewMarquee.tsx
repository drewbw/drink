import { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useReducedMotion } from '../lib/motionPreferences';
import { ProfileAvatar } from './ProfileAvatar';
import { SOFT_LINE } from './RoleAvatar';
import { colors, fonts } from '../theme';

export type Review = { quote: string; name: string; handle: string; avatar: string | null; rating: number };

// Real drink2 members (public profiles), matched in Supabase by display name. Photos are their profile photos at the time.
export const REVIEWS: Review[] = [
  { quote: 'Mean app', name: 'Corban', handle: 'corban', avatar: null, rating: 4.5 },
  { quote: "Very good app, it's a great way to order your drinks! 5/5", name: 'Charlie', handle: 'charlierosdahl09', avatar: 'https://aanlrvuwtmunkbmejoeg.supabase.co/storage/v1/object/public/avatars/25126d8c-7735-4dc6-84f7-21e85890e9b7/avatar.jpg?v=1795635928899', rating: 5 },
  { quote: 'Great app, great design', name: 'Milan', handle: 'goatatpouringdrinks', avatar: 'https://aanlrvuwtmunkbmejoeg.supabase.co/storage/v1/object/public/avatars/659a779c-4f8c-457a-ae1c-be3289053e5b/avatar.jpg?v=1795507986791', rating: 5 },
  { quote: 'Works great', name: 'Vaughn', handle: 'vaughndwhitney', avatar: 'https://aanlrvuwtmunkbmejoeg.supabase.co/storage/v1/object/public/avatars/67f57680-93b7-40a5-a379-331fa0a87dc0/google.png?v=1795312401496', rating: 5 },
  { quote: 'Good app 👍', name: 'Almanzo', handle: 'almanzoblampied1997', avatar: 'https://aanlrvuwtmunkbmejoeg.supabase.co/storage/v1/object/public/avatars/0d1e9fe6-91cc-4ced-b929-cc92ec75f122/google.jpg?v=1795312400691', rating: 5 },
];

const CARD_WIDTH = 224;
const GAP = 10;
const FADE = 36;
const SECONDS_PER_CARD = 7;

/** One endless row of review cards. Static under Reduce Motion and paused while the screen is covered. */
export function ReviewMarquee() {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const running = focused && !reduced;
  // The track is the cards twice over; sliding exactly one copy's width and wrapping makes the loop seamless.
  const span = REVIEWS.length * (CARD_WIDTH + GAP);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!running) return;
    // Progress only ever climbs; the style wraps it, so pausing and resuming never jumps.
    const loop = REVIEWS.length * SECONDS_PER_CARD * 1000;
    const loops = 10000;
    progress.value = withTiming(progress.value + loops, { duration: loop * loops, easing: Easing.linear });
    return () => cancelAnimation(progress);
  }, [progress, running]);

  const trackStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -span * (progress.value % 1) }] }));

  return (
    <View style={styles.row}>
      <Reanimated.View style={[styles.track, trackStyle]}>
        {[0, 1].map((copy) => (
          <View
            key={copy}
            accessibilityElementsHidden={copy === 1}
            importantForAccessibility={copy === 1 ? 'no-hide-descendants' : 'auto'}
            style={styles.copy}
          >
            {REVIEWS.map((review) => <ReviewCard key={review.handle} review={review} />)}
          </View>
        ))}
      </Reanimated.View>
      <LinearGradient pointerEvents="none" colors={[colors.canvas, `${colors.canvas}00`]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.fade, styles.fadeLeft]} />
      <LinearGradient pointerEvents="none" colors={[`${colors.canvas}00`, colors.canvas]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.fade, styles.fadeRight]} />
    </View>
  );
}

function ReviewCard({ review }: { review: Review }) {
  return (
    <View accessible accessibilityLabel={`${review.rating} out of 5 stars. ${review.quote}. ${review.name}.`} style={styles.card}>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Ionicons
            key={star}
            color={colors.ink}
            name={review.rating >= star ? 'star' : review.rating >= star - 0.5 ? 'star-half' : 'star-outline'}
            size={10}
          />
        ))}
      </View>
      <Text numberOfLines={2} style={styles.quote}>{review.quote}</Text>
      <View style={styles.author}>
        <ProfileAvatar inverse={!review.avatar} name={review.name} round size={26} uri={review.avatar} />
        <Text numberOfLines={1} style={styles.name}>{review.name}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { overflow: 'hidden', flexDirection: 'row' },
  track: { flexDirection: 'row' },
  copy: { flexDirection: 'row', paddingRight: GAP, gap: GAP },
  fade: { position: 'absolute', top: 0, bottom: 0, width: FADE },
  fadeLeft: { left: 0 },
  fadeRight: { right: 0 },
  card: {
    width: CARD_WIDTH,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: SOFT_LINE,
    backgroundColor: colors.canvas,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  stars: { flexDirection: 'row', gap: 2 },
  quote: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17.5,
    letterSpacing: -0.15,
    height: 17.5 * 2,
    marginTop: 8,
  },
  author: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  name: { flex: 1, marginLeft: 8, color: colors.ink, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15 },
});
