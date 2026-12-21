import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
// Mirrors src/lib/avatarTemplates.ts: preset avatars are bundled artwork, so the
// widget draws the author's initial on the preset colour instead.
const AVATAR_PRESETS: Record<string, { color: string; ink: string }> = {
  olive: { color: '#E0E8CA', ink: '#536445' }, peach: { color: '#F4D6C5', ink: '#9D5943' }, blue: { color: '#D6E6ED', ink: '#4F7184' },
  lilac: { color: '#E4DAEF', ink: '#7D628E' }, lemon: { color: '#F1E6B4', ink: '#88742F' },
};
const GOOGLE_AVATAR = /^https:\/\/lh[0-9]+\.googleusercontent\.com\//i;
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
    // Up to 5 newest valid moments, each with a short-lived signed thumbnail URL.
    // The widget downloads and downscales them natively right away, so nothing
    // renders from these URLs later. 'post' stays for builds that predate 'posts'.
    type WidgetPost = { id: string; thumbnail_path: string; expires_at: string; [key: string]: unknown };
    const rows: WidgetPost[] = Array.isArray(state.posts) ? state.posts : state.post ? [state.post] : [];
    // The viewer's own posting streak (newer databases only); older widgets ignore it.
    const streak = state.streak && typeof state.streak === 'object' ? state.streak : null;
    if (!rows.length) return reply({ post: null, posts: [], streak, server_ms: Date.now() });
    const { data: signed, error: urlError } = await supabase.storage.from('moments').createSignedUrls(rows.map((row) => row.thumbnail_path), 300);
    if (urlError || !signed) throw urlError ?? Error('Thumbnail unavailable');
    const posts = rows.flatMap(({ thumbnail_path, expires_at, ...post }) => {
      const url = signed.find((entry) => entry.path === thumbnail_path)?.signedUrl;
      return url ? [{ ...post, expires_ms: Date.parse(expires_at), image_url: url }] : [];
    });
    if (!posts.length) throw Error('Thumbnail unavailable');
    // Author chip: 'avatar_url' is a downloadable https URL (public storage and
    // Google pass through, bare storage paths are signed), or null with an
    // optional preset colour. Additive fields; older widget builds ignore them.
    const own = new URL(Deno.env.get('SUPABASE_URL')!).host;
    const paths = [...new Set(posts.map((post) => post.author_avatar).filter((value): value is string => typeof value === 'string' && !/^[a-z0-9+.-]+:/i.test(value)))];
    const signedAvatars = new Map<string, string>();
    if (paths.length) {
      const { data: avatarUrls } = await supabase.storage.from('avatars').createSignedUrls(paths.map((value) => value.replace(/^\/+/, '').replace(/^avatars\//, '')), 3600).catch(() => ({ data: null }));
      avatarUrls?.forEach((entry, index) => { if (entry.signedUrl) signedAvatars.set(paths[index], entry.signedUrl); });
    }
    for (const post of posts) {
      const raw = typeof post.author_avatar === 'string' ? post.author_avatar : null;
      delete post.author_avatar;
      let avatar: string | null = null;
      let preset: { color: string; ink: string } | undefined;
      if (raw?.startsWith('drink2-avatar:')) preset = AVATAR_PRESETS[raw.slice('drink2-avatar:'.length)];
      else if (raw && /^https:\/\//i.test(raw)) { try { const host = new URL(raw).host; if (host === own || GOOGLE_AVATAR.test(raw)) avatar = raw; } catch { /* malformed URL: initial fallback */ } }
      else if (raw) avatar = signedAvatars.get(raw) ?? null;
      Object.assign(post, { avatar_url: avatar, avatar_color: preset?.color ?? null, avatar_ink: preset?.ink ?? null });
    }
    return reply({ post: posts[0], posts, streak, server_ms: Date.now() });
  } catch {
    // Never log a scoped token or a signed media URL.
    return reply({ error: 'Moments is temporarily unavailable' }, 503);
  }
});
