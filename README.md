# drink2

A native iOS and Android app built with Expo, React Native, and Supabase Auth.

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
