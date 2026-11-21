# DRINK2 price history and monitors

The green cash icon beside the Home wordmark opens the personal monitor list. A new account starts empty. Monitors are unboxed white quote sections with a bold price, change figure, real all-time sparkline and a compact black setup pill. No card backgrounds or rounded outer containers are used.

## Bottle-first browsing and alerts

Search the 555-bottle catalogue, showing its lowest fresh available quote or an explicitly marked Last seen price. Every bottle has a genuine supplier thumbnail; the original catalogue is packaged locally and new spirits use retailer-hosted images, with a category icon fallback. Search labels contain bottle and pack information rather than a retailer-specific product identity.

Opening any bottle goes to its own full-screen Price history page. This works without creating a watch. All is selected by default. The page includes all-time chart coverage, day/week/month/quarter/year filters, retailer comparison lines, recorded low/high values and an exact dated observation log. The log pages backward by timestamp and offer ID; a fixed as-of timestamp prevents new observations from disturbing pagination. Out-of-stock observations remain visible in the log and break the corresponding plotted series.

The Set price alert pill opens the existing alert editor. Enter a required NZD threshold and choose Ringtone or Notification. Editing retains existing settings; removing a monitor cancels its pending notifications. History viewing does not create a monitor or notification subscription.

## What history exists

All 555 bottles have at least their genuine initial captured listing observation saved. Actual collection began on 7 November 2026 in New Zealand (6 November UTC). Older prices that were never observed are not available and are never invented. A single genuine observation is shown as a dated point. Repeated unchanged prices remain an honestly flat history.

Price observations are retained indefinitely. The previous 90-day deletion has been removed. Operational check diagnostics still expire after 30 days. Overview and full-screen chart projections span every recorded date, preserving endpoints and bucket extremes when dense. The underlying complete observation log remains exact and paginates without a 30-day or 720-observation cutoff. Graph display sampling does not delete observations or restrict the available date range.

`get_bottle_price_history` is authenticated, resolves legacy bottle aliases, validates period/cursor/retailer membership, and exposes only public catalogue/price information. It does not expose another user's watch list. Its private chart helper is not client executable.

## Coverage and collection

The current pilot covers 555 distinct bottle/pack identities (367 spirits), 569 retailer listings and 10 bottles with verified comparisons across more than one chain. Sources include Liquorland, Thirsty Liquor Papakura, Big Barrel and Wine Central. Exact size, pack count, flavour, age and container differences remain separate. This is a curated catalogue, not a verified national sales ranking or a guarantee that every chain stocks every bottle.

Liquorland quotes are advertised prices that can vary by store. Thirsty quotes are explicitly Papakura listings. Neither should be presented as a guaranteed national checkout price.

The original 114 catalogue sources receive daily baseline checks. The 250 additional sources retain their captured starting price and are checked hourly once someone follows the bottle. Watched sources have hourly priority. Three selected shared-sale sources are due every two hours. Catalogue failure retries wait at least a day; watched/featured failures retain exponential backoff. Work is claimed in batches of two with expiring leases.

The request reservation cap remains 500/day. Each check reserves two requests for an independent confirmation fetch, allowing up to 250 listing checks/day. Watched listings are prioritized, followed by featured sales and then daily catalogue history. As watch volume grows, this cap can delay daily coverage; increasing capacity requires an explicit budget review. Provider credits can differ from request counts.

A changed price requires a fresh independent second fetch, exact identity/size/pack/currency evidence and visible price proof. Changes above 40% are held for review. Ambiguous members-only/multibuy prices fail closed. Current-price comparisons and thresholds exclude unavailable quotes and prices older than two hours.

## Home and notifications

Home shows at most two stock quotes below the greeting, with an overlay white fade only when valid quotes exist. A personal recent price drop opens that bottle's history. A featured advertised sale opens the verified HTTPS retailer listing directly. Great deal requires at least 20% savings against a genuine advertised reference or recorded prior quote. Sale charts use the displayed retailer's observations, and stale/missing evidence removes sale badges.

Below means strictly below the configured target. Equal-to-target quotes do not notify. Fanout is serialized across chains, and a user/product cooldown allows at most one alert per day. The push names the actual fresh lowest chain. Removing/changing a monitor cancels outdated pending notifications.

Ringtone uses the bundled bell and its own Android channel; Notification uses a quiet standard push. Both respect notification preferences, permissions and OS sound/DND controls. They are not incoming calls or repeating alarms. Expo Go does not establish physical push delivery.

## Security and operation

The provider key stays in encrypted Supabase Vault (`drink2_firecrawl_api_key`) or the Edge secret `FIRECRAWL_API_KEY`. Never put provider credentials in public Expo variables, fixtures, source or logs. The collector endpoint uses its own private random worker token. Claim/completion/secret RPCs remain service-only. Client price writes and provider secret reads are denied.

The catalogue evidence is in `supabase/seed/bottle-market-nz.json`. The reviewed alias import is generated by `scripts/build-bottle-market.py` and `scripts/build-bottle-migration.py`; thumbnails by `scripts/cache-price-product-icons.py`. Existing monitor thresholds, histories and legacy IDs survive alias migration.

Disable collection with `update private.price_monitor_config set enabled=false where singleton;`. Inspect sources, offer timestamps and diagnostic error codes without selecting secrets.

## Verification

- `npx tsc --noEmit`
- `npm run test:prices` (25 checks including 10,000 deterministic price-winner simulations)
- `npm run test:production` (156 checks)
- `scripts/price-market-database-regressions.sql`
- `scripts/personal-price-monitor-regressions.sql`
- `scripts/bottle-market-database-simulations.sql`
- `scripts/complete-price-history-regressions.sql` (2,306 exact observations over 144 days, tied timestamps, all-time chart coverage, paging, retailer/period scope, daily collection and budget checks)
- `node scripts/full-price-history-live-smoke.cjs` (all catalogue authenticated live bottle history endpoints; uses one disposable identity with no watches; delete its explicitly tagged QA account afterward)

Database simulations roll back every fake quote, watch and push. Browser-adapted checks cover unboxed surfaces at 320/390/430/768px, history-first browsing, setting/editing alerts, a single real observation, old archive dates, retailer filtering, stale filter responses, paging/retry and failed-load recovery. Screenshot chart fixtures are simulations, never production history.

The latest Android JS export and Expo preview source proof verify the revised app source. Native device navigation, memory, keyboard behavior and delivered OS pushes still require a connected phone. This change does not publish an OTA or store release.

Clear stores the current deal generation per account. Routine checks retain that generation; a changed price, reference price or availability creates a new one, allowing a later promotion at the same price to return.
