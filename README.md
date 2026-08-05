# DRINK

A native iOS and Android app built with Expo, React Native, and Supabase Auth.

## Run locally

1. Copy `.env.example` to `.env`.
2. Add the Supabase Project URL and publishable key from the project's Connect dialog.
3. Run `npm start`, then open the project in an iOS simulator, Android emulator, or Expo Go.

## Native builds

The `eas.json` profiles are ready for development, internal preview, and App Store / Play Store production builds. Before publishing, replace `com.drink.mobile` in `app.json` with the final unique bundle and package identifier.
