# Lantern Crawl

A small turn-based dungeon crawl. Carry your lantern down floor after floor: bump monsters to fight them, stay off the glowing red tiles, grab gems and take the stairs before the dark gets you.

## How to play
- **Move:** arrow keys / WASD, swipe on the board, tap a neighbouring tile, or use the on-screen pad.
- **Fight:** walk into a monster to hit it.
- **Red tiles** are cells a monster will strike on its next turn. Ending your move there costs a heart.
- **Flare** (Space / F / flare button) hits all 8 tiles around you. You start with one and find more every few floors (max 3).
- **Wait** (`.` or Z, or tap yourself) lets monsters walk into position.
- P / Esc pause, R restart, M mute.

Monsters: **crawlers** (1 hit), **brutes** (2 hits, act only every other turn; the dim, sleepy ones are resting) from floor 3, and **wisps** that move and strike diagonally from floor 5. Floors grow denser and more crowded as you go. Score comes from kills, gems (+25) and stairs (+50 × floor). Your best run is saved in your browser.

## How it works
- `logic.js` holds the pure, seeded rules: floor generation (random walls, with a BFS check so the stairs can always be reached and sealed-off pockets filled in), enemy AI (greedy steps toward you, never stacking), threat maps, combat and scoring. `tests/logic.test.mjs` runs it with `node tests/logic.test.mjs`.
- `main.js` draws everything on a canvas: a pre-rendered stone board, code-drawn creatures that squash, wobble and look at you, pooled particles and floating text, screen shake, and a flickering lantern-light mask. The render loop stops while the game is paused or the tab is hidden.
- `audio.js` makes every sound with the Web Audio API. Mute is remembered.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Echo Typist**: a word game where typed words ricochet as projectiles. Rejected because a good dictionary is heavy to ship.
- **Cairn Drop**: a physics stacking game with balancing stones. Rejected because the rigid-body physics was too risky for one session.
- **Tide Lanes**: a two-player lane-pushing duel. Too close to Spin Sumo.
- **Gravity Flip Runner**: a one-button endless runner. The gallery already has two one-button games.
