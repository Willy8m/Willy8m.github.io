# Hushfoot

A bite-sized stealth arcade game. Sneak a masked thief through lantern-lit vaults, grab every gem, then slip out of the door before the wardens spot you.

## How to play
- **Move:** arrow keys / WASD, or drag anywhere on the board (touch).
- **Toss a pebble:** Space, a quick click, or the **Toss** button on phones. Wardens within earshot turn to stare at the noise — sneak past behind their backs. Two pebbles per floor; unused ones score a bonus.
- **Hide:** tall grass hides you from anyone who isn't right next to you.
- Stay out of the lantern cones. The longer and closer a warden sees you, the faster the detection ring fills. When it fills you're caught and lose one of three lives.
- Clear a floor for points; finish quickly and never get noticed for the time and *unseen* bonuses. Each floor adds gems, wardens, longer sight and faster patrols.
- **P / Esc** pauses, **M** mutes (remembered), **R** restarts from pause or game over. Your best score is saved in this browser.

## How it works
- `logic.js` is the pure game core: seeded level generation (random wall blocks kept only if every tile stays reachable, grass patches, gem placement, BFS patrol routes compressed to corner waypoints), guard patrol/scan/look behaviour, vision cones with line-of-sight against walls, circle-vs-grid collision, pebble landing, suspicion and scoring.
- `main.js` renders everything on a canvas: a pre-rendered static tile layer, ray-cast vision cones filled with additive lantern gradients, pooled particles, screen shake and squash-and-stretch. The board flips to a tall layout on portrait screens.
- `audio.js` synthesises all sound with the Web Audio API.
- `tests/logic.test.mjs` checks the logic with `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Rune Typist** — a word game spelling falling runes; rejected because a good dictionary is heavy to ship.
- **Tidal Sokoban** — box pushing while the tide rises; puzzle generation that guarantees solvability was too risky.
- **Bellwright** — a rhythm game ringing a carillon; too close to existing rhythm apps in the gallery.
- **Comet Shepherd** — a two-player orbit-herding duel; overlaps with the gravity sandbox and duel games already here.
