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
  return {
    ...expo,
    // Expo Go does not use OTA runtime matching. Avoid recomputing the native
    // fingerprint for each Metro manifest while generated build files change.
    // Release/prebuild configuration retains the native fingerprint policy.
    runtimeVersion: process.env.NODE_ENV === 'development' ? 'sdk58-development' : expo.runtimeVersion,
    plugins: [...(expo.plugins || []), 'expo-video', './plugins/with-delivery-apps', './plugins/with-play-updates', './plugins/with-moments-widget', './plugins/with-share-to-moments', './plugins/with-event-music', './plugins/with-system-bars','./plugins/with-high-refresh-rate',
      // Dictation in the chat composer (system speech recognition). Listed after expo-camera/expo-audio so its
      // microphone description wins over their `microphonePermission: false`. Adds android.permission.RECORD_AUDIO.
      ['expo-speech-recognition', {
        microphonePermission: 'drink2 uses the microphone so you can dictate messages.',
        speechRecognitionPermission: 'drink2 uses speech recognition to turn what you say into message text.',
      }]],
    ios: { ...expo.ios, infoPlist: { ...expo.ios?.infoPlist, CADisableMinimumFrameDurationOnPhone: true } },
    android: { ...expo.android, ...(firebaseConfigured ? { googleServicesFile: candidate } : {}) },
    extra: { ...expo.extra, firebaseConfigured },
  };
};
