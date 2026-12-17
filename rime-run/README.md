# Rime Run

An icy sliding-puzzle race. Guide a little frost sprite across procedurally grown ice floes to the glowing hole. On ice it can't stop by itself: it glides until it hits a **rock** or sinks into a **snow** drift. Slide off the edge of the floe or into an open water hole and you splash into the sea.

You start with 90 seconds. Every floe you cross adds points and time, and matching the floe's **par** (the fewest possible moves) earns a perfect bonus. The floes grow larger and the shortest routes grow longer as you go. Play until the clock melts and try to beat your best score.

## How to play
- **Move:** arrow keys / WASD, swipe on the board, or the on-screen D-pad on phones.
- **Z / Undo:** take back a move. **R:** reset the floe. **N / Skip:** skip a floe for −10 s.
- **P / Esc:** pause. **M:** mute (remembered between visits).
- Falling in costs 4 s and puts you back at the start of the floe.

## How it works
- `logic.js` holds the pure rules: `slide()` moves the sprite to where it stops, `solve()` runs a breadth-first search over stopping positions to find the optimal par, and `generate()` scatters rocks, snow and water holes from a seeded RNG. It keeps trying goal placements until the shortest solution falls in the difficulty band for that level, so every floe can be solved and its par is exact.
- `game.js` draws on a canvas. The static board is cached on an offscreen canvas, particles use a preallocated typed-array pool, and the sprite squashes and stretches on a spring. The game pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API (no audio files).
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Stack:** physics stone-stacking against the wind. Rejected because a stable stacking physics engine is risky in one session.
- **Glyph Ladder:** a timed word-chain game changing one letter at a time. Rejected because it needs a large dictionary download.
- **Tug Lanterns:** a 2-player tug-of-war rhythm duel on one keyboard. Too close to the existing rhythm and duel apps.
- **Ember Courier:** a one-button jetpack delivery game. Too close to the existing one-button arcade games.
