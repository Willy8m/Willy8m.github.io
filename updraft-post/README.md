# Updraft Post

An arcade delivery game for the browser where your hot-air balloon can only go **up** or **down**. Every altitude band has its own wind, so you steer by choosing which breeze to ride: rise or sink into a wind that blows toward the floating parcel, snatch it, then find the wind back to the lit house and set it down on the roof before your fuel runs out.

## How to play

- **Space / ↑ / W**, or **hold anywhere on the screen**: fire the burner to rise.
- **↓ / S**, or the **VENT** button on touch screens: sink faster.
- **P / Esc** pauses, **R** restarts, **M** mutes (remembered between visits).
- Chevrons at the edges show which way, and how hard, each layer blows. The winds reshuffle every so often (you'll hear the gust).
- Deliveries refill fuel and score more when they're quick. Quick deliveries in a row build an express streak. Sparks give a little fuel and points. Birds knock fuel out of you and make you drop the parcel.
- Every three deliveries the level goes up: stronger winds, faster reshuffles, more birds and quicker fuel burn. Your best score is saved in the browser.

## How it works

- `logic.js` holds the pure, deterministic game rules: seeded RNG, wind-layer generation and interpolation, balloon physics on a horizontally wrapping strip, pickups, deliveries, birds and fuel. It is tested by `node tests/logic.test.mjs`, which includes a simple autopilot to show the game can be played.
- `main.js` runs a fixed 120 Hz simulation step and draws everything on a canvas: drifting wind streaks, squash-and-stretch balloon, particle bursts, floating score text and screen shake. Particle and text pools are preallocated so the hot loop doesn't allocate. The game pauses when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API (burner roar, chimes, gusts, thuds).

No build step, no dependencies, no tracking.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tide Pool Duel**: a local two-player territory game on a draining tide pool. Rejected because it's too close to Inkfield.
- **Bellrope Relay**: a rhythm game about pulling bell ropes in rounds. Rejected because Echo Totem and Skipline already cover rhythm.
- **Crate Shove**: procedural push-block puzzles. Rejected because generating levels that are always solvable is risky to finish in one run.
- **Word Kiln**: forge words from falling letters. Rejected because a good dictionary would add a lot to the download.
