# Loom Rise

A one-tap weaving game. A band of thread slides back and forth across the loom; tap (or press Space) to lay it on the cloth below. Whatever overhangs is snipped off, so the cloth narrows with every sloppy lay — miss completely and the thread slips. Each band also cycles through thread colours: lay it while it shows the **wanted** colour for a growing streak multiplier.

## How to play
- **Tap / Space / Enter / ↓** — lay the band.
- **Perfect** lay (lined up within a hair): +2, and three perfects in a row widen the cloth again.
- **Colour match**: the dashed slot and the "Wanted" dot show the colour the pattern asks for. Consecutive matches multiply your points (up to ×5).
- **P / Esc** pause · **R** restart · **M** mute (remembered). Best score is saved locally.

## How it works
- `logic.js` holds the pure rules: seeded RNG, shuttle motion, colour cycling, overlap/trim, perfect detection, widening and scoring. It is tested by `tests/logic.test.mjs` (`node tests/logic.test.mjs`).
- `game.js` draws everything on a canvas (woven bands, loom frame, falling offcuts, sparks), with object pools so the frame loop does not allocate, screen shake and squash on each lay, Web Audio plucks that climb the pentatonic scale with your streak, and auto-pause when the tab is hidden.
- Speed rises and the colour cycle quickens with every row; a fourth colour joins at row 12.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Kite Tangle** — two-player kite duel on one keyboard; rejected as too close to the existing Spin Sumo duel slot.
- **Glyph Ladder** — a word-chain climbing game; rejected because a good dictionary is a heavy download.
- **Cairn Balance** — physics stone stacking; rejected for the build risk of a stable rigid-body sim.
- **Lockstep Lanes** — a rhythm lane-switcher; rejected as too close to Echo Totem.
