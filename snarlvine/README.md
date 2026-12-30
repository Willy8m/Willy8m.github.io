# Snarlvine

An original untangling puzzle game against the clock. Each thicket is a snarl of vines joining flower buds; drag the buds until **no vines cross**. Every untangled thicket blooms, adds points and buys more time on the sundial — and the next thicket is bigger.

## How to play
- **Mouse / touch:** drag any bud. Crossing vines turn red and show a thorn at each snag.
- **Keyboard:** focus the board, press `Tab` (or `N`) to pick a bud, arrow keys to move it, `Shift` + arrows for big steps.
- `P` / `Esc` pause, `R` restart (when paused or after the game), `M` mute.
- You start with 60 seconds. Solving a thicket adds `8 + 1.2 × buds` seconds; fast solves score a speed bonus. The run ends when time runs out. Your best score is saved in your browser.

## How it works
- Every thicket is generated from a handful of random straight lines in general position: the buds are their pairwise intersections and the vines join neighbouring intersections along each line. That graph is always planar, so every thicket is solvable.
- Buds are then shuffled around a ring so the puzzle starts snarled (with a guaranteed minimum number of snags).
- Snags are counted with an exact orientation test over every pair of non-adjacent vines whenever a bud moves (no per-frame allocation).
- Pure game logic lives in `logic.js` and is tested with `node tests/logic.test.mjs`. Rendering (canvas), Web Audio sound effects and input live in `main.js`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Stack** — physics stone stacking; rejected as physics tuning is a high build risk.
- **Word Weir** — letters drift down a river to make words; needs a large dictionary download.
- **Ember Relay** — local two-player torch-passing racer; too close to existing duel games.
- **Moth Metronome** — one-button rhythm game; rhythm is already well covered in the gallery.
