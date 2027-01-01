# Turn One

Wordle meets car racing: start 16th, finish first, and learn from every crash. Six tries for a continuous ten-turn Grand Race daily circuit, unlimited single-corner practice, 12 night tour tracks, an endless three-life mode, and a five-chapter Rival League.

- **Play live:** [turn-one-zeta.vercel.app](https://turn-one-zeta.vercel.app)
- **Demo video (30s):** [Watch the Grand Race](docs/media/turn-one-grand-race.mp4)

[![The Grand Race in motion — watch the 30-second demo](docs/images/grand-race-monza.jpg)](docs/media/turn-one-grand-race.mp4)

## Screenshots

![Desktop and mobile Grand Race, plus the forest, street, rainy and desert circuits](docs/images/grand-race-desktop-mobile.jpg)

| Monaco streets | Singapore rain | Checkered finish |
| --- | --- | --- |
| ![Monaco](docs/images/grand-race-monaco.jpg) | ![Singapore](docs/images/grand-race-rain.jpg) | ![Finish](docs/images/grand-race-finish.jpg) |

## Why I built this

I read Sunil Pai's [Second Nature](https://secondnature.sunilpai.dev) post and wanted to mix the games I actually love: Wordle, Mario, Contra, and car racing. Most racing games reset everything when you wreck, but the first corner is really a memory puzzle under pressure. Therefore every crash in Turn One leaves marks on the road so each try teaches you the exact line for the next one.

## How it works

1. **5 red lights, then go:** Every day drops everyone into the same deterministic 16-car, roughly 65–70-second ten-turn race. Time your start right as the lights go out for a clean jump off last place.
2. **Try 1 is blind, then the road remembers:** Rivals show their steering and brake cues on your first run, but every wreck stamps a numbered mark on the asphalt, briefly replays the actual last moment and reveals observed clues. Your old failed drives replay beside you. In new daily races, rivals also commit to a defensive line when you approach; fake one side, then take the opening. A nearby car may brake when a defender moves into its lane.
3. **Zero distractions while driving:** The second the lights go out, mode controls hide; your objective, position, try counter, current turn and race progress stay visible.
4. **Keep driving or race a friend:** Try one corner with unlimited retries in Practice, or switch to the 12-track Night World Tour (with street walls, rain, oil patches, and 36 medals) or Endless Night Gauntlet (3 lives, nonstop corners). Beat any track and your whole run packs into one link so a friend can race your exact drive with no account or login.

5. **Rival League:** Beat five chapters to master four recurring AI rivals and the three-turn Night Final. A first-place finish unlocks the next chapter.
6. **Second Chance:** Rewind a real crash by up to two seconds, race your old ghost, and learn a better line without spending a ranked attempt.
7. **Pit Wall:** Send a failed run to a friend. They place one brake/left/right instruction on the recorded route; try their advice and return a comparison link. No account or backend.

## Stack

TypeScript, Next.js, HTML5 Canvas, Web Audio API, and Vercel.

## Quick start

Needs Node.js 22+ and npm. No API keys or `.env` setup required.

```bash
git clone https://github.com/sivaratrisrinivas/turn-one.git
cd turn-one
npm install
npm run dev
```

Open `http://localhost:3000`. Run `npm test` to verify the engine, legacy ghosts, new daily routes, attempt persistence and incident replay.

## Credits

Inspired by Sunil Pai's (`@threepointone`) [Second Nature](https://secondnature.sunilpai.dev) catalog of game-feel tricks.

## More details

Architecture, controls, simulation rules, medal thresholds, and test coverage live in [docs/details.md](docs/details.md).

Choose Performance, Balanced, or Cinematic from the launch card. The current bright retro arcade visuals are documented in [docs/arcade-art.md](docs/arcade-art.md). The earlier night-circuit rendering pass is retained as a historical record in [docs/visual-audit.md](docs/visual-audit.md).

**Player-feedback release:** See [docs/player-feedback.md](docs/player-feedback.md) for rules, evidence, limitations and a human playtest checklist.

**Rival League release:** [Rules, design decisions and verification](docs/rival-league-pit-wall.md).

**Grand Race:** [Longer course, replay compatibility and verification](docs/grand-race.md).

**Reactive daily rivals:** [The Butterfly Effect, decision rules and evidence](docs/reactive-rivals.md).
