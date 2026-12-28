# Railbloom

A rail-switching puzzle arcade game. Coloured seed carts roll out of the tunnel at the top of a branching rail line; tap the junctions (or press their number keys) to flip them so every cart rolls into the garden of its own colour. Every eight deliveries the track regrows with more branches, and the carts get faster and more frequent.

## How to play

- **Tap a junction** or press **1–6** to flip it. The bright rail shows where a cart would go right now.
- The **tunnel** shows the next cart before it leaves, so you can set the route ahead of time.
- A cart in the wrong garden costs one of three lives. Streaks of 5, 10, 15… raise your multiplier (up to ×5).
- **Rainbow carts** bloom in any garden for triple points.
- **P / Esc** pauses, **M** toggles sound (remembered), **R** restarts. Your best score is saved in this browser.

Each colour also has its own shape (circle, triangle, square, diamond, star, hexagon), so it is playable without telling the colours apart.

## How it works

- `logic.js` holds the pure rules: a seeded RNG grows a random binary tree of switches with one garden per leaf, lays it out on a fixed 600×760 board, moves carts along edges at constant speed and resolves deliveries, lives, streaks and level-ups. Carts come from a fixed pool, so there are no per-frame allocations.
- `main.js` draws everything on a canvas (rails, sleepers, switches, gardens, particle bursts, screen shake), maps taps to the nearest junction and pauses when the tab is hidden.
- `sfx.js` synthesises every sound with the Web Audio API.
- `tests/logic.test.mjs` checks the track generator, routing, scoring and game over, and runs an autopilot that clears several levels without losing a life to prove the levels are solvable. Run it with `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Railbloom** (picked): rail-junction routing — a genre missing from the gallery, simple rules, easy to test and to ramp.
- **Syllable Stack**: a falling-letters word game — needs a sizeable dictionary shipped with the page.
- **Shadow Sundial**: rotate a sundial to cast shadows onto targets — fun but fiddly geometry and hard to read on phones.
- **Kelp Climb**: a one-button vertical jumper through swaying kelp — too close to the existing climbing and one-button games.
- **Moonlit Mirrors**: rotate mirrors to route a moonbeam — overlaps with the bank-shot and tile-turning puzzles already here.
