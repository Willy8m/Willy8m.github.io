# Spin Sumo

A one-button sumo duel. Your little wrestler spins on the spot. **Hold** to charge the way it faces, **release** to start spinning back the other way. Shove your rival off a ring that keeps getting smaller. First to 3 rounds wins.

## How to play
- **Solo ladder**: beat a series of CPU rivals, each sharper than the last. Hold <kbd>Space</kbd> (or touch and hold anywhere). Your best run, counted in rivals cleared, is saved in your browser. Your current run is saved too, so after a refresh or a trip to the menu you can pick up with **Continue run**. Losing a match ends the run.
- **2 players**: Coral uses <kbd>A</kbd> and Teal uses <kbd>L</kbd>. On a phone or tablet, each player holds one half of the screen.
- Boosting drains the ring around your wrestler. If it runs empty you're winded and can't charge until it refills.
- Tap quickly to flip your spin and fine-tune your aim. A wrestler that is charging is heavier, so it gets pushed back less in a clash.
- Honors *reduced motion* (no screen shake, flashes or slow motion) and announces scores and results to screen readers.
- <kbd>P</kbd>/<kbd>Esc</kbd> pause · <kbd>R</kbd> restart · <kbd>M</kbd> mute (remembered between visits).

## How it works
- `logic.js` holds the pure rules with no DOM: spin and thrust physics with exponential drag, collisions between equal discs with restitution above 1 for punchy knockbacks, the stamina system, the shrinking ring, round and match scoring, and a CPU whose aim tolerance, reaction time and prediction improve with level. It uses a seeded RNG.
- `game.js` draws everything on a canvas. The simulation runs at a fixed 120 Hz step. Particles come from a fixed pool, so nothing is allocated per frame. It also adds screen shake, hit flashes, brief slow motion on big hits and squash-and-stretch. The game pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API (oscillators and filtered noise).
- `tests/logic.test.mjs` covers the rules and runs CPU-vs-CPU matches to check that every match ends and that stronger rivals win. Run it with `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Tally Tumble**: a number-merge puzzle on a tilting board. Rejected because it sits too close to well-known merge games.
- **Echo Steps**: a rhythm game where you repeat a growing beat pattern. Polyrhythm Wheel already covers the musical side.
- **Root Rush**: a word game where you grow words from a root. Needs a sizeable dictionary, which is too risky to ship cleanly.
- **Tide Keeper**: a short strategy game where you place dykes against procedural floods. Balancing it was too risky for one session.
