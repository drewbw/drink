export const MOMENT_PAGE_SETTLE_MS = 720;
export const MOMENT_PAGE_RETURN_MS = 360;

export function momentSwipeOffset(start: number, translation: number, anchor: number, height: number, count: number) {
  'worklet';
  return Math.max(Math.max(0, anchor - 1) * height, Math.min(Math.min(count - 1, anchor + 1) * height, start - translation));
}

export function momentSwipeTarget(anchor: number, displacement: number, velocityY: number, height: number, count: number, canceled: boolean) {
  'worklet';
  if (canceled || height <= 0 || count <= 0) return Math.max(0, Math.min(count - 1, anchor));
  const direction = Math.abs(displacement) < 6 ? 0 : Math.abs(velocityY) > 650 ? -Math.sign(velocityY) : Math.abs(displacement) > height * .18 ? Math.sign(displacement) : 0;
  return Math.max(0, Math.min(count - 1, anchor + direction));
}
/** Match the release speed without introducing overshoot or changing the swipe duration. */
export function momentReleaseSlope(distance: number, velocityY: number, duration: number) {
  'worklet';
  if (!Number.isFinite(distance) || !Number.isFinite(velocityY) || Math.abs(distance) < 1) return 0;
  return Math.max(0, Math.min(3, -velocityY * duration / (1000 * distance)));
}
