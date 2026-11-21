# Party games

Open an active event or Outing and tap the subtle **dice icon** beside Back. Games use a dedicated screen, keeping the existing dashboard tabs intact.

## Play

- **Most Likely To:** private nominations, shared results, tied winners, one point for each player who picked a winner.
- **Imposter:** one hidden imposter receives only the category. Crew receive the secret word. Read roles privately, give clues during a two-minute discussion, then vote. A strict majority catches the imposter. Crew earn one point if caught; otherwise the imposter earns two. Self-voting is disabled.
- **Never Have I Ever:** anonymous yes/no/skip answers. Results contain totals only. No scores, named answers, or confession history.
- **Would You Rather:** 300 paired choices, private selections, a shared percentage split, and an invitation to hear each side.
- **Quickfire:** three seconds to read a hidden category, then five seconds to name three different answers. The group judges; three valid answers earn one point.
- **Taboo:** 60-second description turns. Only the clue-giver receives the word and five forbidden clues. Correct guesses earn a point; passes do not.

The six available games are Most Likely To, Never Have I Ever, Imposter, Would You Rather, Quickfire, and Taboo. The original three support 3–16 players; the others support 2–16. Vote games have 5, 10, or 15 rounds. Timed games have 1, 2, or 3 turns per player with a fixed rotating roster.

Each game has an optional sip rule, explained under How to play and applied to the actual round result at the reveal:

- Most Likely To: the nominated winner takes one sip; tied winners each take one.
- Never Have I Ever: people who answered “I have” take one sip. No names are shown on screen.
- Imposter: a caught imposter takes one; if they escape, each crew member takes one.
- Would You Rather: the smaller side takes one; a tie means one together; consensus means no sips.
- Quickfire: three valid answers let the player nominate someone for one sip; a miss means one for the player.
- Taboo: three or more correct guesses let the player nominate someone for one sip; fewer means one for the player.

Any drink works and every sip or card can be skipped. The app never tracks, verifies, or pressures drinking. Questions remain non-R18.

The six retained decks contain **1,926 play cards**: 220 Most Likely To, 220 Never Have I Ever, 346 Imposter, 300 Would You Rather, 540 Quickfire, and 300 Taboo. Imposter and Taboo intentionally share vocabulary. No card repeats until the deck has been used. Retired Hot Takes, Charades, and Mind Meld definitions stay internal so existing sessions can finish; the library and both local/server creation paths offer exactly six games.

The library shows only covers and names: no marketing intro, filters, descriptions, time estimates, or catalogue counts. Existing cover PNGs are unchanged. Event/Outing titles use the full width and wrap; the Games icon occupies the leading toolbar beside Back. Timed-game controls stay docked, with a compact layout on small screens. Artwork provenance is in assets/games/README.md.

**One phone** works locally after launch. Enter names or use event names. The screen is covered between players and when the app goes into the background. A local game remains in memory while the screen is open; ending/leaving the screen discards it. It is not a durable saved game.

**Our phones** uses one multiplayer room per event. Each event member explicitly joins its lobby. Starting locks the roster. Late arrivals can view the reveal and join the next game. Reopening Games resumes the active room. A disconnected game host can be replaced by a player after 90 seconds without a heartbeat. Event hosts can also end an abandoned game. A host can reveal incomplete votes after the 60-second voting window; missing answers count as skipped. Imposter role acknowledgement also has a 60-second escape hatch. Rooms become unavailable after 12 hours without an action or when the event ends.

## Data and access

`private.party_rooms` stores the authoritative game. The device never chooses live secret words, imposters, winners, or scores. Individual ballots are erased immediately after their result is calculated. Mind Meld's intentional named answer groups remain in the current round result; other private ballots do not. Private tables and dealer/scoring helpers are inaccessible to client roles. The `party_snapshot` and `party_action` public RPCs wrap private functions that check authenticated event membership. Event-row locking serializes creation and actions. Session IDs, round numbers, and monotonic performance-card cursors reject stale writes; repeated answers retain the first choice. Clients receive only their own role, their own current answer, public progress, and completed results. Charades and Taboo cards are redacted from everyone except the current performer. Quickfire categories are hidden from everybody until the timer starts.

Starting a timer twice cannot extend its deadline. Score/pass actions do not reset it. Expired Charades/Taboo actions finish the turn without awarding late points. Quickfire permits group judgement after the clock. Other players may close an expired Quickfire turn without a point after a 30-second judgement grace; expired acting turns can be closed immediately. A host may skip a player who has not started after 60 seconds.

`public.party_game_signals` contains only an event ID and revision. Membership RLS protects it. Realtime signals trigger coalesced refreshes; a five-second poll while playing provides recovery if a signal is missed. Refreshing pauses off-screen and in the background. Server timestamps align the displayed timers.

These are social games, not a secure voting platform. People can still show each other their screens or reveal their own role.

## Validation

```powershell
npm run typecheck
npm run test:production
node scripts/party-regressions.cjs
npx expo export --platform all --output-dir .expo-party-games-final --max-workers 2
```

`party-regressions.cjs` completes 231 games / 2,955 rounds across all supported group sizes and turn counts, plus catalogue, Unicode matching, expired timer, retry, and deck-exhaustion checks. Nine game UI regressions are included in the production suite. Run both `scripts/party-database-regressions.sql` and `scripts/party-library-database-regressions.sql` inside transactions followed by `ROLLBACK`; all fixtures are disposable. The migrations retain original card IDs for existing rooms.

`party-live-smoke.mjs --prepare` creates four disposable anonymous QA accounts and a private QA event using only the public key. It records their IDs and temporary sessions in ignored `.codex-audit/party-live-fixture.json`, then exercises all six current games with independent clients and concurrent writes. Delete that exact test event and those accounts through an administrative database connection after testing; remove the local fixture file too. On the Streamline3 development network, set `NODE_EXTRA_CA_CERTS` to the project certificate before running Node network tests.

The implementation was checked in a React Native Web rendering of the actual screens and against the deployed RPCs. Both native Hermes bundles were exported. Physical-device haptics, app-switch privacy timing, and native navigation still need a device test before a store release.
