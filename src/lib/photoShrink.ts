import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { withTimeout } from './network';

/** Event photos are shown at phone size; avatars at 32–52 px. Camera originals (3 MB and up) were uploaded whole. */
export const EVENT_PHOTO_EDGE = 1600;
export const AVATAR_EDGE = 512;

/**
 * A JPEG copy of the photo whose longest side is at most `edge`, for upload. Never blocks an upload: if the copy
 * cannot be made, the original is sent as before.
 */
export async function shrinkPhoto(uri: string, edge: number): Promise<string> {
  try {
    // Bound the native decoder itself, rather than allocating a full 48/108 MP bitmap first.
    const context = ImageManipulator.manipulate(uri, { maxWidth: edge, maxHeight: edge });
    try {
      let image = await withTimeout(context.renderAsync(), 20_000);
      try {
        // Safety resize also covers a native decoder that ignores its requested bounds.
        if (Math.max(image.width, image.height) > edge) {
          const sizing = ImageManipulator.manipulate(image);
          try {
            sizing.resize(image.width >= image.height ? { width: edge } : { height: edge });
            const resized = await withTimeout(sizing.renderAsync(), 20_000);
            image.release();
            image = resized;
          } finally { sizing.release(); }
        }
        const saved = await withTimeout(image.saveAsync({ format: SaveFormat.JPEG, compress: .82 }), 20_000);
        return saved.uri || uri;
      } finally { image.release(); }
    } finally { context.release(); }
  } catch { return uri; }
}
