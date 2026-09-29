import { getSessionUser, supabase } from './supabase';
import { File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';

export type EventPhoto = {
  id: string;
  event_id: string;
  uploader_id: string;
  storage_path: string;
  created_at: string;
  taken_at: string;
  signed_url: string;
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function getEventPhotos(eventId: string, previewLimit?: number) {
  const client = requireClient();
  const pageSize = 400;
  const photos: Array<Omit<EventPhoto, 'signed_url'>> = [];
  if (previewLimit) {
    const { data, error } = await client.from('event_photos')
      .select('id,event_id,uploader_id,storage_path,created_at,taken_at')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(previewLimit);
    if (error) throw error;
    photos.push(...((data ?? []) as Array<Omit<EventPhoto, 'signed_url'>>));
  } else for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from('event_photos')
      .select('id,event_id,uploader_id,storage_path,created_at,taken_at')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    photos.push(...((data ?? []) as Array<Omit<EventPhoto, 'signed_url'>>));
    if (!data || data.length < pageSize) break;
  }
  if (!photos.length) return [];

  const urls = new Map<string, string>();
  for (let offset = 0; offset < photos.length; offset += 100) {
    const { data: signed, error: signedError } = await client.storage
      .from('event-photos').createSignedUrls(photos.slice(offset, offset + 100).map((photo) => photo.storage_path), 60 * 60 * 24);
    if (signedError) throw signedError;
    for (const photo of signed ?? []) if (photo.path && photo.signedUrl) urls.set(photo.path, photo.signedUrl);
  }
  return (previewLimit ? photos : photos.reverse()).map((photo) => {
    const url = urls.get(photo.storage_path);
    if (!url) throw new Error('Some gallery photos could not be loaded. Please retry.');
    return { ...photo, signed_url: url } as EventPhoto;
  });
}

export async function uploadEventPhoto(eventId: string, uri: string, takenAt = new Date().toISOString()) {
  const client = requireClient();
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const body = await (await fetch(uri)).arrayBuffer();
  const path = `${eventId}/${userData.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
  const { error: uploadError } = await client.storage.from('event-photos').upload(path, body, {
    contentType: 'image/jpeg',
    upsert: false,
  });
  if (uploadError) throw uploadError;

  const { data: row, error: rowError } = await client.from('event_photos').insert({
    event_id: eventId,
    uploader_id: userData.user.id,
    storage_path: path,
    taken_at: takenAt,
  }).select('id,event_id,uploader_id,storage_path,created_at,taken_at').single();
  if (rowError) {
    await client.storage.from('event-photos').remove([path]);
    throw rowError;
  }

  const { data: signed, error: signedError } = await client.storage.from('event-photos').createSignedUrl(path, 60 * 60 * 24);
  if (signedError || !signed?.signedUrl) {
    await Promise.allSettled([
      client.from('event_photos').delete().eq('id', row.id),
      client.storage.from('event-photos').remove([path]),
    ]);
    throw signedError ?? new Error('Photo URL unavailable.');
  }
  return { ...row, signed_url: signed.signedUrl } as EventPhoto;
}

/** Downloads original JPEG bytes so their camera EXIF survives, with a taken-at filename fallback. */
export async function exportEventGallery(photos: EventPhoto[], eventTitle: string, onProgress?: (done: number, total: number) => void) {
  if (!photos.length) return 0;
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted && permission.accessPrivileges !== 'limited') throw new Error('Photo library access is required.');

  const albumTitle = `drink2 — ${eventTitle.trim().slice(0, 42) || 'Event'}`;
  let album = await MediaLibrary.getAlbumAsync(albumTitle);
  const ordered = [...photos].sort((a, b) => new Date(a.taken_at).getTime() - new Date(b.taken_at).getTime());

  for (let index = 0; index < ordered.length; index += 1) {
    const photo = ordered[index];
    const stamp = filenameTimestamp(photo.taken_at);
    const file = new File(Paths.cache, `drink2-${stamp}-${String(index + 1).padStart(3, '0')}.jpg`);
    try {
      await File.downloadFileAsync(photo.signed_url, file, { idempotent: true });
      const asset = await MediaLibrary.createAssetAsync(file.uri);
      if (album) await MediaLibrary.addAssetsToAlbumAsync([asset], album, false);
      else album = await MediaLibrary.createAlbumAsync(albumTitle, asset, false);
      onProgress?.(index + 1, ordered.length);
    } finally {
      if (file.exists) file.delete();
    }
  }
  return ordered.length;
}

function filenameTimestamp(value: string) {
  const date = new Date(value);
  const part = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}-${part(date.getHours())}${part(date.getMinutes())}${part(date.getSeconds())}`;
}
