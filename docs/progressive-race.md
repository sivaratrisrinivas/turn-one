# Progressive Grand Race (V8)

## One race, three levels

The same ten-turn, roughly 4.4 km race now changes difficulty by distance. Nothing stops or resets at a level boundary. The HUD shows the level, current turn, progress, position and remaining retries.

| Level | Turns | Traffic spacing | Ordinary traffic pace | Ranked rival behavior | Later corner geometry |
| --- | --- | --- | --- | --- | --- |
| Learn | 1–3 | 98 m | 36–43 m/s | Scripted, no reactive defenses | 90% curve strength, normal width |
| Adapt | 4–6 | 76 m | 33–40 m/s | React to physical passing approach, 367 ms warning | Normal curve strength, up to 0.35 m narrower on each side |
| Survive | 7–10 | 54 m | 30–37 m/s | Same readable reactive defenses | 107% curve strength, up to 0.7 m narrower on each side |

The original opening corner is unchanged. Slower non-ranked traffic has its speed capped at spawn so it cannot disappear far ahead of a cautious player. The same three automatic retries last the whole race. An impact consumes one retry and recovers immediately; the fourth ends the run. Reaching the finish at any rank completes the race.

The rules table owns version, route geometry, deterministic seed and session key. V8 is a separate replay protocol version using the existing long input format. V1–V7 retain their original rules and storage keys.

## Material rendering

The existing Canvas 2D pixel artwork has a small material model, based on [Filament's physically based rendering reference](https://google.github.io/filament/Filament.html) and the [glTF metallic-roughness specification](https://github.com/KhronosGroup/glTF/tree/main/specification/2.0). The material response includes linear-light color, GGX distribution, approximate Smith visibility, Schlick Fresnel using IOR, and metallic/dielectric diffuse-specular weighting.

- Painted bodywork, glass, rubber, steel hubs, dry asphalt, wet asphalt and painted kerbs have separate roughness, metallic and IOR parameters.
- Car sprites use surface normals for the roof, sides, hood and glass. Their lighting direction is quantized into 12 angles relative to the world key light. The bounded cache holds at most 168 23×12 sprites; brakes and boost are drawn separately.
- Dry road texture is matte. Wet asphalt has stronger, longer, world-anchored specular glints; the existing wet brake-light reflection remains. Road material shading is baked into the track atlas, not evaluated for each visible pixel every frame.
- This is a **PBR-inspired 2D approximation**, not a complete 3D PBR pipeline. No geometry-based global illumination, HDR environment map, true reflections, transmission rays, or GPU shaders are claimed. Lighting detail is deliberately limited to keep the road and cars legible.

## Simplicity audit

Compared with pre-change main commit `ab09afd453b64071cea7665616bcd3b8bb182b78`. Counts are on production `src/**/*.ts(x)`, not tests, docs, blank lines or comments for the code-line count.

| Metric | Before | After |
| --- | ---: | ---: |
| Physical TS/TSX lines | 7,031 | 6,234 |
| Nonblank, noncomment lines | 6,335 | 5,578 |
| AST branch sites (if, ternary, case, loop, catch and short-circuit operators) | 1,449 | 1,350 |
| Type assertions and non-null assertions (excluding literal const assertions) | 21 | 0 |

The total is about 12% smaller by code lines, not a 2–4× reduction. Audio is about 2.1× shorter; the tour modal's branch sites more than halved. A whole-project 2× cut would require a much more invasive rewrite or removal of playable modes. This pass preserves the requested mechanics, legacy recordings, visual quality presets and prior modes rather than deleting functionality or minifying source to hit a line quota.

| Question | Decision |
| --- | --- |
| Why does each caller need to know which daily versions are long or reactive? | A single daily rules table, plus a three-row stage table. |
| Can two game modes have damage state simultaneously? | A discriminated union makes arcade, gauntlet and ranked runtime state mutually exclusive. |
| How many dialogs and launch phases can be open at once? | One tagged overlay and one tagged gantry state. One active race panel. |
| Why are barrier and car crashes independently selecting recovery logic? | One impact policy. The collision geometry stays unchanged. |
| Why interpolate the same authored line separately for traffic and rivals? | One non-empty waypoint line and evaluator. |
| Why send 14 positional renderer arguments with empty placeholders? | One typed render frame, with an exclusive review, pit or replay overlay. |
| Why is the physics engine storing presentation-only colors and unused flags? | Removed them, and the redundant previous-position field. |
| Why is a sound assembled independently every time? | One typed tone/noise builder and one engine audio graph. |
| Why can malformed local storage masquerade as a typed session? | Parse unknown values at the storage boundary. No unchecked assertions. |
| Why repeat navigation controls, badges, buttons, touch bindings and status rows? | Data-driven lists and reusable small presentation components. |
| Why search thousands of time samples for a long-race pass when its time is already authored? | Skip that unused calculation for long tracks. |

### Guardrails

`npm run check` runs a deterministic AST lint, strict TypeScript, and engine tests. The lint uses the installed TypeScript parser and has its own intentionally invalid fixture. It rejects explicit any, unsafe type assertions/non-null assertions, TS suppression comments, empty catches, rethrow-only catches and identical conditional branches. The project-wide simplicity budget blocks increases in code lines/branch sites unless intentionally revised in review. TypeScript also rejects unused locals/parameters, missing returns and switch fallthrough. GitHub Actions runs the checks and production build for every PR.

Inspired by [anti-slop](https://github.com/dmmulroy/anti-slop), [eslint-plugin-slop](https://github.com/antfu/eslint-plugin-slop), the [typescript-eslint assertion rules](https://typescript-eslint.io/rules/no-unnecessary-type-assertion/) and [ESLint complexity guidance](https://eslint.org/docs/latest/rules/complexity). The small project-specific gate is implemented locally; it does not claim to run the external packages or identify AI authorship.

## Verification

- 48 dates across all 12 circuits: reference driver finishes P1, 3 retries left, all levels reached, no early reactive moves, traffic density increases, no traffic-free stretch after 500 m. Slow-driver control also finishes with nearby traffic.
- All 12 progressive track centerlines checked for nonlocal road overlap. Three individual retries continue without pauses; fourth crash ends. A run with one early crash finishes with the same 2 retries on level 3.
- 69 saved baseline trajectory/input/codec hashes from the original main cover all five older daily versions, practice, free practice, league and gauntlet with normal/bog/perfect launches. All match after the refactor. Tests also cover malformed storage, material response, and old wire versions.
- The production browser was driven using recorded keyboard input and a deterministic frame clock (no production test hook). Screenshots at levels 1, 2 and 3, no interruptions, 2 retries carried unchanged, completed at 66.63 seconds. Real-time browser smoke verifies keyboard and mobile touch, automatic recovery and terminal game over, tour, league, Second Chance, Pit Wall, and Swarm Replay.
- Paired short software-rendered desktop benchmark: at 1366×768, 120 steady frames per run, high setting median rAF interval 16.7 ms and p95 16.8 ms in both dry and wet tests. Median CPU step+submit was 0.8 ms; p95 1.5 ms dry / 1.7 ms wet. The wet-atlas first frame was slower in this run (186 ms vs 87 ms), with balanced at 56 ms and performance at 26 ms. These are headless Chrome/SwiftShader observations, not a real GPU, mobile FPS, or full-race guarantee. No new per-frame material evaluation or GPU shader compilation. No human difficulty calibration yet.

Reproduce: `npm run check`, `npm run build`, `node scripts/quality.mjs --compare <baseline-commit>`, and `CHROMIUM_PATH=/path/to/chromium python scripts/progressive_browser.py` against the production server on port 3097.
