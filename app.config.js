const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config: expo }) => {
  const candidate = process.env.GOOGLE_SERVICES_JSON || './google-services.json';
  const firebaseConfigured = fs.existsSync(path.resolve(candidate));
  if (process.env.GOOGLE_SERVICES_JSON && !firebaseConfigured) {
    throw new Error('GOOGLE_SERVICES_JSON must point to an existing google-services.json file.');
  }
  if (firebaseConfigured) {
    const firebase = JSON.parse(fs.readFileSync(path.resolve(candidate), 'utf8'));
    if (!firebase.client?.some((client) => client.client_info?.android_client_info?.package_name === expo.android.package)) {
      throw new Error('google-services.json must contain the Android app com.drink2.mobile.');
    }
  }
  // Google Maps for Cops & Robbers. Android cannot draw a map without its key; iOS falls back to Apple Maps.
  // GOOGLE_MAPS_API_KEY is the Android key; GOOGLE_MAPS_ANDROID_API_KEY overrides it. Set in eas.json and .env. They are restricted to this app's
  // package / bundle id in Google Cloud, so they are safe to ship inside the binary.
  // The chase map is Google Maps in a web view (Maps JavaScript API). A dev server started before the key was added to
  // the environment still finds it in eas.json.
  let easMapsKey = '';
  try { easMapsKey = require('./eas.json').build?.production?.env?.GOOGLE_MAPS_API_KEY || ''; } catch { /* No eas.json: no key. */ }
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY || easMapsKey;
  const mapsAndroidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  // iOS only links Google's SDK when it is given a key of its own. Without one it draws Apple's satellite map, which needs no key.
  const mapsIosKey = process.env.GOOGLE_MAPS_IOS_API_KEY || '';
  return {
    ...expo,
    // Expo Go does not use OTA runtime matching. Avoid recomputing the native
    // fingerprint for each Metro manifest while generated build files change.
    // Release/prebuild configuration retains the native fingerprint policy.
    runtimeVersion: process.env.NODE_ENV === 'development' ? 'sdk58-development' : expo.runtimeVersion,
    plugins: [...(expo.plugins || []), 'expo-video', './plugins/with-delivery-apps', './plugins/with-play-updates', './plugins/with-moments-widget', './plugins/with-share-to-moments', './plugins/with-event-music', './plugins/with-system-bars','./plugins/with-high-refresh-rate',
      ['react-native-maps', { ...(mapsAndroidKey ? { androidGoogleMapsApiKey: mapsAndroidKey } : {}), ...(mapsIosKey ? { iosGoogleMapsApiKey: mapsIosKey } : {}) }],
      // Dictation in the chat composer (system speech recognition). Listed after expo-camera/expo-audio so its
      // microphone description wins over their `microphonePermission: false`. Adds android.permission.RECORD_AUDIO.
      ['expo-speech-recognition', {
        microphonePermission: 'drink2 uses the microphone so you can dictate messages and talk on the Cops & Robbers radio.',
        speechRecognitionPermission: 'drink2 uses speech recognition to turn what you say into message text.',
      }]],
    ios: { ...expo.ios, infoPlist: { ...expo.ios?.infoPlist, CADisableMinimumFrameDurationOnPhone: true } },
    android: { ...expo.android, ...(firebaseConfigured ? { googleServicesFile: candidate } : {}) },
    extra: { ...expo.extra, firebaseConfigured, googleMaps: { android: !!mapsAndroidKey, ios: !!mapsIosKey }, googleMapsKey: mapsKey },
  };
};
