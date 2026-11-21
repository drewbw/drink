import { supabase } from './supabase';

export type BarPerson = { id: string; name: string; avatar: string | null; serves: number; place: number };
export async function loadTopBar(eventId: string): Promise<BarPerson[]> {
  const counts = await supabase.rpc('get_event_server_counts', { target_event_id: eventId }).abortSignal(AbortSignal.timeout(15000));
  if (counts.error) throw counts.error;
  const people: Array<{ user_id: string | null; name: string; role: string; id: string }> = [];
  for (let offset = 0; ; offset += 400) {
    const result = await supabase.from('event_people').select('id,user_id,name,role').eq('event_id', eventId).order('id').range(offset, offset + 399).abortSignal(AbortSignal.timeout(15000));
    if (result.error) throw result.error;
    people.push(...(result.data ?? []));
    if (!result.data || result.data.length < 400) break;
  }
  const served = new Map<string, number>((counts.data ?? []).map((row: { served_by: string; serves: number }) => [row.served_by, Number(row.serves)]));
  const ids = [...new Set([...people.flatMap(p => p.user_id ? [p.user_id] : []), ...served.keys()])];
  const profiles = new Map<string, { display_name: string; avatar_url: string | null }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const result = await supabase.from('profiles').select('id,display_name,avatar_url').in('id', ids.slice(offset, offset + 100)).abortSignal(AbortSignal.timeout(15000));
    if (result.error) throw result.error;
    for (const row of result.data ?? []) profiles.set(row.id, row);
  }
  const members = new Set(people.flatMap(p => p.user_id ? [p.user_id] : []));
  const ranked = people.filter(p => p.role === 'host' || p.role === 'bartender' || (p.user_id && served.has(p.user_id)))
    .map(p => ({ id: p.user_id ?? p.id, name: p.name, avatar: p.user_id ? profiles.get(p.user_id)?.avatar_url ?? null : null, serves: p.user_id ? served.get(p.user_id) ?? 0 : 0, place: 0 }));
  for (const [id, serves] of served) if (!members.has(id)) ranked.push({ id, name: profiles.get(id)?.display_name ?? 'Former bar team member', avatar: profiles.get(id)?.avatar_url ?? null, serves, place: 0 });
  ranked.sort((a, b) => b.serves - a.serves || a.name.localeCompare(b.name));
  let previous = -1, place = 0;
  return ranked.map((person, index) => { if (person.serves !== previous) { place = index + 1; previous = person.serves; } return { ...person, place }; });
}

export type WebPhoto = { id: string; storage_path: string; created_at: string; uploader_id: string; signed_url: string };
export async function loadPhotos(eventId: string, cursor?: WebPhoto) {
  let query = supabase.from('event_photos').select('id,storage_path,created_at,uploader_id').eq('event_id', eventId).order('created_at', { ascending: false }).order('id', { ascending: false });
  if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
  const result = await query.limit(36).abortSignal(AbortSignal.timeout(15000));
  if (result.error) throw result.error;
  if (!result.data?.length) return [];
  const signed = await supabase.storage.from('event-photos').createSignedUrls(result.data.map(p => p.storage_path), 3600);
  if (signed.error) throw signed.error;
  const urls = new Map((signed.data ?? []).map(p => [p.path, p.signedUrl]));
  return result.data.map(p => ({ ...p, signed_url: urls.get(p.storage_path) ?? '' })) as WebPhoto[];
}

/** Match the app's JPEG uploads, including photos selected in HEIC on supported browsers. */
export async function uploadPhoto(eventId: string, userId: string, file: File) {
  if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024 || !file.size) throw new Error('Choose a photo smaller than 20 MB.');
  const objectUrl = URL.createObjectURL(file);
  let jpeg: Blob;
  try {
    const image = new Image(); image.src = objectUrl;
    await image.decode().catch(() => { throw new Error('This photo format cannot be opened here. Choose a JPG or PNG photo.'); });
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas'); canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d'); if (!context) throw new Error('Your browser could not prepare this photo.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare this photo.')), 'image/jpeg', .88));
  } finally { URL.revokeObjectURL(objectUrl); }
  const storagePath = `${eventId}/${userId}/${crypto.randomUUID()}.jpg`;
  const uploaded = await supabase.storage.from('event-photos').upload(storagePath, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (uploaded.error) throw uploaded.error;
  const saved = await supabase.from('event_photos').insert({ event_id: eventId, uploader_id: userId, storage_path: storagePath, taken_at: new Date().toISOString() }).select('id').single();
  if (saved.error) {
    // Recover a committed row when only its response was lost. Never erase a confirmed photo.
    const existing = await supabase.from('event_photos').select('id').eq('event_id', eventId).eq('storage_path', storagePath).maybeSingle();
    if (existing.data) return;
    if (!existing.error) await supabase.storage.from('event-photos').remove([storagePath]);
    throw saved.error;
  }
}
