import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const cleanup = request.headers.get('x-moments-cleanup');
    if (cleanup) {
      if (!/^[0-9a-f]{64}$/.test(cleanup)) return reply({ error: 'Unauthorized' }, 401);
      const { data, error } = await supabase.rpc('moments_cleanup', { cleanup_token: cleanup });
      if (error) throw error;
      if (!data) return reply({ error: 'Unauthorized' }, 401);
      const completed: string[] = [];
      for (const row of data as { id: string; paths: string[] }[]) {
        const { error: removeError } = await supabase.storage.from('moments').remove(row.paths);
        if (!removeError) completed.push(row.id);
      }
      if (completed.length) {
        const { error: ackError } = await supabase.rpc('moments_cleanup', { cleanup_token: cleanup, completed });
        if (ackError) throw ackError;
      }
      return reply({ cleaned: completed.length });
    }
    const token = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
    if (!/^[0-9a-f]{64}$/.test(token)) return reply({ error: 'Unauthorized' }, 401);
    const { data: state, error } = await supabase.rpc('moments_widget_state', { widget_token: token });
    if (error) throw error;
    if (!state) return reply({ error: 'Unauthorized' }, 401);
    if (!state.post) return reply({ post: null });
    const { data, error: urlError } = await supabase.storage.from('moments').createSignedUrl(state.post.thumbnail_path, 60);
    if (urlError || !data?.signedUrl) throw urlError ?? Error('Thumbnail unavailable');
    const { thumbnail_path: _path, expires_at, ...post } = state.post;
    return reply({ post: { ...post, expires_ms: Date.parse(expires_at), image_url: data.signedUrl } });
  } catch {
    // Never log a scoped token or a signed media URL.
    return reply({ error: 'Moments is temporarily unavailable' }, 503);
  }
});
