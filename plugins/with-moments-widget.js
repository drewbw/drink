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
    // Second widget: Camera / Upload pills plus the latest moment, resizable.
    const quickReceiver = { $: { 'android:name': '.MomentsQuickWidgetReceiver', 'android:exported': 'false', 'android:label': 'Moments quick post' },
        'intent-filter': [{ action: ['android.appwidget.action.APPWIDGET_UPDATE','android.intent.action.BOOT_COMPLETED','android.intent.action.MY_PACKAGE_REPLACED'].map((name) => ({ $: { 'android:name': name } })) }],
        'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/moments_quick_widget' } }],
      };
    app.receiver = [...app.receiver.filter((entry) => !['.MomentsWidgetReceiver', '.MomentsQuickWidgetReceiver'].includes(entry.$['android:name'])), widgetReceiver, quickReceiver];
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
    for (const dir of [java, ...['layout', 'xml', 'drawable', 'drawable-v31', 'values', 'font'].map((name) => path.join(root, 'res', name))]) await fs.mkdir(dir, { recursive: true });
    const kotlin = await fs.readFile(path.join(__dirname, 'moments/Drink2MomentsPackage.kt'), 'utf8');
    await fs.writeFile(path.join(java, 'Drink2MomentsPackage.kt'), kotlin.replaceAll('__PACKAGE__', mod.android.package));
    for (const [name, source] of Object.entries(resources)) await fs.writeFile(path.join(root, 'res', name), source);
    // Brand font for widget text. The widgets draw their words into bitmaps with
    // these (RemoteViews ignore @font in layouts), so they ship as res/font.
    const manrope = path.dirname(require.resolve('@expo-google-fonts/manrope/package.json', { paths: [mod.modRequest.projectRoot] }));
    for (const [weight, name] of [['500Medium', 'manrope_medium'], ['600SemiBold', 'manrope_semibold'], ['700Bold', 'manrope_bold']]) {
      await fs.copyFile(path.join(manrope, weight, `Manrope_${weight}.ttf`), path.join(root, 'res/font', `${name}.ttf`));
    }
    return mod;
  }]);
};
// Moments quick post widget. Palette from src/theme.ts: ink #11110F, surface
// #F5F5F2, hairline #E6E6E1, white canvas. Pill labels are Manrope bitmaps set
// from Kotlin (quick_*_label); the picker preview/initial layout uses system text.
const ANDROID = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const PILL = {
  camera: { background: 'moments_quick_pill_ink', description: 'Camera. Take a photo for Moments.', text: 'Camera', color: '#FFFFFF' },
  upload: { background: 'moments_quick_pill_light', description: 'Upload. Choose a photo or video for Moments.', text: 'Upload', color: '#11110F' },
};
/** One pill: icon plus label, 44dp tall, fully rounded. `label`: 'bitmap' (set at runtime), 'text' (preview) or null (icon only). */
const pill = (kind, size, label) => `<LinearLayout android:id="@+id/quick_${kind}" ${size} android:layout_height="44dp" android:background="@drawable/${PILL[kind].background}" android:gravity="center" android:orientation="horizontal" android:paddingStart="14dp" android:paddingEnd="14dp" android:contentDescription="${PILL[kind].description}">
  <ImageView android:layout_width="20dp" android:layout_height="20dp" android:src="@drawable/moments_quick_ic_${kind}" android:importantForAccessibility="no"/>${label === 'bitmap' ? `
  <ImageView android:id="@+id/quick_${kind}_label" android:layout_width="wrap_content" android:layout_height="20dp" android:layout_marginStart="8dp" android:adjustViewBounds="true" android:scaleType="fitCenter" android:importantForAccessibility="no"/>` : label === 'text' ? `
  <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp" android:fontFamily="sans-serif-medium" android:includeFontPadding="false" android:maxLines="1" android:text="${PILL[kind].text}" android:textColor="${PILL[kind].color}" android:textSize="14sp" android:importantForAccessibility="no"/>` : ''}
 </LinearLayout>`;
/** Root: white surface, hairline edge, the system widget corner radius on Android 12+. */
const quickRoot = (orientation, children) => `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout ${ANDROID} android:id="@android:id/background" android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/moments_quick_widget_background" android:clipToOutline="true" android:gravity="center" android:orientation="${orientation}" android:padding="12dp">
${children}
</LinearLayout>`;
/** Pills stacked on the left, the latest moment (a square, rounded tile) on the right. */
const quickWide = (label) => quickRoot('horizontal', ` <LinearLayout android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:orientation="vertical">
 ${pill('camera', 'android:layout_width="match_parent"', label)}
 ${pill('upload', 'android:layout_width="match_parent" android:layout_marginTop="8dp"', label)}
 </LinearLayout>
 ${label === 'text'
    ? '<ImageView android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:layout_marginStart="10dp" android:background="@drawable/moments_quick_frame_placeholder" android:scaleType="center" android:src="@drawable/moments_quick_ic_upload" android:importantForAccessibility="no"/>'
    : '<ImageView android:id="@+id/quick_frame" android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:layout_marginStart="10dp" android:scaleType="fitCenter" android:contentDescription="Latest moment"/>'}`);
const quickRow = (label) => quickRoot('horizontal', ` ${pill('camera', 'android:layout_width="0dp" android:layout_weight="1"', label)}
 ${pill('upload', 'android:layout_width="0dp" android:layout_weight="1" android:layout_marginStart="8dp"', label)}`);
const icon = (pathData, color) => `<vector ${ANDROID} android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="${color}" android:pathData="${pathData}"/></vector>`;
// Material outlined "photo_camera" and "image".
const CAMERA_PATH = 'M14.12,4l1.83,2L20,6v12L4,18L4,6h4.05l1.83,-2h4.24M15,2L9,2L7.17,4L4,4c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2L22,6c0,-1.1 -0.9,-2 -2,-2h-3.17L15,2zM12,9c1.65,0 3,1.35 3,3s-1.35,3 -3,3 -3,-1.35 -3,-3 1.35,-3 3,-3m0,-2c-2.76,0 -5,2.24 -5,5s2.24,5 5,5 5,-2.24 5,-5 -2.24,-5 -5,-5z';
const IMAGE_PATH = 'M19,5v14H5V5h14m0,-2H5c-1.1,0 -2,0.9 -2,2v14c0,1.1 0.9,2 2,2h14c1.1,0 2,-0.9 2,-2V5c0,-1.1 -0.9,-2 -2,-2zM14.14,11.86l-3,3.87L9,13.14 6,17h12l-3.86,-5.14z';
const surface = (radius) => `<shape ${ANDROID} android:shape="rectangle"><solid android:color="#FFFFFF"/><stroke android:width="1dp" android:color="#E6E6E1"/><corners android:radius="${radius}"/></shape>`;

const resources = {
  'xml/moments_widget.xml': `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
 android:minWidth="120dp" android:minHeight="120dp" android:targetCellWidth="2" android:targetCellHeight="2"
 android:minResizeWidth="120dp" android:minResizeHeight="120dp" android:resizeMode="horizontal|vertical"
 android:updatePeriodMillis="1800000" android:initialLayout="@layout/moments_widget"
 android:widgetCategory="home_screen" android:description="@string/moments_widget_description" />`,
  'drawable/moments_widget_background.xml': `<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="#141414"/><corners android:radius="28dp"/></shape>`,
  'layout/moments_widget.xml': `<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/moments_root" android:layout_width="match_parent" android:layout_height="match_parent" android:contentDescription="Moments. Tap to open.">
 <ImageView android:id="@+id/moments_photo" android:layout_width="match_parent" android:layout_height="match_parent" android:scaleType="fitCenter" android:contentDescription="A moment from your circle"/>
