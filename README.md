# Turn One

## Description

Turn One is a daily 8-second browser racing puzzle. Every day drops every player into the same deterministic 16-car Turn-1 pileup with 6 live attempts to weave from P16 to P1 untouched.

On Attempt 1, you drive blind. Every crash freezes the frame for 180ms, names the exact car and move that caught you, and permanently paints asphalt intent chalk arrows (braking zones, divebomb vectors, late-apex weaves, and spinout arcs) up to the furthest distance you reached. A translucent ghost line marks your previous best run.

Includes a date-seeded Daily Turn One plus 3 hand-tuned practice corners: Monza T1, Hairpin Squeeze, and Rainy Chicane.

## Motivation

Turn 1 of a race is pure pattern recognition under pressure. Inspired by Sunil Pai's Second Nature game-feel catalog, Wordle's 6-try daily deduction loop, and classic arcade racers, Turn One turns blind first-corner chaos into a short daily ritual that rewards reading the track instead of memorizing pixel-perfect inputs.

## Quick Start

Requirements: Node.js 22+ and npm.

```bash
git clone https://github.com/sivaratrisrinivas/turn-one.git
cd turn-one
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

To run the automated test suite (determinism, game-feel physics, share card formatting, and P1 solvability across 31 daily seeds and all 3 practice corners):

```bash
npm test
npx tsc --noEmit
npm run build
```

## Usage

- **Steer:** Left / Right Arrow keys or A / D (on mobile, tap and hold the on-screen Left / Right buttons).
- **Brake:** Down Arrow or S (on mobile, tap and hold Brake). Throttle is automatic so you can focus on lines and braking points.
- **Launch / Next Attempt:** Space, Enter, or R.
- **Modes:** Switch between Daily Turn One and the 3 practice corners (Monza T1, Hairpin Squeeze, Rainy Chicane) in the top bar.
- **Audio:** Toggle procedural Web Audio engine, tire screech, overtake chimes, and crash effects from the Audio button.
- **Share:** After finishing P1 or using all 6 attempts, click Copy Share Card to copy a zero-spoiler 6-row result grid.

## Contributing

Issues and pull requests are welcome. Keep the simulation in `src/game/engine.ts` pure and deterministic (no `Math.random()`), and make sure `npm test`, `npx tsc --noEmit`, and `npm run build` pass before opening a pull request.
