# Player-feedback release: the road remembers

The playtester liked the prototype but missed the try limit and found the loop too short. The response is a longer sequence of decisions that makes failures worth learning from, not simply more asphalt.

| Feedback | Change |
| --- | --- |
| Objective and limits unclear | "Start last. Finish first." plus persistent position, try count, current turn and race progress |
| Failure isn't sufficiently informative | Actual last 0.8s at half speed, involved rival or impact point highlighted, short cause/lesson, new persistent scar |
| Loop too short | Three connected sections: original opening corner, fast chicane, final overtaking corner; no resets between turns |
| Learning costs daily tries | Separate unlimited single-corner practice and loads/saves independent of daily |

## Rules and compatibility

- Starting P16, win by crossing the full course P1. A wreck, non-P1 finish or abandoned run spends one try. Lights-out reserves the attempt in local storage; reload does not restore it. Storage-denied browsers cannot enforce persistence across reload.
- Daily and Tour: six attempts. Practice: unlimited retries; keep the last six recordings to bound memory. Free practice doesn't earn Tour medals.
- Review doesn't change simulation or reveal the perfect route. It shows recorded frames, can be skipped, and is replaced by a static impact/lesson for reduced-motion users.
- The continuous daily extends existing course geometry to 1,360–1,400m and spaces rival pass timings through the route. Authored AI corridor is seeded and independent of live player inputs.
- V3 ghost links cover the complete three-turn and free-practice runs (up to 60s). V1/V2 retain classic route geometry/seed; classic daily history stays under its original key. Daily v3 data uses a distinct key and does not award short-course Tour medals.

## Evidence

- A deterministic reference driver completed 120 consecutive dates starting Jan 2 2027, spanning all 12 track IDs, P1 without collision, in 20.48–21.08 seconds. At 63% of each run at least one rival was still ahead. This proves a solution exists, not that novices can discover one.
- Extended centerline geometry checked for nonlocal overlap. Legacy Tour, classic daily, Gauntlet, determinism and v1/v2 links remain regression-tested. V3 tests round-trip a full run longer than the previous 1,200-tick limit.
- Real browser: automatic review and retry, reload during run spending a try, exactly six daily attempts, reload after sixth, seven free practice losses without daily changes, reduced-motion/mobile touch passed. Prior production smoke (Tour, valid/corrupt ghost, replay controls) and visual browser smoke passed. A full 1,242-tick V3 daily link was generated from the finished test drive and opened in the production app; the 20.70s ghost badge and TURN 1/3 were verified.
- Actual engine/Canvas session drove Jan 2 Interlagos daily through all three sections in 20.7s, P1. This is an automated driving controller, not a human performance.
- All 22 engine tests passed, along with `npm run typecheck` and `npm run build`. Reproduce with `npm test`, `npm run typecheck`, `npm run build`. Browser: production server port 3097, `CHROMIUM_PATH=/path/to/chromium python scripts/feedback_browser.py`, `scripts/smoke_playwright.py`, `scripts/visual_browser.py`. Renderer harness supports `reset("daily:2027-01-02",{chalk:true})`, `advance(n)`, and `challenge()`.
- Physical GPU/phone FPS and actual human difficulty remain unverified. Longer track still uses the existing atlas cap; scenery is softer than in short courses.

## Five-person playtest (not performed)

Give five newcomers the game without explaining the rules. After their first run, ask goal, try count and what a crash leaves. Let them play unassisted for a few minutes.
- Target four of five explaining "finish first, six tries" unaided.
- Target four of five voluntarily retrying.
- Observe progress into turns two/three and whether a clue changed their next action. If most never reach turn two, reduce opening difficulty instead of adding content.
- Ask which moment they would share with a friend. Compare with the old one-corner loop.
These are provisional acceptance criteria, not human results.
