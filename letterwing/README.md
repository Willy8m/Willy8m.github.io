# Letterwing

A paper-plane gliding game over a rooftop town at dusk. Hold to pull the nose up, let go to dive for speed, ride the smoke rising from chimneys to climb, and catch the letters on the way. Roofs, the canal and crows end the flight.

## How to play

- **Hold** Space / ↑ / W, or touch and hold the screen, to pull up. **Release** to glide nose-down.
- Pulling up trades airspeed for height. Climb too long and you **stall**: the nose drops until you're fast again.
- **Chimney smoke** is an updraft. Fly through it to gain height. Holding inside the column slows you down so you rise further.
- **Letters** score 25 each. Catch them close together to chain a multiplier, up to ×8.
- Your score is the distance you flew plus your letter points. The best flight is saved in your browser.
- P / Esc pauses, R restarts, M mutes (mute is remembered).

## How it works

- `js/logic.js` holds the pure game rules: a seeded procedural city (buildings, canals, chimneys with updraft columns, letter arcs, bobbing crows), an energy-trading glider model (gravity along the flight path, drag, stall and recovery, a minimum forward drift), collisions and chain scoring. Difficulty rises over the first 3.2 km: taller towers, more crows, weaker and sparser updrafts. There is always another updraft within reach.
- `js/main.js` draws everything on a canvas with code (parallax skyline, lit windows, smoke particles, envelopes, flapping crows, a folded paper plane with squash and a dashed trail). It runs the rules at a fixed 120 Hz step, synthesises all sound with the Web Audio API (wind that follows your airspeed, pentatonic chimes for chains, stall beeps, crash), and pauses when the tab is hidden. Particles and popups come from fixed pools, so the frame loop doesn't allocate.
- Light and dark colour schemes give a peach sunset or a starry night.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Quill Ward**: a typing defence where you type words to banish runes as they creep closer. Dropped because typing on a phone keyboard is clumsy.
- **Tide Push**: a turn-based board duel where placed stones push their neighbours off the edge. Dropped because it came too close to an existing tabletop game.
- **Keel Over**: stack cargo on a rocking boat. Dropped because it needs a rigid-body physics engine, which is too risky for one session.
- **Duel Flood**: a two-player territory flood on a hex grid. Dropped as too close to classic colour-flood games.
