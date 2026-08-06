import { supabase } from './supabase';

export type EventPhoto = {
  id: string;
  event_id: string;
  uploader_id: string;
  storage_path: string;
  created_at: string;
  signed_url: string;
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function getEventPhotos(eventId: string) {
  const client = requireClient();
  const { data, error } = await client
    .from('event_photos')
    .select('id,event_id,uploader_id,storage_path,created_at')
    .eq('event_id', eventId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!data?.length) return [];

  const signedPhotos = await Promise.all(data.map(async (photo) => {
    const { data: signed, error: signedError } = await client.storage
      .from('event-photos')
      .createSignedUrl(photo.storage_path, 60 * 60 * 24);
    if (signedError || !signed?.signedUrl) return null;
    return { ...photo, signed_url: signed.signedUrl } as EventPhoto;
  }));

  return signedPhotos.filter((photo): photo is EventPhoto => photo !== null);
}

export async function uploadEventPhoto(eventId: string, uri: string) {
  const client = requireClient();
  const { data: userData, error: userError } = await client.auth.getUser();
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
  }).select('id,event_id,uploader_id,storage_path,created_at').single();
  if (rowError) {
    await client.storage.from('event-photos').remove([path]);
    throw rowError;
  }

  const { data: signed, error: signedError } = await client.storage.from('event-photos').createSignedUrl(path, 60 * 60 * 24);
  if (signedError || !signed?.signedUrl) throw signedError ?? new Error('Photo URL unavailable.');
  return { ...row, signed_url: signed.signedUrl } as EventPhoto;
}
