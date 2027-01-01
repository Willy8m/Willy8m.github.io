# Beeline Bloom

An arcade path-drawing game set in a busy meadow. Bees drift in from the edges, each one wearing a colour. Trace a flight path from every bee to the flower of the same colour, and keep the paths from crossing at the wrong moment: two bees bumping in mid-air costs a hive heart. Lose all three and the game ends.

## How to play

- **Touch / mouse:** press on a bee and drag to draw its path. Drag into its matching flower to lock the route in.
- **Keyboard:** `Tab` / `↑` `↓` pick a bee, `Enter` sends it straight home, `←` `→` steer it, `P` or `Esc` pauses, `R` restarts, `M` mutes.
- Land bees within four seconds of each other to build a combo (up to ×5). A third and fourth flower open as you go, and bees arrive faster and fly quicker.
- A red ring means two bees are on a collision course. Each colour also has its own shape (circle, triangle, square, diamond) on the bee and the flower, so colour-blind players can tell them apart.

Your best score and the mute setting are saved in localStorage.

## How it works

- `game.js` holds the pure game logic with no DOM: seeded flower placement, spawning with an edge warning, path following, wall bounces, landing and combos, collisions and the difficulty curve. Bees, paths (fixed `Float32Array`s) and the event queue are preallocated, so nothing is allocated per frame.
- `main.js` handles the canvas rendering (the grass backdrop is drawn once to an offscreen canvas), pointer and keyboard input, pooled particles, screen shake and Web Audio sound effects. The game pauses when the tab is hidden.
- `tests/game.test.mjs` runs the rules under node: `node --test tests/`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tide Tiles**: a word game where you build words on a beach before the waves wash letters away. Dropped because it needs a large dictionary download.
- **Forge Tempo**: a blacksmith timing game, hammering when the heat bar hits the sweet spot. Dropped because it was too close to the existing one-button timing games.
- **Comet Shepherd**: herding comets with gravity wells. Dropped because it overlaps Orbit Garden.
- **Kettle Duel**: a 2-player reaction game on one keyboard. Dropped because there are already several local duels.
