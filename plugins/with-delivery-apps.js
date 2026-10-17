const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');
module.exports = (config) => {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.LSApplicationQueriesSchemes = [...new Set([...(mod.modResults.LSApplicationQueriesSchemes || []), 'ubereats', 'doordash', 'uber'])];
    return mod;
  });
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.queries ||= [{}];
    const query = manifest.queries[0];
    query.intent ||= [];
    for (const scheme of ['ubereats', 'doordash', 'uber']) {
      if (!query.intent.some((intent) => intent.data?.some((data) => data.$?.['android:scheme'] === scheme))) {
        query.intent.push({ action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }], data: [{ $: { 'android:scheme': scheme } }] });
      }
    }
    return mod;
  });
};
