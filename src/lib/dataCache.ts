/**
 * A small read cache for data several places ask for in quick succession. A value younger than its freshness
 * window is returned without a request, and reads that overlap share one request. Nothing here is a source of
 * truth: anything that changes the data calls `invalidateCached`, and every window is short.
 */
type Entry = { value?: unknown; at: number; inflight?: Promise<unknown>; version: number };
const entries = new Map<string, Entry>();

export function cachedRead<T>(key: string, load: () => Promise<T>, freshMs: number): Promise<T> {
  let entry = entries.get(key);
  if (entry && 'value' in entry && Date.now() - entry.at < freshMs) return Promise.resolve(entry.value as T);
  if (entry?.inflight) return entry.inflight as Promise<T>;
  if (!entry) { entry = { at: 0, version: 0 }; entries.set(key, entry); }
  const current = entry;
  const version = current.version;
  const request = load().then((value) => {
    // Invalidated while this read was on its way: the caller still gets its answer, but it is not kept.
    if (entries.get(key) === current && current.version === version) { current.value = value; current.at = Date.now(); }
    return value;
  }).finally(() => { if (current.inflight === request) current.inflight = undefined; });
  current.inflight = request;
  return request;
}

/** Forget every entry whose key starts with `prefix` (a read already on its way is not kept either). */
export function invalidateCached(prefix: string) {
  for (const [key, entry] of entries) if (key.startsWith(prefix)) { entry.version += 1; entry.inflight = undefined; delete entry.value; entry.at = 0; }
}

/** Sign-out or account switch: nothing read for one account is ever shown to another. */
export function clearDataCache() {
  for (const entry of entries.values()) entry.version += 1;
  entries.clear();
}
