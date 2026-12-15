# Flock & Fold

A colour-sorting herding game. You are a sheepdog in a little meadow: drive every coloured sheep into the pen of its colour before sundown. Sheep flee from you and huddle with their own colour, wrong pens bounce them straight back out, and from day 3 a wolf slips in from the hedges to snatch strays.

## How to play

- **Move:** WASD / arrow keys, follow the mouse, or drag a finger on phones.
- **Bark:** Space (or X / J), click, double-tap, a second finger, or the on-screen **Woof!** button. A bark shoves nearby sheep away from you and scares off the wolf; it recharges in 1.6 s (the ring around the dog).
- **Pause:** P or Esc (also auto-pauses when the tab is hidden). **Restart:** R. **Mute:** M (remembered).
- Fold sheep in quick succession for a combo (up to ×5). Clearing a day banks 10 points per second left, plus 250 if no sheep was lost. Each sheep the wolf takes costs 4 seconds.
- Every day brings more sheep, more colours (up to four, each with its own shape mark for colour-blind play), jumpier sheep and less time. Your best score is saved in this browser.

## How it works

- `js/game.js` is the pure simulation (no DOM): a fixed-step boids-style flock (separation from everyone, cohesion and alignment with same-coloured sheep, wander, fear of dog and wolf), axis-aligned pens that capture matching sheep and push others out through their open sides, a wolf with hunt/flee states, scoring, combos, and procedural level generation from a seeded RNG.
- `js/main.js` renders everything on one canvas (a pre-rendered meadow plus code-drawn sheep, dog and wolf), handles keyboard/mouse/touch, and uses preallocated particle, ring and text pools so the hot loop does not allocate.
- `js/audio.js` synthesises barks, baas, chimes and the wolf's howl with the Web Audio API.
- Tests: `node tests/game.test.mjs` (determinism, fleeing, pens, wolf, bonuses, and a tiny herding bot that clears day 1).

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Rune Sprint** — a word game where you run across lettered tiles; rejected because a good dictionary is heavy and risky to ship statically.
- **Cairn Keeper** — physics stone balancing; rejected because stable stacking physics is risky to tune in one session.
- **Tide Lanes** — a two-player tug-of-war lane pusher on one keyboard; close, but less fresh than the herding twist.
- **Ember Garrison** — a tiny tower-defence in short rounds; rejected as too large for a polished single session.
