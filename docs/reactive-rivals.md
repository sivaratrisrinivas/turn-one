# The Butterfly Effect

One mechanic, no additional mode or controls. The existing daily race now has rivals who commit to the side you make them believe you will use. If a defender slides into a nearby follower's lane, the follower briefly brakes. Steering in the other direction can turn the defense into an opening.

## Rules

- A closing player within a 23–39m window, already on one side of the car and moving laterally toward that side, can draw a response. A defender needs room for its move. Spinouts do not defend.
- The warning arrow labels the actual defender beginning 200ms before it moves. The lateral shift is capped at 1.65m, eased in over half a second, held for 1.2 seconds, and eased out. Each rival commits at most once. No reactive chasing, no random rerolls. Only one active defense at a time.
- One follower can brake in response to an actual lane intrusion within 5–19m ahead. The brake wave loses at most 3.2m of forward distance over 0.8 seconds; the actual speed reduction and brake lights follow that curve.
- Physical positions determine collisions, passing, near misses, and the existing crash review. No bonus buttons, stats, new menus, upgrades or separate ranked mode.
- V5 introduced reactive three-turn daily races. V6 retains the same mechanic in the ten-turn Grand Race. Existing v1–v5 links keep their original simulation. V5 records the new daily rules with the same input stream format. A pre-upgrade daily already played today retains its attempts and rules. League, tour, free practice and gauntlet remain unchanged.

## Evidence

- A real reference-driver prefix on Jan 2, 2027 draws #13 to the right at tick 74. A branch using the existing steering controls passes #13 on the opposite side by tick 171. The **same complete input prefix** on the old scripted course crashes into #13 at tick 154. This demonstrates a real opening, not a score bonus.
- A Jan 8 reference run causes #14 to defend and #15 to brake at tick 109. The test reconstructs both sides of the event and verifies the follower is in the invaded lane, actual brake lights are active and replay matches the original. The browser fixture ends in a genuine crash and replays the move using the existing Pit Wall scrubber.
- Across 120 date seeds (all 12 circuits), every new daily has a collision-free first-place reference solution; 434 defense moves and 17 seeds with a follower brake wave in this particular driver sweep. The original 120 scripted daily seeds are also independently checked. This establishes solvability and mechanic coverage, not human difficulty or retention.
- See engine tests and `scripts/reactive_browser.py`. Visual tells are always visible on reacting cars, including in replay; existing crash review explains the cause.

## Limits

Bounded behavior layered on the existing stylized, course-authored trajectories, not a full multi-agent car physics simulator. A follower responds only if it is actually affected, so not every defense produces a brake chain. Keep the proven safe route and the six-try loop; measure whether new human players read the cue and voluntarily try a feint before adding more mechanics.
