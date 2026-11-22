const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidManifest, withMainApplication, withDangerousMod, withAppBuildGradle } = require('expo/config-plugins');

module.exports = (config) => {
  config = withAppBuildGradle(config, (mod) => {
    const version = require('expo-notifications/package.json').version;
    // SDK 57 can supply this module as a prebuilt AAR rather than a Gradle project.
    const dependency = `implementation (findProject(':expo-notifications') ?: 'host.exp.exponent:expo.modules.notifications:${version}')`;
    mod.modResults.contents = mod.modResults.contents.replace("implementation project(':expo-notifications')", dependency);
    if (!mod.modResults.contents.includes(dependency)) mod.modResults.contents = mod.modResults.contents.replace(/dependencies\s*\{/, `dependencies {\n    ${dependency}\n    implementation 'com.google.firebase:firebase-messaging:25.0.1'`);
    // The Moments widget refreshes itself in the background with WorkManager.
    if (!mod.modResults.contents.includes('androidx.work:work-runtime')) mod.modResults.contents = mod.modResults.contents.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'androidx.work:work-runtime:2.10.1'");
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(Drink2MomentsPackage())')) {
      const next = mod.modResults.contents.replace(/PackageList\(this\)\.packages\.apply\s*\{/, '$&\n              add(Drink2MomentsPackage())');
      if (next === mod.modResults.contents) throw new Error('Could not register Moments native package.');
      mod.modResults.contents = next;
    }
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    mod.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = mod.modResults.manifest.application[0];
    app.receiver ??= [];
    const widgetReceiver = { $: { 'android:name': '.MomentsWidgetReceiver', 'android:exported': 'false', 'android:label': 'Moments' },
        'intent-filter': [{ action: ['android.appwidget.action.APPWIDGET_UPDATE','android.intent.action.BOOT_COMPLETED','android.intent.action.MY_PACKAGE_REPLACED'].map((name) => ({ $: { 'android:name': name } })) }],
        'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/moments_widget' } }],
      };
    app.receiver = [...app.receiver.filter((entry) => entry.$['android:name'] !== '.MomentsWidgetReceiver'), widgetReceiver];
    app.service ??= [];
    if (!app.service.some((entry) => entry.$['android:name'] === '.MomentsFirebaseMessagingService')) {
      app.service.push({ $: { 'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService', 'tools:node': 'remove' } });
      app.service.push({ $: { 'android:name': '.MomentsFirebaseMessagingService', 'android:exported': 'false' }, 'intent-filter': [{ action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }] }] });
    }
    if (!app.service.some((entry) => entry.$['android:name'] === '.MomentsWidgetJob')) {
      app.service.push({ $: { 'android:name': '.MomentsWidgetJob', 'android:permission': 'android.permission.BIND_JOB_SERVICE', 'android:exported': 'true' } });
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const root = path.join(mod.modRequest.platformProjectRoot, 'app/src/main');
    const java = path.join(root, 'java', ...mod.android.package.split('.'));
    for (const dir of [java, path.join(root, 'res/layout'), path.join(root, 'res/xml'), path.join(root, 'res/drawable')]) await fs.mkdir(dir, { recursive: true });
    const kotlin = await fs.readFile(path.join(__dirname, 'moments/Drink2MomentsPackage.kt'), 'utf8');
    await fs.writeFile(path.join(java, 'Drink2MomentsPackage.kt'), kotlin.replaceAll('__PACKAGE__', mod.android.package));
    for (const [name, source] of Object.entries(resources)) await fs.writeFile(path.join(root, 'res', name), source);
    return mod;
  }]);
};
const resources = {
  'xml/moments_widget.xml': `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
 android:minWidth="120dp" android:minHeight="120dp" android:targetCellWidth="2" android:targetCellHeight="2"
 android:minResizeWidth="120dp" android:minResizeHeight="120dp" android:resizeMode="horizontal|vertical"
 android:updatePeriodMillis="1800000" android:initialLayout="@layout/moments_widget"
 android:widgetCategory="home_screen" android:description="@string/app_name" />`,
  'drawable/moments_widget_background.xml': `<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="#141414"/><corners android:radius="28dp"/></shape>`,
  'layout/moments_widget.xml': `<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/moments_root" android:layout_width="match_parent" android:layout_height="match_parent" android:contentDescription="Moments. Tap to open.">
 <ImageView android:id="@+id/moments_photo" android:layout_width="match_parent" android:layout_height="match_parent" android:scaleType="fitCenter" android:contentDescription="A moment from your circle"/>
</FrameLayout>`,
};
