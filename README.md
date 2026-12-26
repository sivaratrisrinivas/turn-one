# Turn One

## Description

Turn One is a daily 8-second night-circuit racing puzzle. Every day drops every player into the same deterministic 16-car Turn-1 pileup with 6 live attempts to weave from P16 to P1 untouched.

Before each run, a brisk 5-red-lights F1 gantry counts down to lights out. Timing your launch grants a clean speed boost off P16, while jumping early triggers wheelspin bog. On Attempt 1, you drive blind through 15 pairs of headlights and ruby brake lights. Every crash triggers a 180ms optical shutter freeze, logs the exact culprit and maneuver, stamps permanent skidmarks and a numbered X scar onto the tarmac, and unlocks phosphor-amber telemetry vectors (including mid-pack chain-reaction incident zones).

Includes a date-seeded Daily Turn One, a 12-Circuit Night World Tour with Bronze/Silver/Gold medals (36 total) and physical track traits (street walls, wet tarmac, oil patches, mid-pack incidents), near-miss slipstream boosts, zero-backend "?ghost=..." challenge links, and an All-6-Attempts Swarm Replay with 1-click 8-second WebM clip export.

## Motivation

Turn 1 of a race is pure pattern recognition under pressure. Inspired by Sunil Pai's Second Nature game-feel catalog, Wordle's 6-try daily deduction loop, and F1 pit-wall telemetry hardware, Turn One turns blind first-corner chaos into a short daily ritual that rewards reading the track instead of memorizing pixel-perfect inputs.

## Quick Start

Requirements: Node.js 22+ and npm.

```bash
git clone https://github.com/sivaratrisrinivas/turn-one.git
cd turn-one
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

To run the automated test suite (determinism, 5-red-lights launch, mid-pack chain reactions, street walls, medal rules, v2/v1 ghost codec, near-miss boost, share card formatting, and P1 solvability across all 12 Championship circuits and 31 consecutive daily seeds):

```bash
npm test
npx tsc --noEmit
npm run build
```

## Usage

- **Launch:** Press Space to trigger the 5-red-lights F1 gantry, then tap Space or Up right at lights out for a Perfect Launch (+14 KPH).
- **Steer:** Left / Right Arrow keys or A / D (on mobile, tap and hold the machined bottom steering paddles).
- **Brake:** Down Arrow or S (on mobile, tap and hold Brake). Throttle is automatic.
- **Modes:** Switch between Daily Turn One and the 12-Circuit Night World Tour via the TOUR (X/36) button in the top telemetry strip.
- **Ghosts & Audio:** Toggle prior-attempt phosphor-green ghosts with GHOSTS: ON/OFF and mute/unmute procedural Web Audio effects with AUDIO.
- **Swarm Replay, Share & Challenge:** On the Timing Sheet modal, open Swarm Replay to scrub all attempts simultaneously at 1.0x or 0.5x slow-mo and click Save 8s Clip to download a `.webm` video, or copy a zero-spoiler share card / `?ghost=...` challenge link.

## Contributing

Issues and pull requests are welcome. Keep the simulation in `src/game/engine.ts` pure and deterministic (no `Math.random()`), and make sure `npm test`, `npx tsc --noEmit`, and `npm run build` pass before opening a pull request.
