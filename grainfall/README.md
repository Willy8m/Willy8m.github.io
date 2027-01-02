# Grainfall

A falling-sand sorting arcade game. A spout wanders across the top of the screen pouring coloured sand. Slide and tip your plank under the stream so each colour pours into the jar that matches it. Wrong colours muddy the sand and drain your purity; when it hits zero the run is over.

## How to play

- **Slide the plank:** ← / → (or A / D), or drag anywhere on the playfield.
- **Flip the tilt:** Space / ↑ / ↓, or a quick tap. Sand rolls toward the plank's low end (marked with an arrow).
- Watch the **NEXT** chip in the top-left: it shows the colour coming after the current batch, and the bar shows how much of this batch is left.
- Fill a jar to its rim to **seal** it for a bonus. The purer the jar, the bigger the bonus.
- Long runs without a wrong grain raise your multiplier (up to ×5).
- Every 22 seconds the level rises. The flow gets faster, a third and then a fourth jar appear, sealed jars start swapping colours, and pegs begin to scatter the sand.
- **P / Esc** pause, **R** restart, **M** mute. Your best score and mute setting are saved in your browser.

## How it works

- `logic.js` is the pure game module. It holds a 72×120 cellular-automaton sand grid in typed arrays and steps it twice per tick. Each step runs bottom-up, alternating scan direction per row. A grain falls, then slides diagonally (only if no corner blocks it), and a grain resting on the plank rolls toward its low end. The plank is redrawn into the grid when it moves, and it pushes any grains it overlaps upward instead of deleting them. Grains that cross the jar rim are tallied per column and colour, then scored. The module also covers spout wandering, batches, levels, sealing and colour swaps. Everything is seeded and deterministic.
- `game.js` draws the grid into a 72×120 `ImageData` buffer. That buffer is scaled up without smoothing, and vector effects go on top: plank glow, spout, jar labels, pooled particles and screen shake. It also handles keyboard and pointer input, and Web Audio sound effects made from oscillators and filtered noise. The simulation runs on a fixed 60 Hz timestep, and the game pauses when the tab is hidden.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Bellrope Relay**: a one-button rhythm game about ringing a carillon in sequence. Dropped because it is too close to the existing rhythm games.
- **Tidewright**: dig channels in a beach to steer the incoming tide into sandcastle moats. Dropped because water flow plus digging was too risky to build in one session.
- **Pair Pilots**: a local two-player co-op where one player steers and one fires. Dropped because the factory already has several one-keyboard duels.
- **Cipher Drop**: a word game with falling letters that you assemble into words. Dropped because it needs a sizeable dictionary asset.
