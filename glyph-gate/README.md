# Glyph Gate

An arcade shape-fitting game. Stone gates rush toward you out of the distance, each with a keyhole cut through it. Turn and slide your glowing glyph until it fits the keyhole exactly before the gate arrives. Get it wrong and the gate cracks one of your three shields.

## How to play
- **Move:** arrow keys / WASD, the on-screen d-pad, or drag on the playfield
- **Rotate:** Space (or Z / X / Q / E), the ⟳ button, or a quick tap on the playfield
- **Dash:** Enter / Shift or the DASH button pulls the gate in at once. The more time you skip, the bigger the bonus.
- **Pause:** P / Esc or the ❚❚ button · **Restart:** R · **Mute:** M (remembered between visits)

The glyph turns green when it lines up with the keyhole. Glyphs grow from 3 to 6 cells, gates speed up, and from gate 6 on, decoy holes appear. Some decoys are mirror images, and since you can only rotate, those never fit. Clear 8 gates in a row to win back a shield. Your best score is saved in your browser.

## How it works
- `js/logic.js` holds the pure rules: random connected polyominoes, rotation with wall kicks, rotation-invariant shape comparison, gate generation with non-overlapping real and decoy holes, exact-fit checking, scoring and the difficulty curve.
- `js/game.js` draws everything on a canvas. The gate's perspective scale is `1 / (1 + (1 - p)·5)`, which makes it accelerate as it nears you. It also handles input and adds the effects: a preallocated particle pool, screen shake, squash and stretch, rotation tweens and flashes. The game pauses when the tab is hidden.
- `js/audio.js` makes every sound with the Web Audio API: no audio files.
- Tests: `node tests/logic.test.mjs`. Among other things, they check that every generated gate can be solved and that no decoy fits.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Ember Stack:** a physics tower of glowing coals that cools down as you build. Too close to Loom Rise.
- **Hex Harvest:** a 2-minute territory duel against an AI on a hex grid. Getting the AI right was the risky part.
- **Comet Tail:** a snake variant where your tail fences off regions. Overlaps with Lumen Lasso.
- **Word Kiln:** fire letter tiles in a kiln to make words before they crack. It would need a sizeable dictionary file.
