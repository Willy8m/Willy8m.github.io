# Deepvein Drill

An original arcade digging game. Steer a little drill down a procedurally grown mineshaft, snatch gems and fuel cells, dodge lava and grind through bedrock — and see how deep you get before the tank runs dry.

## How to play

- **Move:** ← / → (or A / D), tap left or right of the drill, swipe, or use the on-screen ◀ ▶ pads on phones.
- **Dash:** hold ↓ (or S, or the ▼ pad / swipe down). Faster descent, double depth points.
- **Pause:** P or Esc, or the pause button. **Restart:** R. **Mute:** M (remembered between visits).

What you'll hit underground:

| Tile | Effect |
| --- | --- |
| Gem | 10 points × chain multiplier (grows every 3 gems, up to ×5) and a little fuel |
| Fuel cell | +30 fuel |
| Rock | costs 3 fuel |
| Lava | burns 25 fuel and breaks your chain |
| Bedrock | stalls the drill — it grinds through after 4 ticks, at a fuel cost; better to steer around |

The shaft speeds up and gets meaner every 100 m as you pass through new strata (topsoil, red clay, slate, basalt, crystal deep). Your best score and depth are saved in your browser.

## How it works

- `logic.js` holds all the rules with no DOM: a seeded PRNG, row generation into a 32-row ring buffer (`Uint8Array`), a random-walking "safe column" that guarantees a route free of bedrock and lava, fuel economy, scoring and a fixed-size event queue the renderer reads for effects.
- `game.js` runs a fixed-timestep loop (tick interval shrinks with depth), draws everything on a canvas with code-drawn tiles, a pooled particle system (typed arrays, no per-frame allocations), screen shake, squash-and-stretch and floating score text. It pauses when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API.
- `tests/logic.test.mjs` checks the rules and runs a greedy lookahead bot (`tests/bot.mjs`) over many seeds to keep the balance honest. Run with `node tests/logic.test.mjs`.

No build step, no libraries, no tracking.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Hex merge tide** — a number-merging puzzle on a hex board that slides in six directions; too close to Tally Tide's number theme.
- **Kiln Stack** — drop and balance wobbly clay pots on a potter's wheel; physics stacking felt risky to tune in one session.
- **Kite duel** — two-player kite-line cutting on one keyboard; overlaps Spin Sumo's local-duel niche.
- **Letter loom** — weave words through a loom grid; needs a word list, which adds weight and licensing questions.
