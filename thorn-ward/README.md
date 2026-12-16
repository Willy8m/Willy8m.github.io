# Thorn Ward

A bite-sized tower-defence game set in a garden at dusk. Beetles, ants, armoured snails and the occasional great moth march along a winding dirt path towards the seed vault. Plant guardians on the grass beside the path, earn seeds from every bug you squash, and see how many waves you can hold.

## How to play

- Pick a plant in the dock (or press **1 / 2 / 3**), then tap or click a grass tile to grow it.
  - **Thorn** (◆40): fast single shots at the bug furthest along the path.
  - **Puffcap** (◆50): a spore pulse that slows and nicks everything around it.
  - **Sunburst** (◆90): slow, heavy blasts that splash a whole crowd.
- Tap a plant to select it, then **Upgrade** (up to level 3) or **Sell** it for 70% of what you spent.
- Waves start on their own after a short countdown; call one early with **Next wave** (**N**) for bonus seeds.
- Every fifth wave brings a great moth. Each bug that reaches the vault costs health; at zero the game ends.
- Keyboard: arrows move the cursor, Enter plants or selects, U upgrade, S sell, N next wave, F double speed, P/Esc pause, R restart, M mute.
- On portrait phones the board turns so the path flows from top to bottom.

Your best score and the mute setting are kept in localStorage.

## How it works

- `logic.js` holds all the rules with no DOM: a seeded path generator (vertical runs are kept at least two steps apart so the path never brushes itself), wave composition, exponential health scaling, targeting, projectiles, splash, slow, economy and scoring. Enemies, shots and events live in fixed-size pools, so a running game allocates nothing per frame.
- `game.js` draws everything on a canvas with code (no images), handles input and layout, and turns the logic's events into particles, rings, squash-and-stretch, screen shake and floating text.
- `audio.js` synthesises every sound with the Web Audio API.
- `tests/logic.test.mjs` checks paths for hundreds of seeds, the economy, losing when undefended, and that a simple bot survives the early waves but eventually falls. Run it with `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Ink Levee**: draw short walls to steer a rising flood into reservoirs. Rejected: needs fluid physics that would be hard to keep at 60 fps on phones.
- **Glyph Drop**: a falling-letter word game. Rejected: it needs a sizeable dictionary file and word games are fiddly with touch input.
- **Ice Courier**: sliding-ice puzzles with a solver-verified generator. Rejected: the gallery already has several puzzles.
- **Kite Duel**: two-player kite-line cutting on one keyboard. Rejected: there is already a local two-player duel, and it doesn't work well on touch.
