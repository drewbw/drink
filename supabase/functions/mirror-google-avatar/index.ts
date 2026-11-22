import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

// Copies Google profile photos into the public avatars bucket so they load on every network
// (some filtered networks block lh3.googleusercontent.com). Safe to call by anyone: it only
// ever replaces a profile photo that is still the original Google URL, so a photo the member
// picked themselves always wins.
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const GOOGLE = /^https:\/\/lh[0-9]+\.googleusercontent\.com\//i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 5 * 1024 * 1024;

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: { profile_id?: string } = {};
  try { body = await request.json(); } catch { /* batch mode */ }

  let query = supabase.from('profiles').select('id, avatar_url').like('avatar_url', 'https://lh%.googleusercontent.com/%').limit(25);
  if (body.profile_id) {
    if (!UUID.test(body.profile_id)) return reply({ error: 'Bad profile' }, 400);
    query = query.eq('id', body.profile_id);
  }
  const { data: rows, error } = await query;
  if (error) return reply({ error: error.message }, 500);

  const results: Record<string, string> = {};
  for (const row of (rows ?? []) as { id: string; avatar_url: string }[]) {
    try {
      if (!GOOGLE.test(row.avatar_url)) continue;
      const response = await fetch(row.avatar_url, { redirect: 'follow' });
      if (!response.ok) { results[row.id] = `http ${response.status}`; continue; }
      const type = (response.headers.get('content-type') ?? 'image/jpeg').split(';')[0].trim();
      if (!type.startsWith('image/')) { results[row.id] = 'not an image'; continue; }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) { results[row.id] = 'bad size'; continue; }
      const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${row.id}/google.${extension}`;
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' });
      if (uploadError) { results[row.id] = uploadError.message; continue; }
      const publicUrl = `${supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
      // Only swap if the member has not changed their photo in the meantime.
      const { data: updated, error: updateError } = await supabase.from('profiles')
        .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
        .eq('id', row.id).eq('avatar_url', row.avatar_url).select('id');
      results[row.id] = updateError ? updateError.message : updated?.length ? 'mirrored' : 'changed by member';
    } catch (cause) {
      results[row.id] = cause instanceof Error ? cause.message : 'failed';
    }
  }
  return reply({ processed: Object.keys(results).length, results });
});
