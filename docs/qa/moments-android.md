# Moments Android verification — 27 October 2026

Development implementation, not a release or Play submission. Existing unrelated working-tree changes were preserved.

## Passed

- TypeScript check; nine Moments interaction regressions; 163 existing production regressions.
- Android JavaScript export and native Kotlin/FCM compilation; complete x86_64 debug APK assembled and installed on an isolated Android API 35 emulator.
- Native camera capture → colored caption → remembered audience → real Storage upload → published author feed. The emulated camera produced a black image; physical-camera image quality is not established by this check.
- Native gallery selection of a generated three-second, 1 MB MP4 → native duration/thumbnail extraction → upload → looping video playback in the feed.
- Launcher pin request → rounded square widget → correct received video thumbnail, author and play marker → exact-post deep link. Widget rendering did not create a receipt. Opening the loaded video did; a heart reaction was persisted and visible in the author's private activity sheet.
- Logout cleared the rendered widget to its neutral placeholder. Scoped widget capabilities were separately tested to fail after their associated session logs out.
- Real API/Storage authorization, author-only activity, audience snapshots, blocked interactions, private archive/expiry, idempotent publish retry, fixed-timezone streaks, 47-post pagination, private realtime authorization/new/delete events, and cleanup through the Storage API.
- Merged Android manifest contains the widget receiver/job and the Expo-compatible FCM subclass. No location, microphone, or broad media-read permissions were added.

## Issues caught and fixed during native testing

- Debug network policy blocked HTTP Metro; a debug-only resource overlay now permits it. Release network policy remains HTTPS only.
- Android `replaceAsync` resolves before video metadata is available. Preparation now waits for `sourceLoad`; a regression simulates the delayed metadata.
- Widget links arriving while the author feed was selected used the wrong feed. A regression covers mode switching and subsequent manual tabs.
- Launcher cells need not be square. The widget now draws a square tile and fits it inside its allocated space.
- Android's RemoteViews memory budget follows physical display size, including when logical emulator resolution is overridden. Tile allocation is now bounded by physical dimensions; rejected host updates cannot crash the app.
- A heart in recent reactions no longer consumes one of the three independent emoji slots.

## Evidence

- [Native video feed](moments-video-feed.png)
- [Rounded square widget with video thumbnail](moments-widget-square.png)
- [Author-only activity](moments-author-activity.png)
- [Widget after logout](moments-widget-cleared.png)

These are unretouched emulator screenshots using disposable QA accounts and generated media. The floating Tools button belongs to the development client.

Cleanup completed through the deployed maintenance endpoint (HTTP 200). All QA Storage objects were removed, then the five identities matching this run's exact marker and IDs were deleted. Local fixture session material was removed. The isolated test emulator was stopped; Metro remains running.

## Remaining device checks

Physical-camera quality, front/back switching on a device with both cameras, perceived haptics, OEM launcher/battery behavior, and real background FCM delivery still need physical Android testing. Firebase registration failed in the emulator environment, so this run does not prove remote push delivery. Native expiry alarm timing is controlled by Android; offline launchers may retain a previously rendered snapshot. Video duration is inspected on the native client, not transcoded/verified server-side against hostile clients.

The local Metro server runs in development-client mode on port 8081. The Android widget requires a binary containing the custom native module; Expo Go cannot host the widget.
