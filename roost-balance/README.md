# Roost Balance

A balancing arcade game. A branch rests on a single pivot, and birds keep wanting to land on it. You choose where each one perches. Keep the branch level as birds arrive and fly off, gusts of wind push, and heavier birds turn up.

## How to play

- **Aim** with ← → or A / D, by moving the mouse, or by dragging a finger.
- **Drop** the hovering bird with Space, ↓ or a click, or by lifting your finger.
- **Pause** with P or Esc. **Mute** with M (the setting is remembered). **Restart** with R.

Points:

- Every landing scores. Heavier birds, and birds farther from the pivot, score more.
- Placing a bird so that it cancels out the current imbalance earns a **Balanced!** bonus.
- Holding a loaded branch dead level adds **Steady** points every second.

Dangers:

- When the branch tilts past the slip angle, birds start sliding downhill. A bird that slides off the end costs a feather, and you have three.
- When the tilt reaches the red zone of the spirit level, the branch creaks. If it creaks for too long, it snaps.
- A hovering bird waits for only a short time. If you don't drop it, it picks its own perch, somewhere near the tips.

New birds and hazards arrive as you level up:

- Level 2: crows.
- Level 3: hopping sparrows that walk along the branch, plus gusts of wind, which are announced by an arrow.
- Level 4: heavy owls.

Your best score is saved on this device.

## How it works

- `logic.js` holds the pure, deterministic game rules and has no DOM code. The branch is a damped rigid beam on a spring pivot. Each bird adds torque `w·x` and inertia `w·x²`. The angle is integrated in fixed 1/120 s substeps. Birds take up space: a landing goes to the nearest free perch, and the knot at the pivot is off limits. Slipping, falling, creaking, levels and gusts are all part of the rules. It uses a seeded RNG, and events go into fixed typed arrays.
- `game.js` draws everything on a canvas: the pre-rendered sky, the branch, birds, particles, wind streaks and the spirit-level gauge. It handles keyboard and pointer input and turns logic events into effects (screen shake, feathers and leaves, floating text). All effect objects come from pools, so nothing is allocated every frame. The game pauses when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API.
- `tests/logic.test.mjs` tests the rules: `node tests/logic.test.mjs`. It includes a simple balancing bot to check that the game is survivable, and an idle player to check that the game is not.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Bellrope Relay**, a rhythm game where you ring tower bells in rounds. Rejected because it is too close to the existing call-and-response rhythm game.
- **Lexi Lift**, a word game where you build words while rising. Rejected because it needs a sizeable dictionary to be fair.
- **Tide Tactics**, two players taking turns placing sandbags before the waves come. Rejected because the strategy needs careful AI balancing, which made it risky to build.
- **Comet Courier**, a snake-like delivery game with a lethal tail. Rejected because it overlaps with the existing trail and lasso games.