</FrameLayout>`,
  'values/moments_widget_strings.xml': `<?xml version="1.0" encoding="utf-8"?>
<resources>
 <string name="moments_widget_description">The latest moments from your friends.</string>
 <string name="moments_quick_widget_description">Post to Moments with the camera or from your photos, with the latest moment beside the buttons.</string>
</resources>`,
  // Opens at 4x2 (pills + frame); shrinks to the pills alone, down to 2x1.
  'xml/moments_quick_widget.xml': `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
 android:minWidth="250dp" android:minHeight="110dp" android:targetCellWidth="4" android:targetCellHeight="2"
 android:minResizeWidth="100dp" android:minResizeHeight="40dp" android:resizeMode="horizontal|vertical"
 android:updatePeriodMillis="1800000" android:initialLayout="@layout/moments_quick_widget_preview"
 android:previewLayout="@layout/moments_quick_widget_preview" android:previewImage="@drawable/moments_quick_widget_preview_image"
 android:widgetCategory="home_screen" android:description="@string/moments_quick_widget_description" />`,
  'drawable/moments_quick_widget_background.xml': surface('24dp'),
  'drawable-v31/moments_quick_widget_background.xml': surface('@android:dimen/system_app_widget_background_radius'),
  'drawable/moments_quick_pill_ink.xml': `<ripple ${ANDROID} android:color="#33FFFFFF"><item><shape android:shape="rectangle"><solid android:color="#11110F"/><corners android:radius="22dp"/></shape></item></ripple>`,
  'drawable/moments_quick_pill_light.xml': `<ripple ${ANDROID} android:color="#1A11110F"><item><shape android:shape="rectangle"><solid android:color="#F5F5F2"/><stroke android:width="1dp" android:color="#E6E6E1"/><corners android:radius="22dp"/></shape></item></ripple>`,
  'drawable/moments_quick_frame_placeholder.xml': `<shape ${ANDROID} android:shape="rectangle"><solid android:color="#F5F5F2"/><stroke android:width="1dp" android:color="#E6E6E1"/><corners android:radius="16dp"/></shape>`,
  'drawable/moments_quick_ic_camera.xml': icon(CAMERA_PATH, '#FFFFFF'),
  'drawable/moments_quick_ic_upload.xml': icon(IMAGE_PATH, '#11110F'),
  // Widget picker image for launchers before Android 12 (12+ renders previewLayout).
  'drawable/moments_quick_widget_preview_image.xml': `<layer-list ${ANDROID}>
 <item android:width="250dp" android:height="120dp" android:drawable="@drawable/moments_quick_widget_background"/>
 <item android:left="12dp" android:top="14dp" android:width="109dp" android:height="44dp" android:drawable="@drawable/moments_quick_pill_ink"/>
 <item android:left="12dp" android:top="62dp" android:width="109dp" android:height="44dp" android:drawable="@drawable/moments_quick_pill_light"/>
 <item android:left="56dp" android:top="26dp" android:width="20dp" android:height="20dp" android:drawable="@drawable/moments_quick_ic_camera"/>
 <item android:left="56dp" android:top="74dp" android:width="20dp" android:height="20dp" android:drawable="@drawable/moments_quick_ic_upload"/>
 <item android:left="136dp" android:top="12dp" android:width="96dp" android:height="96dp" android:drawable="@drawable/moments_quick_frame_placeholder"/>
</layer-list>`,
  'layout/moments_quick_widget_wide.xml': quickWide('bitmap'),
  'layout/moments_quick_widget_preview.xml': quickWide('text'),
  'layout/moments_quick_widget_stack.xml': quickRoot('vertical', ` ${pill('camera', 'android:layout_width="match_parent"', 'bitmap')}
 ${pill('upload', 'android:layout_width="match_parent" android:layout_marginTop="8dp"', 'bitmap')}`),
  'layout/moments_quick_widget_row.xml': quickRow('bitmap'),
  'layout/moments_quick_widget_icons.xml': quickRow(null),
};
