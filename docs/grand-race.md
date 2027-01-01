# Grand Race

The main daily is now one continuous ten-turn race, roughly 4.4km and 66–68 seconds for the tested collision-free reference driver. This replaces the new-daily short course rather than adding another menu or changing the game's identity. It is comparable in distance to one racing circuit lap, not a real multi-lap Grand Prix.

- Start P16, finish P1. Six tries are preserved; both a crash and an abandoned ranked run spend a try. The Second Chance drill still reproduces the last two seconds of a real crash without spending an attempt.
- Nine new linked sections follow the circuit's original opening corner: alternating sweeping bends, chicanes and overtaking bends. The field progresses along the entire route. Reactive rivals retain their tells and one committed defensive maneuver.
- The pace is deliberately set so the reference driver first reaches P1 late: 54.73–59.68 seconds in the 120-date sweep, out of 66.25–67.55 seconds total. This is evidence of late lead contention rather than a long empty victory lap.
- The course is rendered with the arcade artwork, visible turn count out of ten, progressive route bar and bounded segment-local terrain atlas.

## Compatibility

V6 retains the deterministic recording model but extends the timing field to 24 bits and bounds input to 12,000 ticks, sufficient even at the minimum simulated speed. The shorter of nibble-packed and run-length encoded inputs is chosen. Typical tested winning links contain about 2,700 base64url characters. Large links use the URL fragment so the server does not have to accept a long query string. V1–V5 remain decodable with original tracks, seeds and physics. Pre-upgrade daily sessions already played today retain their recorded attempt count and rules. Legacy league, tour and free practice remain shorter; Gauntlet remains endless.

## Verification

- 31 engine tests, including 120 Grand Race date seeds across 12 tracks, all first-place collision-free reference solutions; geometry check for nonlocal crossing on every ten-turn circuit; old three-turn and reactive compatibility (120 seeds each), and earlier league and legacy coverage.
- Long recordings above 65.535 seconds round trip with correct time and complete inputs; high-entropy recordings round trip; late physical crash drill and full-length Pit Wall result validated.
- Production browser script exercises the ten-turn daily, six-try display, full-length ghost link, fragment-hosted failure/result comparison, replay scrubbing at 59 seconds and finish. Browser terrain checks inspect the arcade style on four different circuits, mobile and saved visual quality settings. See `grand-browser-results.json`, `arcade-browser-results.json` and `reactive-browser-results-grand.json`.
- Automated reference-driver wins establish that a path exists. They are not human playtesting, evidence of player retention, or native hardware frame-rate measurements.
