# Moving doors and the hunter (V9)

Two changes to the existing race, without another mode, control, countdown or retry budget.

## Moving doors

Some ordinary traffic in Adapt and Survive travels as a synchronized pair at the same speed and distance. Every pair independently opens and narrows its passing gap on a deterministic five-second clock. At least 400 ms before either lateral movement, a small road label changes to GAP OPENING or GAP CLOSING. The opening is cyan; the caution label is amber. The physical cars, not an invisible trigger, define the available space.

At its tightest, the two car centers are 7.2 m apart; at its widest, 10.9 m. The gap never completely closes, so a precise driver can still squeeze through. The player can instead brake and time the wider opening. The paired cars have no access to the player's future input and retain their longitudinal speed. Both cars are ordinary traffic, not ranked competitors.

A reproducible scenario from 2027-01-03 at tick 1882 (pair 120/121), using the same slightly offset steering policy:
- Rushing the gap: 1.600 s to get past, one real impact on car 121.
- Tapping brake for ten simulation ticks (167 ms): 1.467 s, no impact or retry spent.

This is one demonstrated choice, not a claim that braking always beats steering.

## The hunter

The first time the player reaches P1, the actual nearest ranked rival becomes the hunter. It keeps its position, speed and lane at activation. No replacement car, extra opponent, teleport or artificial position reset.

The hunter's own repeating attack/coast pace gives it a chance to retake first: 76 m/s target for 100 ticks, then 56 m/s for 140 ticks, with acceleration/deceleration capped at 12 m/s². Its passing line follows the same authored corridor, with bounded steering. It does not read raw inputs, future positions or continuously match the player's speed. It is excluded from scripted defensive moves after activation so a fictional second version of the same car cannot influence the pack. The existing collision and ranking logic use its actual updated pose.

A HUD gap and small HUNTER label identify the rival. Keeping P1 is an accomplishment, but reaching the destination at any rank still completes the race. All three retries carry over.

## Proof

- 48 reference-driver runs on all 12 circuits finished P1 without spending a retry (66.25–67.55 s). Each encountered 12 moving pairs; traffic remained present after 500 m. Slow-driver traffic coverage also passes.
- The hunter actually retook P1 on 25 occasions across 17 of those runs. The driver took first back all 25 times.
- Browser checks drove the actual production UI with keyboard events and the deterministic frame clock. Same pair shown narrow and then open, position changed P1 → P2 → P1 with all three retries, 66.65 s P1 finish. A separate race spent one retry early and finished all three levels without interruption.
- V9 uses a new daily storage key and replay version, so V1–V8 links retain their original physics. Added nine V8 baseline trajectory/input/codec cases to the existing 69; all 78 match.
- 46/46 tests, strict typechecking and quality gate passed, plus production build. No additional dependencies, shader passes, menu, or input control.

The new mechanic deliberately maintains a navigable narrow route rather than making full-width blocking walls. Human difficulty calibration is still needed; the reference driver is an automated solvability check, not a human playtest. As in previous rules, NPC-to-NPC collision impulses are not simulated.

The production source budget increased from 5,578 to 5,636 noncomment code lines (58), and 1,350 to 1,391 AST branch sites. The strict gate remains enforced with these explicit, limited new budgets. Zero unsafe or non-null assertions in production code. See `tests/tactical.test.ts` and `scripts/progressive_browser.py` for reproducible evidence.
