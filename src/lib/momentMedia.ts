import { requireOptionalNativeModule } from 'expo-modules-core';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { MomentDraft, MomentMedia } from './moments';
import { MOMENT_MAX_BYTES, MOMENT_VIDEO_SECONDS } from './momentDesign';
import { withTimeout } from './network';
import { momentPhotoCrop } from './momentFraming';
import { boundedMomentSize, MOMENT_PHOTO_EDGE, MOMENT_PHOTO_BYTES, MOMENT_THUMBNAIL_BYTES } from './momentImageBudget';

export function momentVideoAvailable() { return Boolean(requireOptionalNativeModule('ExpoVideo')); }
function deletePrepared(uri?: string) {
  if (!uri) return;
  try { const file = new File(uri); if (file.exists) file.delete(); } catch { /* Cache cleanup must not hide the upload error. */ }
}
async function imageStep<T>(work: Promise<T>, cleanup?: (value: T) => void): Promise<T> {
  let expired = false;
  const tracked = work.then((value) => { if (expired) cleanup?.(value); return value; });
  try { return await withTimeout(tracked, 15000, 'Preparing this photo took too long. Your original is safe; please try again.'); }
  catch (error) { expired = true; throw error; }
}
export async function prepareMomentPhoto(uri: string, frame?: { width: number; height: number; aspect: number }): Promise<MomentMedia> {
  // Bound the native decoder itself, rather than allocating a full 48/108 MP bitmap first.
  const context = ImageManipulator.manipulate(uri, { maxWidth: MOMENT_PHOTO_EDGE, maxHeight: MOMENT_PHOTO_EDGE });
  let decoded: Awaited<ReturnType<typeof context.renderAsync>> | undefined;
  let cropped: typeof decoded;
  let cropContext: typeof context | undefined;
  let photo: Awaited<ReturnType<NonNullable<typeof decoded>['saveAsync']>> | undefined;
  let thumbnailUri: string | undefined;
  let completed = false;
  try {
    decoded = await imageStep(context.renderAsync(), (image) => image.release());
    let image = decoded;
    if (frame) {
      cropContext = ImageManipulator.manipulate(decoded);
      cropContext.crop(momentPhotoCrop(decoded.width, decoded.height, frame.aspect));
      cropped = await imageStep(cropContext.renderAsync(), (result) => result.release());
      image = cropped;
    }
    // Safety resize also covers a native decoder that ignores its requested bounds.
    if (Math.max(image.width, image.height) > MOMENT_PHOTO_EDGE) {
      const sizing = ImageManipulator.manipulate(image);
      try {
        sizing.resize(boundedMomentSize(image.width, image.height));
        const resized = await imageStep(sizing.renderAsync(), (result) => result.release());
        if (cropped && cropped !== decoded) cropped.release();
        cropped = resized; image = resized;
      } finally { sizing.release(); }
    }
    for (const compress of [.9, .78, .64]) {
      const candidate = await imageStep(image.saveAsync({ format: SaveFormat.JPEG, compress }), (result) => deletePrepared(result.uri));
      const bytes = new File(candidate.uri).size;
      if (Number.isFinite(bytes) && bytes > 0 && bytes <= MOMENT_PHOTO_BYTES) { photo = candidate; break; }
      deletePrepared(candidate.uri);
    }
    if (!photo) throw new Error('This photo could not be prepared for upload. Choose another photo.');
    const thumbnailContext = ImageManipulator.manipulate(photo.uri, { maxWidth: 480, maxHeight: 480 });
    try {
      const thumbnailImage = await imageStep(thumbnailContext.renderAsync(), (result) => result.release());
      try {
        const thumbnail = await imageStep(thumbnailImage.saveAsync({ format: SaveFormat.JPEG, compress: .72 }), (result) => deletePrepared(result.uri));
        thumbnailUri = thumbnail.uri;
        const thumbBytes = new File(thumbnail.uri).size;
        if (!Number.isFinite(thumbBytes) || thumbBytes <= 0 || thumbBytes > MOMENT_THUMBNAIL_BYTES) throw new Error('This photo preview could not be prepared. Please try again.');
        completed = true;
        return { uri: photo.uri, thumbnail: thumbnail.uri, kind: 'photo', mime: 'image/jpeg', bytes: new File(photo.uri).size, duration: 0, width: image.width, height: image.height, photoBudgetVersion: 1 };
      } finally { thumbnailImage.release(); }
    } finally { thumbnailContext.release(); }
  } finally {
    if (!completed) { deletePrepared(photo?.uri); deletePrepared(thumbnailUri); }
    if (cropped && cropped !== decoded) cropped.release();
    decoded?.release(); cropContext?.release(); context.release();
  }
}
export async function prepareMomentDraft(draft: MomentDraft): Promise<MomentDraft> {
  if (draft.kind !== 'photo' || (draft.photoBudgetVersion === 1 && draft.width && draft.height && Math.max(draft.width,draft.height) <= MOMENT_PHOTO_EDGE && draft.bytes <= MOMENT_PHOTO_BYTES)) return draft;
  const photo = await prepareMomentPhoto(draft.uri);
  try {
    const source = draft.sourceUri && draft.sourceUri !== draft.uri ? await prepareMomentPhoto(draft.sourceUri) : photo;
    return { ...draft, ...photo, sourceUri: draft.sourceUri ? source.uri : undefined, sourceThumbnail: draft.sourceUri ? source.thumbnail : undefined };
  } catch (error) { deletePrepared(photo.uri); deletePrepared(photo.thumbnail); throw error; }
}
export async function prepareMomentVideo(uri: string, mime = 'video/mp4'): Promise<MomentMedia> {
  if (!momentVideoAvailable()) throw new Error('Video needs a new Android development build. Photos can still be prepared in this install.');
  if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(mime)) throw new Error('Choose an MP4, MOV or WebM video.');
  // Picker content:// grants may disappear after a process restart; keep our own draft.
  const file = new File(Paths.document, `moment-video-${Date.now()}.${mime === 'video/quicktime' ? 'mov' : mime === 'video/webm' ? 'webm' : 'mp4'}`);
  new File(uri).copy(file);
  if (file.size > MOMENT_MAX_BYTES) { file.delete(); throw new Error('Choose a video smaller than 25 MB.'); }
  const { createVideoPlayer } = require('expo-video') as typeof import('expo-video');
  const player = createVideoPlayer(null);
  let cleanupMetadata = () => {};
  try {
    // Android replaceAsync resolves before metadata loads. Subscribe first so a
    // valid clip is not rejected because its duration is temporarily zero.
    const metadata = new Promise<number>((resolve, reject) => {
      const loaded = player.addListener('sourceLoad', ({ duration }) => resolve(duration));
      const failed = player.addListener('statusChange', ({ status, error }) => {
        if (status === 'error') reject(new Error(error?.message || 'This video could not be opened.'));
      });
      cleanupMetadata = () => { loaded.remove(); failed.remove(); };
      void player.replaceAsync(file.uri).catch(reject);
    });
    const duration = await withTimeout(metadata, 15_000, 'This video could not be opened.');
    cleanupMetadata();
    if (!Number.isFinite(duration) || duration <= 0 || duration > MOMENT_VIDEO_SECONDS) throw new Error('Choose a video up to 30 seconds.');
    const thumbnails = await withTimeout(player.generateThumbnailsAsync([0], { maxWidth: 600, maxHeight: 600 }), 15_000);
    if (!thumbnails[0]) throw new Error('This video could not be previewed.');
    const context = ImageManipulator.manipulate(thumbnails[0]);
    const image = await context.renderAsync();
    try {
      const thumbnail = await image.saveAsync({ format: SaveFormat.JPEG, compress: .8 });
      return { uri: file.uri, thumbnail: thumbnail.uri, kind: 'video', mime, bytes: file.size, duration };
    } finally { image.release(); context.release(); thumbnails.forEach((item) => item.release()); }
  } catch (error) { if (file.exists) file.delete(); throw error; }
  finally { cleanupMetadata(); player.release(); }
}
