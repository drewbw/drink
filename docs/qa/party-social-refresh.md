# Party question refresh — 29 October 2026

The four question games now use 80 edited cards each: Most Likely To, Never Have I Ever, Would You Rather and Quickfire. The set retains the strongest 80 existing social prompts and adds 240 new ones, replacing the larger filler-heavy banks. Imposter and Taboo retain their word decks. The six available games contain 966 cards in total. Categories still interleave, and a game does not repeat a card before exhausting its deck.

Examples:

- Most Likely To: “send ‘wrong chat’ when it was absolutely the right chat”.
- Never Have I Ever: “used a group chat as a jury for a personal disagreement”.
- Would You Rather: “Have every excuse you use rated out of ten” or “Have every joke you make fact-checked”.
- Quickfire: “Name three signs a group plan is never happening.”

The source is `src/lib/partySocialDeck.ts`, assembled in `partyCatalogue.ts`. `scripts/build-party-social-refresh.cjs` generates the content migration from that same catalogue. Edition-specific IDs begin at 100000, separate from older cards. New rooms select only active cards; older cards remain stored so already-started rooms can finish their original decks. The refresh does not modify stored rooms, votes, scores, roles, permissions or current prompts.

Migration `20261029084154_party_social_refresh.sql` was applied to the configured DRINK2 Supabase project. The remote migration version is reflected in the local filename.

Validation:

- TypeScript passed. Local simulation completed 231 games and 2,955 rounds with 48,343 assertions, including uniqueness, category balancing, all player counts and equal-turn completion.
- All 163 production regressions and 20 Moments regressions passed. Production checks include the party UI and privacy flows.
- Database dry runs and post-deployment regressions ran inside BEGIN / ROLLBACK. New room decks contain exactly 80 active, distinct cards for each edited game; older inactive card IDs still deal correctly. Private content remains inaccessible directly to authenticated clients. Existing library privacy and timed-turn regressions passed.
- Exact live verification matched all 320 source cards, including choices and categories, with zero mismatches. Unfinished stored rooms have no missing cards. One already-finished October 19 room refers to 20 IDs retired by an earlier migration; this refresh leaves that historical record unchanged.
- Security advisor reported zero ERROR findings. Existing anonymous-access policy and leaked-password-protection warnings remain unrelated.
- Android Metro returned HTTP 200 and Expo remains running. No native release was built. Physical-device UI and multiplayer interaction have not been manually verified in this revision.
