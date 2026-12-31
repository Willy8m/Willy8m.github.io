# Halo Breaker

A brick breaker with no paddle. You steer a glowing **repulsor halo** along the bottom of the arena. Its force field pushes the orb away and bends its path into curves, and holding **Pulse** makes it push much harder. Break the wall before it creeps down to the dashed breach line, and keep the orb from slipping past you.

## How to play
- **Move:** ← / → (or A / D), mouse, or drag a finger anywhere on the field.
- **Launch:** Space / ↑, or tap the field.
- **Pulse:** hold Space, hold the mouse button, or hold the on-screen PULSE button on touch screens. It drains the energy arc inside the halo, which refills while you rest.
- **Pause:** P / Esc or the pause button. **Restart:** R. **Mute:** M or the speaker button (it is remembered between visits).

Bricks you break without touching the halo build a combo multiplier, up to ×8. Gold bricks are armoured and take 2 or 3 hits. Coral bricks explode and chain into their neighbours. Each cleared wall pays a bonus and starts a faster, taller, quicker-falling one. You have 3 lives, and your best score is saved in your browser.

### Power-up capsules
Broken bricks sometimes drop a capsule. Catch it with the halo core before it falls off the bottom. Active powers are shown as timer rings in the top-left corner. They are cleared when you lose a life or start a new wall.
- **⚡ Overcharge** (7 s): pulsing costs no energy.
- **◎ Wide field** (10 s): the repulsor field is 35% larger.
- **❄ Wall frozen** (8 s): the wall stops creeping down.
- **♥ +1 life** (rare): up to 5 lives, or 250 points if you already have 5.

## How it works
- `logic.js` holds the pure, deterministic game rules. It covers seeded mirrored level generation, sub-stepped circle-vs-rect collisions, the radial repulsor field (its force falls off with distance), speed regulation, combos, bomb chains, seeded power-up capsules and the creeping wall. It has no DOM, and it reports events through a preallocated ring of event objects, so the hot loop doesn't allocate.
- `game.js` runs a fixed 120 Hz simulation on `requestAnimationFrame`. It draws everything on a canvas from pre-rendered glow sprites, plus a pooled particle system (typed arrays), screen shake, flashes and squash-and-stretch. It pauses automatically when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API. Breaking bricks climbs a pentatonic scale as your combo grows.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Letter Loom**, a falling-letters word builder. Rejected because it needs a sizeable dictionary download and has a higher build risk.
- **Beat Ferry**, a rhythm lane game. Rejected because synced music timing is hard to make feel good without real tracks.
- **Hex Claim**, a 2-player territory strategy game with short rounds. Rejected because it has less "juice" and overlaps with Spin Sumo's local-duel niche.
- **Glass Splitter**, swipe-to-slice drifting polygons. Rejected because there's no natural keyboard control.
