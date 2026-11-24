const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidManifest, withMainApplication, withDangerousMod } = require('expo/config-plugins');

const SERVICE = '.Drink2NowPlayingListener';
const MUSIC_APPS = ['com.spotify.music', 'com.sec.android.app.music', 'com.google.android.apps.youtube.music'];

/**
 * Event music: lets a host share whatever is playing on their phone (any app with a media session) and lets
 * guests control it. Android needs a notification listener service before an app may see other apps' media
 * sessions; the person turns it on in Settings > Notification access. (Not possible on iOS.)
 */
module.exports = (config) => {
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(Drink2NowPlayingPackage())')) {
      const next = mod.modResults.contents.replace(/PackageList\(this\)\.packages\.apply\s*\{/, '$&\n              add(Drink2NowPlayingPackage())');
      if (next === mod.modResults.contents) throw new Error('Could not register the event music native package.');
      mod.modResults.contents = next;
    }
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    // "Listen to music" opens Spotify / Samsung Music / YouTube Music: Android 11+ only lets us find apps we name.
    const manifest = mod.modResults.manifest;
    manifest.queries ||= [{}];
    const query = manifest.queries[0];
    query.package ||= [];
    for (const name of MUSIC_APPS) {
      if (!query.package.some((entry) => entry.$?.['android:name'] === name)) query.package.push({ $: { 'android:name': name } });
    }
    const application = manifest.application[0];
    application.service = (application.service ?? []).filter((service) => service.$['android:name'] !== SERVICE);
    application.service.push({
      $: {
        'android:name': SERVICE,
        'android:label': 'drink2 event music',
        'android:exported': 'true',
        'android:permission': 'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
      },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.service.notification.NotificationListenerService' } }] }],
    });
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const java = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java', ...mod.android.package.split('.'));
    await fs.mkdir(java, { recursive: true });
    const kotlin = await fs.readFile(path.join(__dirname, 'music/Drink2NowPlayingPackage.kt'), 'utf8');
    await fs.writeFile(path.join(java, 'Drink2NowPlayingPackage.kt'), kotlin.replaceAll('__PACKAGE__', mod.android.package));
    return mod;
  }]);
};
