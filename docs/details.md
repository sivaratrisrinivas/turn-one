# Turn One: Technical Details

## Architecture

- `src/game/engine.ts` runs a pure, fixed-timestep 60Hz simulation with zero `Math.random()` calls so identical inputs produce bit-identical runs across browser play, ghost replays, and Node tests.
- `src/game/tracks.ts` defines the 12 named night circuits plus three-turn daily extensions (*Monza Bottleneck, Spa La Source, Monaco Sainte Dévote, Suzuka Esses, Interlagos Senna S, Singapore Wet Night, Baku Castle Squeeze, Silverstone Maggotts, Red Bull Ring Crest, COTA Blind Climb, Yas Marina Hairpin, Las Vegas Strip*) and their physical traits: instant-crash street walls, wet braking surfaces, low-grip oil patches, and deterministic mid-pack car-on-car incidents.
- `src/game/ghostCodec.ts` run-length encodes and base64url-packs the 60Hz 4-bit input stream, launch quality, track ID, and finish time into a compact `?ghost=...` query parameter (v4 adds League chapters; v3 supports three-turn daily and unlimited practice; v1/v2 stay on classic routes) so friends can race your exact drive with zero database.
- `src/game/renderer.ts` draws the Night Circuit Telemetry view on HTML5 Canvas: dynamic headlight cones, ruby brake-light bloom, burned phosphor-amber intent vectors, permanent rubber skidmarks with numbered crash scars, phosphor-green prior-attempt ghosts, electric-cyan challenger ghosts, and titanium near-miss sparks.
- `src/game/audio.ts` synthesizes all sound procedurally with the Web Audio API (F1 engine hum, 5-red-lights gantry beeps, optical shutter click on crash hit-stop, Doppler near-miss whoosh and rising-pitch streak chimes, chassis repair chime, and checkered-flag chord).
- `src/components/SwarmReplayModal.tsx` replays all prior failed attempts alongside your winning line at `1.0x` or `0.5x` slow-mo and exports the recorded run as a `.webm` clip via `canvas.captureStream(30)` and `MediaRecorder`.

## Controls

- **Launch:** Press `Space` to start the 5-red-lights gantry, then tap `Space` or `Up` right at lights out for a clean launch boost (+14 KPH). Jumping early triggers brief wheelspin bog.
- **Steer:** `Left` / `Right` Arrow keys or `A` / `D` (on mobile, hold the bottom steering paddles). Includes 120ms Turn Grace input buffering.
- **Brake:** `Down` Arrow or `S` (on mobile, hold `Brake`). Throttle is automatic.
- **Modes:** Switch between `DAILY` (three turns, six tries total), `PRACTICE` (one corner, unlimited retries), `TOUR` (12 circuits, 36 medals), `LEAGUE` (five sequential rivals, six tries per chapter session), and `GAUNTLET` (endless seamless sector chaining with 3 chassis lives, 1.2s invulnerability recovery, and +1 life repair every 3 clean sectors) when stopped between runs. Non-essential controls hide while driving; goal, position, attempts, current turn and progress remain visible.

**Learning modes:** Second Chance branches from the actual recorded simulation shortly before a crash. Pit Wall uses the same deterministic recorded run to exchange a single coaching marker and an independent reply run. Neither changes the ranked attempt counter or progress.

## Medals (12-Circuit Night World Tour)

- **Bronze:** Clear P1 within 6 attempts.
- **Silver:** Clear P1 in 3 or fewer attempts, or beat the circuit par time.
- **Gold:** Clear P1 with 0 chalk used (Attempt 1 clean clear), or finish under par time with at least 4 near-misses.

## Verification & Tests

```bash
npm test
npx tsc --noEmit
npm run build
```

`tests/engine.test.ts` runs automated checks covering 60Hz determinism, 120ms Turn Grace, dynamic camera zoom, 180ms crash hit-stop, 5-red-lights launch outcomes, mid-pack chain-reaction incidents, Monaco street-wall crashes, near-miss slipstream boosts, Bronze/Silver/Gold medals, v2/v1 `?ghost=` codec round-trips and corrupt-input rejection, Endless Night Gauntlet sector chaining / 3-life damage / invulnerability / clean-sector repair / combo scoring, and P1 untouched solvability across all 12 Championship circuits and 31 consecutive classic daily seeds, plus three-turn daily solvability across 120 dates, full-length v3 links, reload-safe attempts, and bounded incident review. The League release adds 15 verified first-place reference-driver runs, stable rival identities, v4 replay compatibility, rewind isolation, and Pit Wall link validation.

## Contributing

Issues and pull requests are welcome. Keep `src/game/engine.ts` pure and deterministic, and make sure `npm test`, `npx tsc --noEmit`, and `npm run build` pass before opening a pull request.
