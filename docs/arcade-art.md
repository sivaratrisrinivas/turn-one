# Road Fighter-inspired arcade art direction

The reference is the overhead, brightly readable, vertically scrolling highway-racing language of Konami's 1984 Road Fighter ([official Arcade Archives listing](https://www.arcadearchives.com/en/title/aca-084/)). This is a new interpretation made from original programmatic artwork, not a recreation of the game's sprites, maps, logo, audio, or rules.

## Visual decisions

- Bright terrain, charcoal roads, clearly painted lanes and continuous edge striping make the playable surface unambiguous. Forest green, rainy teal, warm desert and civil-city palettes preserve environmental variety. Stripe markings are decorative, not new physics boundaries.
- Compact 23×12-pixel car sprites use the existing world coordinates, steering angle and approximate collision silhouette. Player red and cream stands out; rivals use distinctive yellow, orange, cyan, violet and green with numbered identifiers. Brake lights and defender arrows remain visible. No fake spotlight effects or extra animation systems.
- The slightly closer, centered viewport gives the race a vertical arcade-cabinet emphasis without changing tracks, control inputs, camera simulation, speeds, collision rules or replay encodings. Small screens retain the entire width and existing paddles.
- Original terrain tiles and cars are drawn with flat shades and nearest-neighbour scaling. The existing bounded atlas, device-pixel-ratio quality settings and reduced-motion behavior remain in use. Long courses bake one padded 450m stretch at a time within the existing memory ceilings, so scenery stays pixel-crisp without a whole-course texture. No extra rendering passes, runtime textures from the network, or third-party game assets.

## Verification

Run `npm test`, `npm run typecheck -- --incremental false`, `npm run build` and production browser checks in `scripts/arcade_browser.py` and `scripts/reactive_browser.py`. The latter verifies the reactive daily and preserved legacy session. The four reference replays are actual failed engine runs, not mockups. Results are recorded in `arcade-browser-results.json`.

Automated browser checks are not a benchmark on the user's hardware or human difficulty study. Performance presets keep the same atlas memory ceilings. This release intentionally prioritizes stylistic readability and gameplay clarity over simulating photorealistic materials.
