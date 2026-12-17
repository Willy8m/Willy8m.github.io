# Facet Fall

An arcade slicing game. Crystals drift down toward the ground. Swipe through them to cut them into smaller shards. Any shard small enough dissolves into light and scores points. If a large crystal reaches the ground, the ground cracks. After three cracks the game is over. Dark **cinders** with glowing red cores also fall: let them burn out on the ground, because cutting one costs a life.

## How to play
- **Touch / mouse:** swipe across a crystal to cut it along the line of your stroke.
- **Keyboard:** the arrow keys (or WASD) move the blade. Hold **Space** to cut while you move. **P**/**Esc** pauses, **R** restarts and **M** mutes.
- Dissolving several shards in one stroke builds a combo (×2, ×3, …). Golden crystals score triple.
- As time goes on, crystals fall faster and bigger, they come more often and sometimes in pairs, and there are more cinders.

Your best score and your mute setting are saved in localStorage.

## How it works
- `logic.js` is the pure game logic with no DOM code. It handles convex-polygon area and centroid, point-in-polygon tests, segment crossing counts, splitting a convex polygon along a line (a one-plane Sutherland–Hodgman clip), procedural crystal shapes (points on a rotated ellipse, so they are always convex), the difficulty curve, spawn rolls and scoring. Run `node tests/logic.test.mjs` to test it.
- `game.js` handles the canvas loop, input and effects. A stroke cuts a crystal in one of two cases: a single pointer segment crosses two of its edges, or the pointer enters the crystal and later leaves it. The cut follows the line from the entry point to the exit point. Each piece is re-centred on its centroid and pushed away from the cut. Particles, the blade trail and floating text use fixed pools, so nothing is allocated per frame. The game pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API: filtered noise for cuts and booms, and a rising pentatonic chime for combos.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Ballast Drift**: steer a hot-air balloon through caverns by venting and dropping sand. Rejected because it is too close to the existing one-button games.
- **Ember Hex**: a short-round territory strategy game on hexes against a greedy AI. Rejected because it can't be learned in 10 seconds.
- **Letter Lantern**: a word game on a ring of letters. Rejected because it needs a large dictionary or a network fetch.
- **Comet Carom**: billiard shots against numbered orbs. Rejected because it is too close to Halo Breaker.
