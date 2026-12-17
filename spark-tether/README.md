# Spark Tether

A one-button arcade climb. A spark whirls around a glowing anchor; let go at the right moment and it flies off along its orbit's tangent. Reach the next anchor before the one you're on burns out.

## How to play

- **Tap / click / Space** (or ↑ / W): let go of the anchor.
- Fly into the next ring to catch it. Shots that pass through the small inner ring are **perfect** and build a combo worth extra points.
- Side walls bounce you back. Miss everything, or hold on too long once an anchor starts burning out, and the spark fizzles.
- **P / Esc** pause, **R** restart, **M** mute (remembered). Your best score is saved in this browser.
- **Daily challenge** (button on the start/results screen, or **D**): a course seeded from today's date, identical for every player. Your best and number of attempts for the day are kept, and **Copy result** puts a shareable line on the clipboard.
- A dashed **YOUR BEST** line marks the furthest anchor you reached in your best run, so you can see when you're about to beat it.
- After a run ends, input is ignored for a moment so a mashed release key doesn't skip past your results.

Anchors shrink, spin faster, slide sideways and burn out quicker as you climb. Runs last a minute or two.

## How it works

- `logic.js` holds the pure rules: a seeded PRNG, procedural anchor generation with a difficulty curve, orbit/flight simulation at a fixed 120 Hz step, wall bounces, capture, perfect detection (closest approach of the flight line to the anchor centre) and scoring.
- `logic.js` also derives the daily seed (`dateKey` + FNV-1a `seedFrom`); the fixed-step simulation makes a seed fully reproducible.
- `game.js` draws everything on a canvas (no images), runs the camera, screen shake, squash-and-stretch, a pooled particle system and trail, plays Web Audio synth sound effects, and pauses when the tab is hidden.
- `tests/logic.test.mjs` checks the rules with node, including a bot that aims at tangent points and must survive 60 hops: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Echo Lanes** – a rhythm game where you repeat a growing pattern across four lanes (rejected: overlaps with the existing Polyrhythm Wheel).
- **Fuse Grid** – a number-merging puzzle with fuses that explode tiles (rejected: harder to make readable in 10 seconds).
- **Ink Duel** – two-player territory painting on one keyboard (rejected: needs two players to shine).
- **Pebble Skipper** – time taps to skip a stone across waves (rejected: thinner core loop than tether-and-fling).
