# Turn One: night-circuit rendering pass

## Intent

Turn One is a top-down, deterministic Canvas 2D racing puzzle, not a 3D simulator. The original was legible and fast to draw, but the road was a narrow, nearly featureless ribbon in a black void, cars were flat polygons, light cones had hard edges, and wet asphalt was difficult to distinguish from dry. I kept the gameplay camera, hitboxes, steering, braking, 60 Hz simulation, track definitions, ghost codec and scoring. The presentation should make the player feel the first turn, not obscure the evidence needed to win it.

## What changed

- **Environment:** textured asphalt and runoff, guardrails, curb surfaces, world-anchored alternating warm/cool floodlights, low contrast grandstands and tree canopies on permanent circuits, rooftops and wall treatment on street tracks. Every track uses its existing geometry; decoration is outside its road edge.
- **Cars:** layered paint shading, metallic highlights, tire and suspension details, carbon floors, cockpit halos, wings and lamps. Soft contact shadows anchor the cars on the asphalt. The white player car and orange trim remain distinct from AI archetype colors; the player tag now sits clear of the cockpit.
- **Lighting:** two feathered headlights per car, softened brake spill, richer light pools, and longer colored reflections on wet surfaces. Dynamic lighting is under ghost/telemetry overlays. There are no fake hitboxes or misleading solid obstacles on the road.
- **Motion:** existing fixed-step movement and speed-dependent look-ahead retained; viewport anchoring prevents the player tag falling below the camera. Crash sparks expand and cool during hit-stop instead of remaining a frozen star; the forensic reticle and scars persist.
- **Readability and accessibility:** collision edges, braking distance signs, finish line, scars, ghosts and intent arrows stay legible. Reduced-motion follows the system preference: no shake, white impact flash, invulnerability flicker or animated rain; CSS pulses/transitions are reduced. Mobile mode buttons wrap instead of overflowing.
- **Quality:** Performance, Balanced, Cinematic in the launch card, persisted locally, also used by Swarm Replay. Device pixel ratios capped at 1, 1.5 and 2; static backing store capped at 0.9M, 1.8M and 3.15M pixels (roughly 3.4/6.9/12 MiB RGBA). The game still works if localStorage is denied.
- **Rendering cost:** one bounded track atlas per destination canvas, cropped to the current world-space viewport; cached sprites for paint, light emission and vegetation; offscreen AI and telemetry culling; no repeated static redraw when the simulation is stationary; crisp distance/finish labels and road boundaries retained as vectors. No new runtime dependencies.

## Deliberate approximations

All shading is authored Canvas 2D artwork and gradient lighting, not physically based material shaders. Light falloff, occlusion and reflections are visual approximations, not ray traced; no GI, HDR pipeline, GGX, true IOR, volumetric shadows, SSAO, TAA or GPU particle compute. Hair/cloth/IK are irrelevant to a top-down open-wheel game. A 3D rewrite would cost frame budget, alter the read of collision boundaries, and jeopardize replay fidelity. Quality presets scale the existing design instead of adding decorative passes. Actual GPU profiling and verification on a physical GTX 1050, phone and other browsers remain open.

## Verification

- Base commit: `30d4c08`. Simulation/track/codec/audio/test logic unchanged. Existing engine checks: 17/17 passing, including seeded P1 solvability and Gauntlet.
- TypeScript and production Next build passed.
- Browser tests use real rendered app; compare before/after screenshots in Monza, Singapore Wet, Monaco, and Red Bull Crest. The comparison harness drives both checkouts with the same deterministic inputs and checks matched state, not approximate visual alignment.
- Use the following commands to reproduce:
  ```sh
  npm ci
  npm test
  npm run typecheck
  npm run build
  npm start -- -H 127.0.0.1 -p 3097
  # in another terminal (Python Playwright and installed Chromium required)
  CHROMIUM_PATH=/path/to/chromium python scripts/smoke_playwright.py
  CHROMIUM_PATH=/path/to/chromium python scripts/visual_browser.py
  ```

For the renderer A/B, make a clean baseline checkout at the base commit and run the following from the upgraded checkout in two terminals:

```sh
node scripts/render_audit.mjs /path/to/baseline 4171
node scripts/render_audit.mjs . 4172
CHROMIUM_PATH=/path/to/chromium python scripts/render_audit.py
```

The audit script writes images and `render-results.json` under `AUDIT_OUT` (default `/tmp/turn-one-captures`). It records CPU-side simulation+Canvas command submission time, requestAnimationFrame spacing, JavaScript heap and browser renderer information. It does not measure GPU frame duration or total VRAM. A 60 Hz median interval alone does not substantiate stable 60 FPS.

### Final measurements (1366×768, DPR 1)

Measured on headless Chromium using ANGLE/SwiftShader; its reported 2D Canvas mode was software. Two tracks, 120 running frames per condition after an 80-tick warmup; the final simulation states matched exactly across all four conditions. Times are milliseconds. CPU column is fixed-step simulation plus synchronous Canvas command submission; rAF is measured independently, not a GPU query.

| Circuit | Preset | CPU median | CPU p95 | rAF median | rAF p95 |
|---|---|---:|---:|---:|---:|
| Monza | Baseline | 2.35 | 5.60 | 16.70 | 16.70 |
| Monza | Cinematic | 2.40 | 6.30 | 16.70 | 49.90 |
| Monza | Balanced | 2.00 | 10.20 | 16.70 | 50.10 |
| Monza | Performance | 1.30 | 4.20 | 16.70 | 33.40 |
| Singapore | Baseline | 2.20 | 7.20 | 16.70 | 33.40 |
| Singapore | Cinematic | 1.55 | 4.70 | 16.70 | 33.30 |
| Singapore | Balanced | 1.50 | 4.40 | 16.70 | 33.30 |
| Singapore | Performance | 1.50 | 6.50 | 16.70 | 50.10 |

The high preset is visibly richer but **Monza's tail frame spacing regressed on this software renderer**. Removing a full-screen vignette pass and culling out-of-view cars/telemetry improved cost versus the first prototype. Even the final median 16.7 ms does not establish a stable 60 FPS. A first uncached Singapore atlas took 116 ms in Cinematic and 56 ms in Performance; atlas generation can cause a hitch when switching tracks, notably Gauntlet. Monza's high first frame was warm because the harness loads that track on startup. These short trials are noisy; measure again on the target GPU before setting graphics defaults. JavaScript heap snapshots are in the raw file and are affected by garbage collection and prior navigations; they are not a memory leak test. The atlas backing store is explicitly capped; total process and GPU memory are not measured here.

Re-run the short final desktop quality comparison with `python scripts/render_bench.py` against the same two local audit servers. Raw output: [visual-benchmark.json](visual-benchmark.json).

### Real app browser verification

Production app smoke passed for corrupt and valid ghost links, all 12 tour circuits, Monaco wall impact, the timing sheet and Swarm Replay/slow-mo/export-control presence, zero captured console or page errors. The visual-browser check passed quality persistence, launch/drive/crash/retry, 390×844 viewport, accessible mobile paddle bounds, pointer steering, Gauntlet and system reduced-motion mode. Clip export control presence was checked; actual exported WebM was not. Matched before/after motion was rendered and decoded across Monza, Singapore and Monaco. Red Bull Crest's oil patch was inspected in matched stills. Physical mobile/GPU testing, cross-browser verification, and an exhaustive visual artifact sweep across every circuit remain unverified.
