# Stock market UI and high-resolution photo upload verification

Verified against `C:\Users\broad\OneDrive\Documents\drink\drink` and Supabase project `aanlrvuwtmunkbmejoeg` on 7 November 2026.

## Delivered

- Personal monitors have a real lowest-price history line, terminal dot, restrained area fill and green downward/red upward indicators. Flat or one-observation history is represented honestly.
- Search lists 100 bottle/pack identities without retailer labels. All 100 real product thumbnails are bundled locally (1,151,994 bytes total), with a category icon fallback. Retailer sources are attached to the bottle rather than selected as a separate monitor.
- 114 retailer listings across four retailer scopes, including 10 bottles with multiple chains. Aliases retain existing monitor settings/history; exact size, pack, flavour, age and container differences remain separate.
- Home can show one personal downward trend and shared verified sales, at most two cards. The greeting keeps exactly the same rendered vertical position as cards arrive. Cards open the correct bottle editor even when it is not already monitored.
- Friends has one main Friends title, no redundant top/list label, and no results surface or prompt before a query is typed.
- Photos decode within a 2048-pixel edge, encode within 6 MiB, and use a bounded preview and film target. Camera frame selection prefers at most 8 MP. Preparation/capture/read/upload stages have deadlines and retry retains the same post ID.

## Automated and live evidence

| Check | Result |
| --- | --- |
| TypeScript `npx tsc --noEmit` | Passed |
| Production regressions | 156 passed |
| Moments regressions | 32 passed |
| Price regressions | 20 passed, including 10,000 deterministic winner simulations |
| Original price database suite | Passed; transaction rolled back |
| Personal monitor database suite | Passed; transaction rolled back |
| Bottle/cross-chain database simulations | Passed; transaction rolled back |
| Browser-adapted setup interactions | Empty start, bottle search, required/precise target, bell preview, saved modes, editing, removal, no results, narrow widths; no page errors |
| Browser-adapted Home/Friends interactions | Greeting y and height unchanged at 320/390/430/768 px; both stock card types render/navigate; quiet blank friend search; unmonitored bottle link opens editor |
| Packaged thumbnail browser decode | 100 valid, zero failed |
| Real catalogue/monitor/Home APIs | Empty QA account, 100 images, fresh shared sales, multi-chain monitor, ringtone persistence and deletion passed |
| Real private photo pipeline | Storage upload, atomic private publish, recipient feed, signed download and lost-response retry passed; no duplicate post or repeated upload |
| Android Hermes export | Passed; `.codex-audit/stock-market-android-export` |
| Backend collector | Version 8 deployed; three popular-brand advertised sale references verified live; no failed checks after update at final inspection |

Database simulations prove strict-below behavior (equal does not alert), actual winning chain in the push body, stale/out-of-stock exclusion, duplicate suppression, legacy alias resolution, private Home scoping and sale evidence invalidation. No simulated push is committed or sent. The API smoke used two disposable private QA accounts; its post, storage objects and both accounts were removed.

The existing user monitor remained present. Daily request reservation cap remains 500. Watched sources are due hourly; three featured sources are due every two hours. Large-scale countrywide monitoring still needs more verified coverage and an explicit collection budget review.

Screenshots and browser harness are in ignored `.codex-audit/price-market-preview/`; screenshot trend data is a simulation fixture, never written into production history. Preview-source hashes are in `.codex-audit/stock-market-preview-proof.json`.

## Boundaries

No Android device was connected (`adb devices -l` returned an empty list). Browser adapters, native module simulations and Hermes export do not establish physical-device peak memory, keyboard/modal behavior or delivered OS notifications. No new signed native binary, store release or OTA release was published. The existing Expo preview serves the revised checkout.

Supabase advisors were reviewed. The new Home definer RPC is intentionally authenticated and explicitly scopes personal watches; private tables remain inaccessible to clients. The price run foreign key received an index. Broader existing project advisories are outside this change; the [Supabase advisor documentation](https://supabase.com/docs/guides/database/database-advisors) explains the reported policy/definer checks.


## Follow-up: reference-led light stock cards

The supplied SpaceX quote reference informed the revised monitor cards: circular bottle identity, bold price, dollar and percentage change below, taller green/red chart with soft area fill, and dated historical endpoints. The add-monitor control is a compact black pill with a fully rounded radius. No invented exchange metadata, after-hours prices or unobserved historical values are displayed.

Price regression coverage is now 25 passing tests, including last-seen catalogue fallback, 30-day history retention, outage gaps, dense-history extrema, 20% deal boundaries and retailer URL validation. Production regressions remain 156 passing. The browser refinement suite passes all 320/390/430/768 widths for the reference card/pill appearance, lowest prices, conditional Home fade, unchanged greeting, Great deal badge and direct sale-to-retailer navigation. Prior monitor creation/edit/removal, friend search and deep-link browser suites also pass after the change.

Reference screenshots: `.codex-audit/price-market-preview/reference-light-pill.png`, `reference-light-cards.png`, `search-lowest-prices.png`, and `home-deal-fade.png`. These screenshots use simulated price fixtures solely to inspect design. Android export is `.codex-audit/price-reference-android-export`; its build log is `.codex-audit/price-reference-export.log`. Physical-device caveats above continue to apply.
