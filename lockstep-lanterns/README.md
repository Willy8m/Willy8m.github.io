# Lockstep Lanterns

A twin-move puzzle race. Every move steers **both** lantern spirits at once: the round amber lantern and the diamond teal lantern. Get each one onto its own matching lamp ring before your oil runs out.

## How to play
- **Arrow keys / WASD**, **swipe**, or the on-screen pad move both lanterns one tile in the same direction.
- A lantern facing a hedge or the garden edge stays put while its twin keeps going. That's how you pull them out of step.
- Lanterns can't share a tile or pass through each other.
- Step into a pond and you splash back to the start. The oil you spent is gone.
- Each move burns 1 oil. Lighting a garden refunds par + 5 oil, plus 3 more for a perfect (par) solve.
- **R** resets the garden, **P/Esc** pauses, **M** mutes.
- **Daily garden** gives everyone the same sequence of gardens for the day.

## How it works
- `logic.js` holds the pure rules: the simultaneous step with wall, collision and swap blocking, a breadth-first search over every (amber, teal) position pair, and a seeded procedural generator. The generator grows a random garden, explores every reachable pair state and picks goal tiles whose shortest solution falls inside that level's difficulty band. Every garden is solvable, and its par is the true optimum.
- `game.js` draws on a canvas. The static garden is pre-rendered to an offscreen layer, particles live in a preallocated pool, and the game pauses when the tab is hidden.
- `audio.js` makes all sounds with the Web Audio API. Mute and best scores are stored in localStorage.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Curl Comet**: a curling-style slide-and-sweep game. Too close to the existing golf and stone-skipping games.
- **Bellows Forge**: a heat-band timing game. The core loop wasn't readable in 10 seconds.
- **Tumbler Heist**: a lock-picking timing game. Too similar to the existing one-button timing games.
- **Letter Lift**: a word-stacking game. It needed a large embedded dictionary.
