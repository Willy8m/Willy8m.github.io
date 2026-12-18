# Rootbound

A tile-turning puzzle against the drought. A spring bubbles in the middle of a little plot of channel tiles; turn the tiles so its water runs through every channel and reaches every sprout before the spring runs dry. Each garden you grow is bigger, and the time is tighter.

## How to play

- **Tap / click** a tile to turn it clockwise. **Right-click** (or Shift-click) turns it back.
- Keyboard: **arrows / WASD** move the cursor, **Space / Enter / X** turn clockwise, **Z / Q** turn back.
- **P** or **Esc** pauses, **R** restarts the run, **M** toggles sound (remembered).
- Orange dots show where water is spilling out of a channel. A garden is grown when every tile carries water.
- Score: 10 points per tile, 5 per second left, and a *tidy* bonus if you used no more turns than par. Leftover time partly carries into the next garden. Your best score is saved in this browser.

## How it works

- `logic.js` holds the pure rules: each tile is a 4-bit mask of open sides. Boards are random spanning trees grown from the centre with a growing-tree algorithm (mixing long corridors and bushy branches as levels rise), then every tile is spun randomly. Because a tree has exactly one fewer link than tiles, the board is solved exactly when a flood fill from the spring reaches every tile, so there are never leaks left in a solved garden.
- `game.js` draws everything on a canvas (no image assets), animates turning, flowing water, blooming flowers and particles from a fixed pool, and pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Cairn Keeper** — stack wobbling stones into a cairn with real physics; rejected as the physics tuning risk was high for one session.
- **Glyph Ladder** — a word-chain game; rejected because a good dictionary would be a large download.
- **Ink Tide** — a two-player territory-painting duel on one keyboard; close second, but Spin Sumo already covers local duels.
- **Bellrope** — a one-button bell-ringing timing game; too close to Spark Tether and Echo Totem.
