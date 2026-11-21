# Full price history and unboxed quote layout

Verified 7 November 2026 in the nested DRINK2 Expo checkout, with backend changes applied to `aanlrvuwtmunkbmejoeg`.

## Result

The personal monitor list now has unboxed white quote sections. Card backgrounds, rounded outer borders and container padding are removed. The black setup pill remains.

Every bottle opens a dedicated Price history screen before alert setup. All is selected by default. The screen provides date-period tabs, independent retailer lines/filters, low/high observed prices and a complete dated log. An unmonitored bottle can be inspected without creating a watch. Existing alert editing remains available through Set price alert.

The previous chart/API 30-day restriction and 90-day history deletion are removed. Complete exact observations are keyset-paged with an as-of timestamp and `(checked_at, offer_id)` cursor, including tied timestamps from different retailers. Chart projections preserve the entire date range and representative extremes when dense; the full log remains exact. Out-of-stock rows remain in the log and split the plotted availability series.

All active catalogue offers now contribute daily observations within the existing 500 reserved-request daily cap. Watched sources retain hourly priority; featured sale sources retain two-hour cadence. A failed daily baseline waits a day rather than retrying hourly. Every catalogue bottle has its actual initial captured observation inserted where it was previously missing.

## Evidence

- Live authenticated API smoke: all **100** bottles returned a nonempty all-time history and observation log; no personal watch was created. At that check, the API returned **159** records across the catalogue. Proof: `.codex-audit/full-price-history-live-proof.json`.
- Rollback archive simulation: **2,306** exact observations spanning **144 days**, with equal timestamps across retailers. All-time chart coverage extends past 90 days. Paging recovers every row exactly once. Retailer filtering, 1-day filtering, invalid cross-bottle filters, incomplete cursors, daily baseline scheduling, failure cadence and reserved request cap all pass.
- All three existing price database suites pass after the scheduling change. Every simulated quote, device token and push rolls back.
- Price regression suite: **25 passed**, including 10,000 deterministic price-winner simulations and all-time client chart retention.
- Production regression suite: **156 passed**.
- Browser-adapted flow verifies unboxed surfaces and no overflow at **320/390/430/768 px**, all-time default, one real observation, history-first browsing without implicit watches, editing/creating alerts, older archive dates, retailer filters, stale filter-response rejection, cursor paging/retry and failed-load recovery.
- Home regression verifies the conditional white fade, unchanged greeting position, direct featured-sale retailer link, and personal-drop navigation to full bottle history.
- TypeScript and Android Hermes export pass. Export: `.codex-audit/full-price-history-android-export`.
- The disposable API-test account was signed out and removed. No test prices were committed to live history.

Screenshots in `.codex-audit/price-market-preview/final-flat-monitor.png` and `final-history-detail.png` use labelled simulation fixtures for design inspection. They do not establish actual past retail prices. Current preview-source hashes are saved in `.codex-audit/full-price-history-preview-proof.json`.

## Real data boundary

Genuine collection began **7 November 2026 in New Zealand**, corresponding to 6 November UTC. Earlier prices were not collected and cannot be reconstructed from the current retailer listings. No historical prices were invented. Some bottles therefore initially show one observation; unchanged prices correctly produce flat histories. Daily collection grows the catalogue archive from now onward, subject to the unchanged shared request budget.

Supabase advisors were reviewed. The new history RPC intentionally requires authentication and exposes public price data, with explicit active-bottle, period, cursor and retailer-membership validation. Its privileged chart helper remains private and non-executable by clients. [Supabase function security guidance](https://supabase.com/docs/guides/database/functions#security-definer-vs-invoker) supports that boundary. No new missing foreign-key index was reported for this change.

Browser adapters and exported JS do not prove physical-device memory, gesture/keyboard behavior or OS push delivery. No OTA or store release was published.
