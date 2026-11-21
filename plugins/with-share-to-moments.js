const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidManifest, withMainApplication, withDangerousMod } = require('expo/config-plugins');

/**
 * Registers DRINK2 as an Android share target for photos and videos. Whatever is shared opens
 * in Moments as a draft, ready to send. (iOS needs a separate Share Extension target.)
 */
module.exports = (config) => {
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(Drink2SharePackage())')) {
      const next = mod.modResults.contents.replace(/PackageList\(this\)\.packages\.apply\s*\{/, '$&\n              add(Drink2SharePackage())');
      if (next === mod.modResults.contents) throw new Error('Could not register the share-to-Moments native package.');
      mod.modResults.contents = next;
    }
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    const activity = mod.modResults.manifest.application[0].activity.find((entry) => entry.$['android:name'] === '.MainActivity');
    if (!activity) throw new Error('MainActivity is missing from AndroidManifest.xml.');
    activity['intent-filter'] ??= [];
    const marker = (filter) => filter.action?.some((action) => ['android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE'].includes(action.$['android:name']));
    activity['intent-filter'] = activity['intent-filter'].filter((filter) => !marker(filter));
    for (const action of ['android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE']) {
      activity['intent-filter'].push({
        $: { 'android:label': 'Moments' },
        action: [{ $: { 'android:name': action } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'image/*' } }, { $: { 'android:mimeType': 'video/*' } }],
      });
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const java = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java', ...mod.android.package.split('.'));
    await fs.mkdir(java, { recursive: true });
    const kotlin = await fs.readFile(path.join(__dirname, 'moments/Drink2SharePackage.kt'), 'utf8');
    await fs.writeFile(path.join(java, 'Drink2SharePackage.kt'), kotlin.replaceAll('__PACKAGE__', mod.android.package));
    return mod;
  }]);
};
