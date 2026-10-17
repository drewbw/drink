import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';
const KEY = 'drink2:pending-guest-link';
type Claim = { token: string; guestId: string; expires: number };
let finishing: Promise<void> | null = null;
let writes: Promise<void> = Promise.resolve();
function parse(value: string | null): Claim[] {
  let decoded: unknown; try { decoded = value ? JSON.parse(value) : []; } catch { return []; }
  return (Array.isArray(decoded) ? decoded : [decoded]).filter((item): item is Claim => Boolean(item && typeof item === 'object' && typeof item.token === 'string' && /^[a-f0-9]{64}$/.test(item.token) && Number.isFinite(item.expires) && item.expires > Date.now()));
}
function change(update: (current: Claim[]) => Claim[]) {
  const job = writes.catch(() => undefined).then(async () => {
    const current = parse(await AsyncStorage.getItem(KEY));
    const next = update(current);
    if (next.length) await AsyncStorage.setItem(KEY, JSON.stringify(next));
    else await AsyncStorage.removeItem(KEY);
  });
  writes = job; return job;
}
const remember = (claim: Claim) => change((current) => [...current.filter((item) => item.token !== claim.token), claim]);
/** A browser claim never replaces the native guest's own pending history transfer. */
export async function acceptGuestUpgradeLink(url: string) {
  let token: string | null = null;
  try { token = new URL(url).searchParams.get('guest_link'); } catch { return; }
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  await remember({ token, guestId: '', expires: Date.now() + 15 * 60 * 1000 });
}
export async function prepareGuestUpgrade() {
  if (!supabase) return;
  const { data } = await getSessionUser();
  if (!data.user?.is_anonymous) return;
  const { data: token, error } = await withTimeout(supabase.rpc('begin_guest_account_link'));
  if (error) throw error;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('Guest profile link is unavailable.');
  await remember({ token, guestId: data.user.id, expires: Date.now() + 15 * 60 * 1000 });
}
export function finishGuestUpgrade() {
  if (finishing) return finishing;
  finishing = (async () => {
    if (!supabase) return;
    const { data } = await getSessionUser();
    if (!data.user || data.user.is_anonymous) return;
    for (;;) {
      await writes.catch(() => undefined);
      const pending = parse(await AsyncStorage.getItem(KEY));
      if (!pending.length) {
        await change((current) => current);
        if (parse(await AsyncStorage.getItem(KEY)).length) continue;
        return;
      }
      const claim = pending[0];
      if (claim.guestId !== data.user.id) {
        const { error } = await withTimeout(supabase.rpc('finish_guest_account_link', { token: claim.token }));
        if (error) throw error;
      }
      await change((current) => current.filter((item) => item.token !== claim.token));
    }
  })().finally(() => { finishing = null; });
  return finishing;
}
