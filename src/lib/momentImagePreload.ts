import { Image } from 'expo-image';
import type { Moment } from './moments';

// Warm only two upcoming stills. Video streams and seen receipts are never started here.
export async function prefetchUpcomingMoments(posts: Moment[], currentId: string | null, warmed: Set<string>) {
  const index = posts.findIndex((post) => post.id === currentId);
  if (index < 0) return;
  const urls = posts.slice(index + 1, index + 3).map((post) => post.kind === 'photo' ? post.media_url : post.thumbnail_url).filter(Boolean);
  await Promise.all(urls.map(async (url) => {
    if (warmed.has(url)) return;
    warmed.add(url);
    if (warmed.size > 8) warmed.delete(warmed.values().next().value!);
    try { if (!await Image.prefetch(url, { cachePolicy: 'memory' })) warmed.delete(url); }
    catch { warmed.delete(url); }
  }));
}
