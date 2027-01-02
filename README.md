# Turn One

Wordle meets car racing: start 16th, race the pack, and reach the finish. Three seamless difficulty levels, moving traffic gaps, a rival who fights to retake first, and three automatic retries for a continuous ten-turn Grand Race daily circuit, unlimited single-corner practice, 12 night tour tracks, an endless three-life mode, and a five-chapter Rival League.

- **Play live:** [turn-one-zeta.vercel.app](https://turn-one-zeta.vercel.app)
- **Arcade art demo (30s, prior revision):** [Watch the Grand Race](docs/media/turn-one-grand-race.mp4)

[![The Grand Race in motion — watch the 30-second demo](docs/images/grand-race-monza.jpg)](docs/media/turn-one-grand-race.mp4)

## Screenshots

![Moving doors and hunter rival during live gameplay](docs/images/tactical-race.jpg)

![V8 progression: three escalating levels, shared retries and wet asphalt material shading](docs/images/progressive-levels.jpg)

![Material comparison at the same recorded gameplay frame](docs/images/pbr-compare.jpg)

Earlier continuous recovery, mobile and game over:

![Continuous race](docs/images/continuous-arcade.jpg)

Earlier arcade art screenshots:

![Desktop and mobile Grand Race, plus the forest, street, rainy and desert circuits](docs/images/grand-race-desktop-mobile.jpg)

| Monaco streets | Singapore rain | Checkered finish |
| --- | --- | --- |
| ![Monaco](docs/images/grand-race-monaco.jpg) | ![Singapore](docs/images/grand-race-rain.jpg) | ![Finish](docs/images/grand-race-finish.jpg) |

## Why I built this

I read Sunil Pai's [Second Nature](https://secondnature.sunilpai.dev) post and wanted to mix the games I actually love: Wordle, Mario, Contra, and car racing. Most racing games reset everything when you wreck, but the first corner is really a memory puzzle under pressure. Therefore every crash in Turn One leaves marks on the road so each try teaches you the exact line for the next one.

## How it works

1. **Start racing immediately:** Every day drops everyone into the same deterministic ten-turn Grand Race. Race the 16-car field and keep passing slower traffic even after reaching first place. Learn (turns 1–3), Adapt (4–6), Survive (7–10): traffic gets denser, rivals begin defending, and corners tighten. No pauses or retry resets. Time moving gaps in traffic; once you get first, an actual ranked rival can catch and overtake you.
2. **Crash and keep driving:** Three crashes can be recovered automatically on the road, with brief protection and a speed penalty. A fourth crash ends the race. Reach the finish at any position to complete the run. Rivals show a warning before defending a line; use the opening to pass. No mid-race menus.
3. **Zero distractions while driving:** Position, remaining retries, current turn and race progress stay visible. Review and coaching are optional after the run ends. Older replay links retain their original rules.
4. **Keep driving or race a friend:** Try one corner with unlimited retries in Practice, or switch to the 12-track Night World Tour (with street walls, rain, oil patches, and 36 medals) or Endless Night Gauntlet (3 lives, nonstop corners). Beat any track and your whole run packs into one link so a friend can race your exact drive with no account or login.

5. **Rival League:** Beat five chapters to master four recurring AI rivals and the three-turn Night Final. A first-place finish unlocks the next chapter.
6. **Second Chance:** Rewind a real crash by up to two seconds, race your old ghost, and learn a better line without spending a ranked attempt.
7. **Pit Wall:** Send a failed run to a friend. They place one brake/left/right instruction on the recorded route; try their advice and return a comparison link. No account or backend.

## Stack

TypeScript, Next.js, HTML5 Canvas, Web Audio API, and Vercel.

## Quick start

Needs Node.js 24 (recommended) or Node.js 22.18+ and npm. No API keys or `.env` setup required.

```bash
git clone https://github.com/sivaratrisrinivas/turn-one.git
cd turn-one
npm install
npm run dev
```

Open `http://localhost:3000`. Run `npm run check` for the strict type checker, anti-slop lint and engine/replay tests.

## Credits

Inspired by Sunil Pai's (`@threepointone`) [Second Nature](https://secondnature.sunilpai.dev) catalog of game-feel tricks.

## More details

Architecture, controls, simulation rules, medal thresholds, and test coverage live in [docs/details.md](docs/details.md).

Choose Performance, Balanced, or Cinematic from the launch card. The current bright retro arcade visuals are documented in [docs/arcade-art.md](docs/arcade-art.md). The earlier night-circuit rendering pass is retained as a historical record in [docs/visual-audit.md](docs/visual-audit.md).

**Moving doors and hunter rival:** [Mechanics, proof and replay compatibility](docs/tactical-race.md).

**Progressive race, material lighting and simplicity audit:** [Rules, implementation, measurements and verification](docs/progressive-race.md).

**Player-feedback release:** See [docs/player-feedback.md](docs/player-feedback.md) for rules, evidence, limitations and a human playtest checklist.

**Rival League release:** [Rules, design decisions and verification](docs/rival-league-pit-wall.md).

**Continuous arcade race:** [Traffic, automatic recovery and verification](docs/continuous-arcade.md).

**Grand Race:** [Longer course, replay compatibility and verification](docs/grand-race.md).

**Reactive daily rivals:** [The Butterfly Effect, decision rules and evidence](docs/reactive-rivals.md).
