# Continuous arcade race

The previous Grand Race tested a late fight for first, but once the field had been passed the last stretch could be empty. Crash reviews and a fresh countdown also interrupted real-time play. The daily is now one continuous run.

- Ranked position still measures the original 16 racers. Slower traffic is now generated far ahead of the player at regular distance intervals, moves independently, and occupies physical space. It is drawn in a neutral grey livery and marked T. Passing traffic cannot distort the ranked position. Traffic continues after P1 and right up to the finish.
- Start immediately with three retries. A collision consumes one retry, separates the car from the obstacle, costs speed, and grants 1.25 seconds of protection. The simulation clock and forward distance continue. No hit-stop, countdown, replay or modal interrupts the first three impacts. On a fourth collision, the race ends. Crossing the finish completes the race at the actual position; P1 remains the best result.
- The retry counter reflects remaining recoveries. Zero means the next collision is fatal; the player can still reach the destination. The final screen reports the actual outcome and offers an explicit new game. Existing practice, league, ghosts and coaching remain optional.
- V7 stores the new deterministic simulation and keeps V1–V6 decoding intact. Older sessions are not deleted; their replay links retain the original rules and saved session. The default daily opens the new continuous version so a pre-upgrade save cannot hide the release.

## Game feel

Used [Second Nature](https://secondnature.sunilpai.dev/#patterns) as a reference. Instant retry is implemented as on-road recovery instead of restarting or pausing. Mercy invincibility uses a short, visible outline rather than repeated flashing, and impact feedback is limited to the car and its crash mark, with the existing crash sound. The new rival warning begins 367ms before movement (old recordings retain 200ms). Reduced-motion settings suppress the brief impact highlight. No new control or mode was added.

## Verification

The engine tests run the actual deterministic routes. Across 36 dates covering all 12 circuits, a collision-free reference driver reaches P1 with all retries, passes at least 45 traffic cars, and always has a traffic car within -8m to +72m after 500m of progress. The test verifies real late traffic contact, immediate recovery, exact V7 terminal replay, three successful recoveries then a fourth impact ending the run, and completion outside P1. A separate slow-driver run also verifies traffic stays nearby when braking substantially. Previous V3/V5/V6 and league tests remain. The production browser acceptance exercises actual keyboard and touch controls, the retry counter, advancing race time, terminal game over, current renderer at 60 seconds, and V6 legacy link isolation.

This is an arcade simulation, not a full interacting-vehicle traffic model or a claim of human playtesting. Traffic density, short recovery and warnings are tuning values; playtest with real players before adding more features.
