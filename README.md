# Turn One

## Description

Turn One is a daily 8-second night-circuit racing puzzle with an Endless Night Gauntlet survival mode. Every day drops every player into the same deterministic 16-car Turn-1 pileup with 6 live attempts to weave from P16 to P1 untouched.

Before each run, a brisk 5-red-lights F1 gantry counts down to lights out. Timing your launch grants a speed boost off P16, while jumping early triggers wheelspin bog. While actively driving, all non-essential UI melts away so 100% of your attention stays on the tarmac, headlights, ruby brake lights, and oncoming cars.

Includes a date-seeded Daily Turn One, a 12-Circuit Night World Tour with Bronze/Silver/Gold medals (36 total) and physical track traits (street walls, wet tarmac, oil patches, mid-pack chain-reaction incidents), **Endless Night Gauntlet** (seamless sector-to-sector chaining across all 12 circuits with 3 chassis lives, 1.2s invulnerability recovery, 3-clean-sector chassis repair, escalating pace, and near-miss combo scoring), zero-backend "?ghost=..." challenge links, and an All-6-Attempts Swarm Replay with 1-click 8-second WebM clip export.

## Motivation

Turn 1 of a race is pure pattern recognition under pressure. Inspired by Sunil Pai's Second Nature game-feel catalog, Wordle's 6-try daily deduction loop, and F1 pit-wall telemetry hardware, Turn One pairs a tight 8-second daily ritual with an endless arcade survival gauntlet.

## Quick Start

Requirements: Node.js 22+ and npm.

```bash
git clone https://github.com/sivaratrisrinivas/turn-one.git
cd turn-one
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

To run the automated test suite (determinism, 5-red-lights launch, mid-pack chain reactions, street walls, medal rules, v2/v1 ghost codec, near-miss boost, Endless Night Gauntlet sector chaining / lives / repair / combo scoring, and P1 solvability across all 12 Championship circuits and 31 consecutive daily seeds):

```bash
npm test
npx tsc --noEmit
npm run build
```

## Usage

- **Launch:** Press Space to trigger the 5-red-lights F1 gantry, then tap Space or Up right at lights out for a Perfect Launch (+14 KPH).
- **Steer:** Left / Right Arrow keys or A / D (on mobile, tap and hold the machined bottom steering paddles).
- **Brake:** Down Arrow or S (on mobile, tap and hold Brake). Throttle is automatic.
- **Modes:** Switch between Daily Turn One, the 12-Circuit Night World Tour (TOUR), and Endless Night Gauntlet (GAUNTLET) in the top telemetry strip.
- **Ghosts & Audio:** Toggle prior-attempt phosphor-green ghosts with GHOSTS: ON/OFF and mute/unmute Web Audio effects with AUDIO.
- **Swarm Replay, Share & Challenge:** On the Timing Sheet modal, open Swarm Replay to scrub all attempts simultaneously at 1.0x or 0.5x slow-mo and click Save 8s Clip to download a `.webm` video, or copy a zero-spoiler share card / `?ghost=...` challenge link.

## Contributing

Issues and pull requests are welcome. Keep the simulation in `src/game/engine.ts` pure and deterministic (no `Math.random()`), and make sure `npm test`, `npx tsc --noEmit`, and `npm run build` pass before opening a pull request.
