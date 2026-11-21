# Expo SDK 58 upgrade — 27-28 October 2026

Upgraded the nested DRINK2 app from SDK 57 to stable Expo 58.0.20, React Native 0.88.0 and React 19.3.0. Expo-managed packages were aligned with `expo install --fix`, including the six patches released on 28 October; the React test renderer matches React 19.3.0. Node 22.14.0 already meets the SDK requirement.

Migration followed the [official upgrade guide](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) and [SDK 58 breaking changes](https://expo.dev/changelog/sdk-58). Native view/scroll refs now use public instance types, list viewability callbacks derive their types from `FlatListProps`, keyboard handling accepts native and web event shapes, and optional list components use `undefined`. The WebView generic is explicit. No legacy TypeScript opt-out was added.

Dynamic app configuration now consumes Expo's supplied static configuration. Release runtime compatibility uses the native fingerprint rather than app version, preventing future SDK 58 updates from targeting an SDK 57 binary with the same product version. Development uses the fixed `sdk58-development` runtime so Metro manifest requests do not hash changing native build outputs. App version and release version code were not incremented, and no update or release was published.

The ignored/generated Android project was regenerated with SDK 58 using the existing config plugins. The Moments plugin resolves the installed notification package's native artifact version, and Firebase messaging remains aligned with the installed Expo notification module.

## Verification

- Expo Doctor: 20/20 checks passed.
- TypeScript: passed with the strict React Native API.
- Moments regressions: 10 passed.
- Production regressions: 163 passed.
- Android production JavaScript/Hermes export: passed.
- Live Metro manifest: HTTP 200, `sdkVersion: 58.0.0`.
- Metro restarted in Expo Go mode at `exp://192.168.1.217:8081`.

The native widget still needs a development binary built for SDK 58. The previous SDK 57 debug binary is not compatible with this server. Expo Go supports app preview but cannot host the custom Android widget.

## Expo Go startup fix — 28 October

Reproduced `[runtime not ready]: Cannot find native module 'ExpoTopicSubscriptionModule'` in Android Expo Go 58.0.5. Notification initialization now uses Expo's native `isRunningInExpoGo()` marker instead of relying on ownership/execution metadata. This keeps the notification package out of Expo Go and preserves native push initialization in development builds, including those reporting `storeClient`. Regression coverage exercises both cases.

Moments' gallery-save calls now import `expo-media-library/legacy`. The package's root exports load `ExpoMediaLibraryNext`, while its old save/permission functions are throwing migration stubs. A download regression checks the supported API and temporary-file cleanup.

The initial native compile encountered the SDK 58 inline-module generator's required `android` output-directory segment. The local temporary-build script now preserves that segment. Compilation progressed past generation, but was stopped to prioritize Expo Go startup and free memory. No SDK 58 APK/native compilation success is claimed by this report.

After the fixes, two cold Expo Go launches reached the actual DRINK2 welcome screen. Evidence: [welcome screen](moments-sdk58-welcome-fixed.png). A LAN manifest request returned HTTP 200 / SDK 58 in about 2.5 seconds; the Android development bundle returned HTTP 200. The server remains in Expo Go mode on port 8081.

The final 58.0.20 patch alignment was also cold-launched successfully in Expo Go, and the welcome screenshot was refreshed from that run. Final checks: TypeScript passed, Expo Doctor 20/20, Moments 10/10, production regressions 163/163. The isolated emulator was stopped afterward and the server was left running.

`node-forge` was updated within its supported dependency range to 1.4.1. The remaining high-severity npm audit finding is the Zod 3 constrained-collection advisory through Expo CLI (three affected dependency entries). Replacing it with Zod 4 would cross the CLI's declared major range, so no incompatible override was added.
