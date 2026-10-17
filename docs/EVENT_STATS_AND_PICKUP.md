# Event stats, pickup and New Year

Implemented 15 October 2026. The database migrations are applied; these client changes have **not** been published to an update channel or included in a new native release. No AAB was built for this change. The existing v34 artifact predates these screens.

## Pickup

The guest order footer has optional Pick up / Delivery pills. Neither is selected initially. Tapping the selected choice clears it. Leaving both empty preserves the existing delivery behavior. Sending is guarded against double taps; retries keep the same idempotency key, while changing the fulfilment choice creates a new order intent.

Pickup tickets have a PICK UP pill in both the guest and bar queue. Hosts/bartenders use **Mark as ready**. This follows the existing atomic completion transaction: exactly one served drink, credit for the person who completed it, and a **Ready for collection** push to the requester. There is no Collected button, extra collection stage, or collection confirmation column. Pickup counts as served when marked ready.

The guest sees READY TO COLLECT in Orders during the existing 90-second recent-completion window. Tapping a ready notification opens that specific completed ticket even after that window; the query still checks requester and completed status. Undo removes the served record and prevents an unsent stale ready alert. If marked ready again, a never-attempted skipped alert becomes eligible again; alerts already sent remain deduplicated.

## Estimates

The overview ends with a native animated mechanical counter and a small Stats action. Aggregates come from one membership-checked server RPC, rather than downloading order history to the phone. Cancelled and unserved orders do not contribute. Undo subtracts the completion again.

- Portions default to **250 mL**. Persisted manual pour ratios take precedence; otherwise strength means light 15:235, standard 30:220, strong 60:190, straight 1:0, or no alcohol 0:1. Ratios divide the portion volume between base and mixer.
- Sugar uses grams per 100 mL for recognized ingredients. Comma/plus mixer blends use equal shares; mint/lime garnish is excluded. Unsweetened spirits are assumed to have no sugar. Unrecognized products/liqueurs/cocktail recipes are unknown, not zero. Mojito is unknown because its short ingredient label does not specify the sweetener. The screen flags partial coverage. Historical rows without linked recipe data also count as unknown.
- Cup height assumes a **9 cm tall, 250 mL cup**, stacked end to end. This is a playful equivalent, not nested-cup geometry.
- Bathtubs use **150 L** each. Ice displacement, actual glass volume and product differences are not measured.

Every panel is labeled ESTIMATE; the footer explains assumptions. These are estimates of served recipes, not proof that anyone consumed their drink. Unknown-only sugar displays a dash. Loading failures show Retry rather than invented zeroes.

Nutrition references checked when implementing the defaults:

| Ingredient | Sugar g / 100 mL | Reference |
| --- | ---: | --- |
| Coke; Diet Coke / Coke Zero | 10.6; 0 | [Coca-Cola NZ](https://www.coca-cola.com/nz/en/brands/coca-cola) |
| Schweppes ginger ale; lemonade; tonic; ginger beer | 9.8; 10.8; 8.9; 11.2 | [Schweppes NZ](https://www.coca-cola.com/nz/en/brands/schweppes) |
| Sprite | 9.9 | [Sprite NZ](https://www.coca-cola.com/nz/en/brands/sprite) |
| Red Bull | 10.8 | [Red Bull NZ ingredients](https://www.redbull.com/nz-en/energydrink/products/red-bull-energy-drink-ingredients-list) |
| Keri apple juice | 11.2 | [Keri NZ cans](https://www.coca-cola.com/nz/en/brands/keri/products/keri-cans) |

Brands can change nutrition. Custom ingredients need recognized nutrition before they contribute to the sugar estimate; they still contribute to count/volume/height.

## Shared New Year midnight

New events save the creator phone's IANA timezone. Existing events default to Pacific/Auckland. The database validates timezone names and returns the actual UTC instant of 1 January midnight for that event, including daylight saving. A phone's own timezone does not change the trigger.

While the app is foregrounded, the overlay uses synchronized server time plus a monotonic timer. It resynchronizes on foreground and every five minutes. It covers the current live/upcoming event or the next eligible joined event within 24 hours. New Year is an overlay, preserving the screen and order draft underneath. Close/X and Android Back dismiss it; dismissal is stored per account/event/year. There is a 15-minute catch-up window after midnight. This does not launch a closed app or wake a locked phone.

Fireworks use a fixed set of native animated particles. Loops stop while backgrounded and respect Reduce Motion. The mechanical counter also respects Reduce Motion. No native package was added.

## Verification and release boundary

- TypeScript and Android Hermes JavaScript export passed.
- 61 production client regressions passed, including optional pickup/retry changes, ready wording, specific-ticket notification taps, timezone boundaries and dismissal persistence.
- `scripts/event-stats-pickup-regressions.sql` passed against production inside a rolled-back transaction: ratio arithmetic, partial nutrition, completed-only aggregates, pickup alerts, completion/undo/retry, host credit and authenticated access denial.
- Push batches, four notification categories and send-time access checks passed again. The rolled-back 401-person / 600-order / 400-serve simulation passed again.
- Actual components were rendered through a temporary React Native Web harness at 390×844 and 320×568: stats scrolling, close controls, counter updates, optional selection and fireworks were checked. This is layout verification, not a native phone performance test.
- Device push remains unverified. A physical Firebase-configured build, a registered token, allowed notification permissions and a second phone are required. See [device checks](ANDROID_DEVICE_CHECKS.md). No new native artifact or OTA was published.

The Supabase advisor still reports existing anonymous-auth access notices, intentionally closed private tables, unused indexes and disabled leaked-password protection. New aggregate/clock functions check event membership, have an empty search path and deny unauthenticated execution. This work does not claim the whole shared database is free of advisor findings.
