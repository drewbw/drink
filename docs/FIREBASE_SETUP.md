# Android push configuration and device verification

Supabase continues to own DRINK2 accounts, events, permissions, orders, and the notification queue. Expo sends the queued alerts to Android through Firebase Cloud Messaging (FCM). Firebase is only the Android delivery service here; no Firebase database or Firebase Auth is being added.

On 15 October 2026, the supplied `google-services.json` was validated and installed for Firebase project **drink2-29858** (sender ID **305516259006**) and Android package **com.drink2.mobile**. Native build **1.0.3/v34** is signed and bundle-validated, including its Firebase resources, four notification categories and production update configuration. No Analytics dependency was added. The matching FCM V1 service-account key is uploaded and assigned to DRINK2 in EAS. Google OAuth and FCM validation-only requests both returned HTTP 200, confirming key validity and message authorization without delivering an alert. Installation and physical-device delivery testing are still required.

## Complete these steps

1. **Completed:** Firebase project drink2-29858 has an Android app registered as **com.drink2.mobile**. Analytics was not added.
2. **Completed locally:** `google-services.json` is at the DRINK2 app root, beside `app.json`. `app.config.js` automatically loads and validates it. Alternatively, use an EAS file environment variable named `GOOGLE_SERVICES_JSON`; its value must be the generated file path. An explicitly configured file must exist.
3. **Completed:** the matching service-account key is assigned through EAS production → Google Service Account → Push Notifications (FCM V1). The original private key stays outside the repository. Never put it in an `EXPO_PUBLIC_` variable, the website, or the app bundle. For future rotation, use the same Firebase project and update the EAS FCM V1 key.
4. **Build completed:** upload `release/DRINK2-1.0.3-v34-four-notifications.aab` through Play internal testing and install the new app on a physical Android phone. v34 supersedes v33 with the four notification categories and Settings switches. Allow notifications and verify the Settings registration result. A token should then appear in `device_push_tokens`.
5. From another device, test event invitation, your drink delivered, someone ordered a drink and event ended while the recipient app is open, backgrounded, and closed. Confirm each saved category/master/sound opt-out, notification tap navigation, logout/account switching and [device checks](ANDROID_DEVICE_CHECKS.md). Kick/re-entry/role notices stay in-app. Expo Go and JavaScript export do not verify physical push delivery.

If registration reports a Firebase Installations API 403, check Android/API restrictions on the Firebase key. For a Play-installed app, restrictions must use the Play **app-signing** certificate rather than only the upload certificate.

The native SDK determines whether registration is possible; an OTA publisher's local Firebase-file flag cannot disable an already configured phone. Native registration failures are surfaced rather than claimed as successes. `google-services.json` is ignored by Git but allowed into the EAS build upload. Service-account files are excluded from Git and build uploads.

Primary instructions: [Expo FCM credentials](https://docs.expo.dev/push-notifications/fcm-credentials/) and [push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/).

## Update delivery

The new native version is **1.0.3**, with `production` and `preview` EAS Update channels and an app-version runtime policy. An initial native rebuild is required for the new update module/configuration; older installed builds cannot acquire that native functionality through a JavaScript update.

The app checks at launch and on foreground, at most hourly. Optional prompts can be dismissed for 24 hours. Critical store updates cannot be dismissed. OTA changes download/reload only after the user taps Update now.

After the rebuilt app is verified, compatible JavaScript updates can be published with `eas update --channel production --environment production --message "Describe the update"`. Native module/configuration changes require another native build and a compatible runtime version.

The public-read `app_release_policy` table is intentionally empty. Seed the Android or iOS row only when the referenced build is actually available in its store. `latest_build` announces an optional update; `minimum_build` makes lower builds require an update. Never point users at an unreleased version or set a critical minimum before the store rollout is available to them.

Reference: [EAS Update setup](https://docs.expo.dev/eas-update/getting-started/).
