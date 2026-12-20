# Seamwalker

A one-button arcade runner on a glowing seam between two worlds — a starlit night above and a dusk-orange world hanging upside down below. Flip through the seam to dodge the crystals growing on your side, slip past bobbing orbs that cross between worlds, and string shards together for a bigger multiplier as the run speeds up.

## How to play

- **Tap** anywhere, or press **Space**, to flip to the other side of the seam.
- **↑ / W** and **↓ / S** choose a side directly.
- Collect ◆ shards in a row: every 5 in a chain raises your multiplier (up to ×5). Missing one breaks the chain.
- Pink orbs bob through the seam along a dotted track — be on the other side when you reach them.
- Flip away from a crystal at the last moment for a **close call** bonus.
- **P / Esc** pause, **R** restart, **M** mute. The game pauses itself when the tab is hidden. Best score and mute are remembered.

## How it works

- `logic.js` holds all the rules with no DOM: a one-dimensional world where every hazard sits on one side of the seam (or, for orbs, on whichever side its sine wave currently is). A flip takes 0.15 s and the hitbox switches sides halfway through.
- The course is generated in patterns (single crystals, zig-zags, long walls, risky gaps with a shard inside, orbs). Every pattern goes through one `addBlock` helper that pushes a block right whenever the side changes, so there is always at least `speed × (flip + reaction time)` between hazards on opposite sides.
- Objects are pooled and recycled; the renderer (`main.js`) draws everything on a canvas with procedural hills, crystals, particles, trail, squash and screen shake, and reacts to event counters in the state rather than callbacks.
- `audio.js` makes every sound with the Web Audio API.
- `tests/logic.test.mjs` (run with `node tests/logic.test.mjs`) checks flipping, collisions, scoring, close calls, the generator's fairness gaps over 60 seeds, and lets a look-ahead autopilot play 25 two-minute runs.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Glyph Garden** — a word game growing words from letter seeds; rejected because a decent dictionary would bloat a static page.
- **Kite Line** — steer a kite through wind gusts by reeling in and out; physics tuning risk too high for one session.
- **Dice Forge** — a roguelite-lite where you assign dice rolls to beat monsters; heavy on UI with less moment-to-moment juice.
- **Signal Relay** — a two-player same-keyboard race to route signals; overlaps with the existing two-player duel.
