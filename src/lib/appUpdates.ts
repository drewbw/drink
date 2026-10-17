export type ReleasePolicy = { latest_build: number; minimum_build: number; version: string; store_url: string; message: string };
export function availableStoreUpdate(policy: ReleasePolicy | null, installedBuild: string | null, platform: string) {
  if (!policy || !installedBuild || !/^\d+$/.test(installedBuild)) return null;
  const build = Number(installedBuild);
  const allowed = platform === 'android' ? /^https:\/\/play\.google\.com\/store\/apps\/details\?/ : /^https:\/\/apps\.apple\.com\//;
  if (!allowed.test(policy.store_url) || policy.latest_build <= build) return null;
  return { ...policy, critical: policy.minimum_build > build };
}
