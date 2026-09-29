# drink2

A native iOS and Android app built with Expo, React Native, and Supabase Auth.

The `website/` directory contains the source for the DRINK2 homepage at [drink2.co](https://drink2.co/). The live site is deployed from its separate Sites project; changes in this GitHub repo do not automatically deploy the website.

## Run locally

1. Copy `.env.example` to `.env`.
2. Add the Supabase Project URL and publishable key from the project's Connect dialog.
3. Run `npm start`, then open the project in an iOS simulator, Android emulator, or Expo Go.

## Native builds

The `eas.json` profiles are ready for development, internal preview, and App Store / Play Store production builds.

Android package ID: `com.drink2.mobile`

The package ID is permanent after the first Google Play upload. Create the signed Play Store bundle with:

```sh
eas login
eas build --platform android --profile production
```

The production profile creates an Android App Bundle (`.aab`). Its submit profile targets a draft release on the internal testing track.
