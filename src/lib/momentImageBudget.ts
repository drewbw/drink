export const MOMENT_PHOTO_EDGE = 2048;
export const MOMENT_PHOTO_BYTES = 6 * 1024 * 1024;
export const MOMENT_THUMBNAIL_BYTES = 512 * 1024;

export function boundedMomentSize(width: number, height: number, edge = MOMENT_PHOTO_EDGE) {
  if (![width, height, edge].every((n) => Number.isFinite(n) && n > 0)) throw new Error('This photo has invalid dimensions. Choose it again.');
  const scale = Math.min(1, edge / width, edge / height);
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export function momentCameraPictureSize(sizes: string[]) {
  const valid = sizes.map((size) => ({ size, pixels: size.split('x').reduce((total, n) => total * Number(n), 1) })).filter((p) => Number.isFinite(p.pixels) && p.pixels > 0).sort((a, b) => b.pixels - a.pixels);
  return valid.find((p) => p.pixels <= 8_000_000)?.size ?? valid.at(-1)?.size;
}
