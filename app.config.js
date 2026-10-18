const fs = require('node:fs');
const path = require('node:path');
const { expo } = require('./app.json');

module.exports = () => {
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
    plugins: [...(expo.plugins || []), './plugins/with-delivery-apps', './plugins/with-play-updates'],
    android: { ...expo.android, ...(firebaseConfigured ? { googleServicesFile: candidate } : {}) },
    extra: { ...expo.extra, firebaseConfigured },
  };
};
