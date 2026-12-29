# Tally Tide

A quick number-path puzzle against a rising sea. Drag through touching pebbles (diagonals count) whose numbers **add up exactly to the target**. Cleared pebbles burst, the ones above tumble down, and the tide pulls back. Longer chains score far more and push the water further. Wait too long and the sea covers the board.

## How to play
- **Touch / mouse:** press on a pebble, drag through neighbours, release when the bubble shows the target. Drag back one step to undo it.
- **Keyboard:** arrows/WASD move the cursor, `Q E Z C` (or the numpad) move diagonally, `Space`/`Enter` starts and finishes a chain, `Backspace` undoes a step, `Esc` cancels, `P` pauses, `M` mutes, `R` restarts from the pause or game-over screen, `Q` on the pause screen returns to the menu.
- **Daily tide:** pick *Daily tide* on the title screen for a board seeded by today's date, the same for everyone. It keeps its own best for the day, and *Copy result* on the game-over screen copies a one-line result to share.
- Clear again before the ring next to your score empties (3.5 s) to build a combo multiplier; the ring shows the multiplier your next clear will get. Every few clears the level goes up: the target rises (10 → 12 → 13 … 24) and the tide comes in faster.
- Leave the board alone for a while and a possible chain starts to shimmer.

## How it works
- `js/logic.js` holds the pure rules: 8-way adjacency, path stepping and undo, exact-sum checks, scoring, tide rates, column collapse with refill, and a pruned depth-first search that proves every board has at least one solution (it rerolls the new pebbles, or as a last resort writes a guaranteed chain).
- `js/main.js` draws everything on one canvas: squashy pebbles that fall in, a wavy tide overlay, pooled particles and floating score text. It allocates nothing in the frame loop and pauses when the tab is hidden.
- `js/audio.js` makes the sounds with the Web Audio API (pentatonic steps as a chain grows, chords on a clear). Mute, best score and each day's daily best are kept in localStorage.
- Daily mode seeds the same random generator with a hash of the local date, so the starting board and every refill follow from your moves alone. Shake and flash effects are turned off when the system asks for reduced motion.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Echo Runner**: a one-button runner whose ghost replays your previous run as an obstacle. Rejected: too close to the existing one-button games.
- **Fold Duel**: two players on one keyboard folding a paper strip to cover each other's marks. Rejected: the rules take more than 10 seconds to explain.
- **Glyph Forge**: a word game building words from falling letter runes. Rejected: needs a bundled dictionary, which is heavy for a static page.
- **Beat Lantern**: a rhythm game lighting lanterns on generated beats. Rejected: timing feels wrong without per-device latency calibration.
