# Coil Courier

A first-in, first-out delivery arcade game. You drive a little steam courier that tows a chain of crates around a tiny town.

- Drive over a parcel and it is loaded **right behind your head**.
- Only the crate at your **tail** — the oldest one — can be unloaded, by driving into the house of its colour. Its house glows, and the tail crate wears a dashed ring.
- If the next crates in line share that colour they all unload together as a **chain** (×2, ×3 … points). Starred crates are wild and unload at any house.
- Every delivery refills your **steam**. Run out, hit the town edge, a boulder or your own crates and the route is over.
- Every 6 deliveries starts a new route: faster, one more parcel colour (up to four), more boulders.

## Controls

- **Keyboard:** arrows or WASD to steer, P / Esc pause, R restart, M mute, Enter / Space to start.
- **Touch:** swipe on the board or use the on-screen pad.

Best score and the mute setting are saved in localStorage.

## How it works

- `logic.js` holds all the rules as pure functions over a plain state object (seeded RNG, grid movement, FIFO unloading, chains, levelling, spawning). It never touches the DOM.
- `main.js` runs a fixed-timestep loop (the tick shortens each route), interpolates crates between ticks for smooth motion, and draws everything on a canvas: board tiles are pre-rendered once, particles and floating text come from preallocated pools. The game pauses when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API.
- Colours also carry shapes (circle, triangle, square, diamond) so they can be told apart without colour vision.

Run the tests with `node --test tests/`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Lexicon Drop** — falling-letter word game; rejected because it needs a large dictionary download.
- **Cairn Stack** — physics stone-stacking; rejected for the risk of tuning stable rigid-body physics without an engine.
- **Graze Moth** — bullet-dodger scoring near misses; too close to existing dodgers in the gallery.
- **Tide Mancala** — short-round strategy against a CPU; AI tuning risk within one session.
- **Coil Courier** (chosen) — a fresh queue-ordering twist on the grid-snake idea, with a clear core loop and low build risk.
