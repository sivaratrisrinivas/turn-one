# Rival League, Second Chance and Pit Wall

The game's distinguishing rule is that a loss should teach you something. Rather than add car upgrades or grind, this release adds three ways to learn: recognize rivals, repeat the exact mistake, and get one useful tip from a friend.

## Rules

- **Rival League:** Monza (Brake Checker #15), Monaco (Diver #13), Suzuka (Weaver #11), Singapore (Wild Card #8), then the three-turn Las Vegas Night Final. Named opponents retain their archetypes throughout. Supporting cars reinforce the lesson. Win P1 to unlock the next chapter; each session has six attempts. Fail all six and start a new chapter session. Local progress records the best win by attempts, then time.
- **Second Chance:** Available after a physical crash. Reconstruct the exact recorded input stream, branch up to 120 simulation ticks before the crash, and drive past the impact point. The old run remains visible. This is a drill, not an undo on the ranked run; it never spends or refunds attempts.
- **Pit Wall:** A request link contains the actual failed input stream. The coach scrubs the replay and places exactly one Brake, Left or Right marker. The recipient drives the same mode and launch configuration independently with the marker visible. The result link compares two actual attempts; it does not claim success unless one happened. No free-text injection, accounts, database, matchmaking, or automatic posting.

## Compatibility and constraints

The deterministic fixed-step engine is shared by ranked racing, replay, drill, and coaching. The v4 ghost codec adds a league chapter ID; earlier codec versions remain readable. Markers use a bounded simulation tick rather than a free-floating world coordinate. Malformed links, duplicate markers, mismatched result scenarios, and impossible final times are rejected. Ranked mode and isolated drive state are separate. Local progress is not server-authoritative; a URL is a shareable recording, not proof of someone's identity or an anti-cheat leaderboard.

## Evidence

- `npm test`: 25 checks, including 120 extended daily seeds and all five league chapters at three launch qualities (15 reference-driver P1 solutions). The reference driver proves a collision-free solution exists; it does not demonstrate that a human finds each chapter appropriately difficult.
- `npm run typecheck -- --incremental false` and `npm run build`: production compilation and type checks.
- `scripts/league_pit_browser.py`: browser acceptance against the production build. Actual keyboard-triggered ranked crash, actual successful rewind branch, unchanged original attempt and counter; two separate contexts exchange a request, advice, and actual new recording. Mobile touch interaction is exercised. Browser chapter unlocking is verified by loading engine-generated winning recordings, not by claiming a human won five races.
- See [league-browser-results.json](league-browser-results.json) for acceptance output.

## Next playtest

Ask a new player to start without explanation. Can they tell whom to watch, how many tries remain, and why a crash happened? Ask them to retry using Second Chance; then have a friend coach one run. Measure time to first meaningful retry, chapter completion and voluntary link sharing. Adjust lessons and challenge pacing before expanding beyond five chapters. No human retention, adoption, device GPU performance or production deployment is claimed by these automated checks.
