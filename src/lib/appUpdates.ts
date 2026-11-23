// release_title / release_notes exist only after the release-notes migration; before it they are simply absent.
export type ReleasePolicy = { latest_build: number; minimum_build: number; version: string; store_url: string; message: string; release_title?: unknown; release_notes?: unknown };

/** The exact "What's new" lines published for the latest build. Never invented: anything missing or malformed means no notes. */
export function releaseNotesOf(policy: Pick<ReleasePolicy, 'release_title' | 'release_notes'> | null | undefined) {
  const notes = Array.isArray(policy?.release_notes)
    ? policy.release_notes.filter((note): note is string => typeof note === 'string').map((note) => note.trim()).filter(Boolean).slice(0, 12)
    : [];
  if (!notes.length) return null;
  const title = typeof policy?.release_title === 'string' && policy.release_title.trim() ? policy.release_title.trim() : undefined;
  return { title, notes };
}
export function availableStoreUpdate(policy: ReleasePolicy | null, installedBuild: string | null, platform: string) {
  if (!policy || !installedBuild || !/^\d+$/.test(installedBuild)) return null;
  const build = Number(installedBuild);
  const allowed = platform === 'android' ? /^https:\/\/play\.google\.com\/store\/apps\/details\?/ : /^https:\/\/apps\.apple\.com\//;
  if (!allowed.test(policy.store_url) || policy.latest_build <= build) return null;
  return { ...policy, critical: policy.minimum_build > build };
}
