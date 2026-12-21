# drink2


drink2 makes drink ordering at events smooth for both bartenders and guests.  

This is a native Android app built with Expo, React Native, and Supabase Auth.

The `website/` directory contains the source for the DRINK2 homepage at [drink2.co](https://drink2.co/). The live site is deployed from its separate Sites project; changes in this GitHub repo do not automatically deploy the website.


you can find this app on the google play store here: https://play.google.com/store/apps/details?id=com.drink2.mobile


please feel free to contribute :)

we hope you like the app

- drew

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

## License

drink2 is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You're free to read, run, modify and share the code for personal, hobby, educational, research or nonprofit use.

**Commercial use is not allowed without permission.** If you'd like to use drink2, or any part of it, to make money, ask first by contacting [@drewbw](https://github.com/drewbw) on GitHub. Commercial licences are granted case by case.
