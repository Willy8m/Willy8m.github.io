# Froth Jar

An original arcade fill game. Hold to blow a soap bubble, let go to set it, and fill the jar to the target before the minute runs out. Spiky burrs bounce around the jar, and if one touches a bubble while it is still growing, **pop**: you lose a life. Settled bubbles are safe, and the burrs bounce off them.

## How to play

- **Mouse / touch:** press and hold anywhere in the jar to blow a bubble, then release to set it.
- **Keyboard:** arrow keys or WASD move the crosshair, hold **Space** to blow. **P**/**Esc** pauses, **R** restarts, **M** mutes.
- A bubble also sets on its own when it touches a wall or another bubble. The dashed ring shows how big it can get.
- A red glow warns you that a burr is close to your bubble.
- Huge bubbles (6% of the jar or more) score double. Clearing a level gives a time bonus and one life back (up to 5).
- Every level adds a burr, makes them faster and raises the fill target a little.

Your best score and mute setting are saved in localStorage.

## How it works

- `logic.js` holds the pure rules: seeded level generation, burr motion with wall and bubble reflection, bubble growth (it speeds up as the bubble grows), pop detection, coverage, scoring and the difficulty curve. It has no DOM code, and `node tests/logic.test.mjs` tests it.
- `game.js` draws on a canvas. Bubble and burr sprites are drawn once to offscreen canvases and then drawn scaled each frame. Particles and floating text use fixed pools, so the main loop doesn't allocate every frame. The game pauses itself when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API: a growing tone that drops in pitch as the bubble swells, a pluck when a bubble sets, a noise burst when one pops, and an arpeggio when you clear a level.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tumbler Thief**: tap to set lock pins as they bounce past the shear line. Rejected because its timing loop is too close to Loom Rise.
- **Gear Grind**: rotate gears so a drive train reaches the output. A nice puzzle, but levels would need a solver to make sure they can be finished.
- **Ember Words**: a word game about keeping a fire alive by spelling. It needs a large dictionary, which is risky for a static site.
- **Comet Corral**: a black hole that swallows asteroids in a matching order. Too close to Polarity Drift and Lumen Lasso.
