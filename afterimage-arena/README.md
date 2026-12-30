# Afterimage Arena

An original arcade dodger where every path you take comes back to haunt you.
Grab the gem — and the exact route you took to reach it becomes an **echo**: a glowing
hazard that replays your movement, in sync, every round from then on. Touch an echo
and the run is over. Let the gem's timer ring run out and the run is over too.

## How to play
- **Move:** arrow keys / WASD, or touch-and-drag anywhere on the arena (a floating thumbstick appears).
- **P / Esc** pause · **R** restart · **M** mute (remembered between visits).
- Hollow echoes are harmless — they are just appearing or about to vanish. Solid ones hurt.
- Points: 100 per gem plus a speed bonus for time left, ×1.5 every 5 gems, and +25 for
  each near miss. The timer shrinks from 8 s to 4.5 s, and at most 12 echoes haunt the
  arena (the oldest fades when a 13th is born). Your best score is saved locally.

- **Daily run:** one shared seed per calendar day, so everyone starts with the same gems.
  It keeps its own best score and try count for today; the Endless mode keeps the all-time best.
- When an echo catches you, its whole route lights up and the game-over card tells you which gem
  run it came from, alongside your score, gems, close calls and best.

Tip: short, tidy routes make small echoes. Long detours fill the arena with your past.

## How it works
- `logic.js` holds all the rules as pure, deterministic code (seeded RNG, fixed 60 Hz step):
  movement, wall clamping, path recording into preallocated `Float32Array`s, echo looping
  with harmless edge frames, collisions, near misses, scoring and gem placement that
  prefers open space away from existing echo paths. It also records which echo ended the run and
  derives the daily seed from the local date.
- `main.js` renders to a canvas (squash-and-stretch player, trails, particles from a pooled
  buffer, shockwaves, screen shake), handles keyboard/touch input, and pauses when the tab
  is hidden. `audio.js` synthesises every sound with the Web Audio API.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Kiln Stack** — physics stacking of wobbly pots on a potter's wheel; rejected: tuning physics stability is risky in one session.
- **Word Weir** — letters float down a river and you dam them into words; rejected: needs a sizeable dictionary download.
- **Two-Thumb Comets** — steer two orbs at once with the left and right halves of the screen; rejected: awkward on keyboard.
- **Lantern Locks** — sliding-block puzzle with light beams; rejected: hand-made levels needed for quality.
