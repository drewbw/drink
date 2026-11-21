# Guest web experience

Invite links and QR codes open `https://drink2.co/?invite=<token>`. Guests can join with a name or sign in, then use **Orders**, **Top bar**, and **Gallery**. The interface follows the native app and links to Google Play in the header, every tab, the order builder and the persistent install bar.

`WebBar.tsx` uses the existing `create_drink_request`, `cancel_drink_request`, access, and queue RPCs. The same guest identity owns orders in both clients. Order keys survive retries and refreshes in the same tab. Polling pauses while the document is hidden and refreshes on return.

`web-event-data.ts` reads the existing server counts, roster, event photos and private Storage bucket through the guest session. Gallery uploads are converted to JPEG and remain subject to the existing database and Storage permissions. No service key or new database access policy is used.

`bar-menu.ts` and `DrinkArtwork.tsx` are generated from the native sources. Run `npm run sync:web-assets` after changing the native catalog, stock rules or artwork. Run `npm run test:web`, `npm run test:production`, and the website TypeScript/build checks before release. `scripts/web-order-live-smoke.mjs` requires an explicitly supplied disposable QA event; it tests anonymous joining, ordering, status, cancellation, leaderboard and gallery permissions.

The published Sites checkout is `../drink2-site-source`, with the same Site identity in `.openai/hosting.json`. Keep guest source files mirrored in this directory for app repository delivery; retain the published checkout's own marketing page and layout when deploying.
