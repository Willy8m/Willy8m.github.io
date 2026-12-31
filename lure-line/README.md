# Lure Line

A one-minute night-fishing arcade game. Drop a glowing lure from your little boat, hook a fish on the way down, then steer through more fish on the way back up: every extra fish on the line multiplies the whole haul. Brush a jellyfish and the line snaps, so you lose the catch and 3 seconds.

## How to play
- **Move the boat:** ← → or A / D, or drag anywhere on touch screens.
- **Drop / reel in:** Space (or ↓ / Enter), or tap. Press again while the lure sinks to reel in early.
- **Pause:** P or Esc · **Restart:** R · **Mute:** M (remembered between visits).
- Fish are worth more the deeper they swim: minnow 10, perch 25, lanternfish 60, rare gold 150. Green clockfish add 5 seconds to the clock.
- A haul scores *(sum of fish values) × (number of fish)*, so a 4-fish chain is worth far more than four single catches. The round speeds up and more jellies drift in as the minute goes on. Your best score is saved in your browser.

## How it works
- `logic.js` holds the pure game rules with no DOM: seeded RNG, fish spawning by depth and difficulty, hook states (idle → drop → reel → snap), circle collisions, haul scoring and the round timer. It uses fixed object pools and an event buffer, so it allocates nothing per frame.
- `game.js` draws everything on a canvas (glows are pre-rendered sprites), turns logic events into particles, screen shake, floating text and Web Audio sound effects, and runs a fixed 120 Hz timestep. The game pauses itself when the tab is hidden.
- `tests/logic.test.mjs` tests the rules with plain Node: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Gearwright**: rotate gears so a chain of them meshes before a crank turns. Rejected because generating solvable puzzles was too risky for one session.
- **Cairn Stack**: drop swinging stones to build a balanced cairn. Rejected because it would need believable stacking physics without a physics engine.
- **Bellringer Duel**: a two-player rhythm battle on one keyboard. Rejected because it was too close to Echo Totem and Skipline.
- **Sokoban-style frost pushing**: rejected because it overlapped Rime Run's ice puzzles.
