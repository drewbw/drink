import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';
export type ActivityItem = { id: string; kind: string; title: string; body: string; data: Record<string, unknown>; created_at: string; read_at: string | null };
export type ActivityCursor = Pick<ActivityItem, 'id' | 'created_at'>;
const COLUMNS = 'id,kind,title,body,data,created_at,read_at';
export const HOME_PRIORITY_KINDS = ['event-invite', 'event-access'] as const;
async function clientAndUser() {
  if (!supabase) throw new Error('Activity is unavailable.');
  const { data, error } = await getSessionUser();
  if (error || !data.user) throw error ?? new Error('Please sign in again.');
  return { client: supabase, userId: data.user.id };
}
export async function getMyActivity(cursor?: ActivityCursor) {
  const { client, userId } = await clientAndUser();
  let query = client.from('activity_notifications').select(COLUMNS).eq('recipient', userId).not('kind', 'like', 'outing-%').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30);
  if (cursor) {
    if (!/^[a-f0-9-]{36}$/i.test(cursor.id) || !/^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(cursor.created_at) || !Number.isFinite(Date.parse(cursor.created_at))) throw new Error('Invalid activity cursor.');
    query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
  }
  const [rows, count] = await withTimeout(Promise.all([query, client.from('activity_notifications').select('id', { count: 'exact', head: true }).eq('recipient', userId).not('kind', 'like', 'outing-%').is('read_at', null)]));
  if (rows.error || count.error) throw rows.error ?? count.error;
  return { items: (rows.data ?? []) as ActivityItem[], unread: count.count ?? 0 };
}
export async function markActivityRead(ids?: string[]) {
  if (ids && !ids.length) return;
  const { client, userId } = await clientAndUser();
  let query = client.from('activity_notifications').update({ read_at: new Date().toISOString() }).eq('recipient', userId).is('read_at', null);
  if (ids) query = query.in('id', ids);
  const { error } = await withTimeout(query);
  if (error) throw error;
}
/**
 * Marks the Home notifications about one moment read once it has been seen in Moments (a friend's post) or its
 * views and reactions opened (your own post). They used to stay unread on Home for moments already looked at.
 */
export async function markMomentActivityRead(postId: string, kinds: readonly string[]) {
  const { client, userId } = await clientAndUser();
  const { error } = await withTimeout(client.from('activity_notifications').update({ read_at: new Date().toISOString() })
    .eq('recipient', userId).is('read_at', null).in('kind', [...kinds]).eq('data->>postId', postId));
  if (error) throw error;
}
/** Filter before limiting: ordinary order traffic must never bury an invitation. */
export async function getPriorityActivity() {
  const { client, userId } = await clientAndUser();
  const { data, error } = await withTimeout(client.from('activity_notifications').select(COLUMNS)
    .eq('recipient', userId).is('read_at', null).in('kind', [...HOME_PRIORITY_KINDS])
    .or('kind.neq.event-invite,data->>screen.neq.Home,data->>screen.is.null')
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5));
  if (error) throw error;
  return (data ?? []) as ActivityItem[];
}
