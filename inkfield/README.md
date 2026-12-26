# Inkfield

A 45-second arcade territory duel. Roll your ink blob across a rocky field — every tile you touch turns your colour, including tiles your rival already painted. Whoever owns more of the field when the clock runs out wins.

## How to play
- **Solo:** arrows or WASD (or swipe on a phone) to steer against Ink-bot. Win a round and the next Ink-bot is faster and smarter; your best run (rounds won in a row) is saved.
- **2 players:** P1 uses WASD, P2 uses the arrow keys. On a phone, each player swipes on their half of the board.
- 💧 **Splash bomb** paints a diamond of tiles around you. ⚡ **Bolt** makes you 60% faster for 3 seconds.
- P / Esc pause · R restart the round · M mute (remembered).

## How it works
- `logic.js` holds all rules with no DOM: seeded point-symmetric boards (rocks are rejected if they would cut the field apart, checked by flood fill), tile-to-tile movement with buffered turns, painting/stealing counts, pickups, and a BFS-driven CPU that heads for the nearest tile it doesn't own, with ladder-scaled speed and randomness.
- `game.js` draws everything on a canvas (squash-and-stretch blobs, popping tiles, pooled particles, screen shake), synthesises sound with the Web Audio API, and handles keyboard and swipe input. The game pauses when the tab is hidden.
- Tests: `node --test tests/`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Stack** — balance procedurally shaped stones into a tower; rejected because stable rigid-body stacking is a big physics risk for one session.
- **Rune Ladder** — a word-chain game changing one letter at a time; rejected because it needs a large embedded dictionary to feel fair.
- **Gear Train** — tap to drop gears so a chain of cogs meshes in time; rejected as hard to read in 10 seconds.
- **Lockpick Pulse** — a one-button timing game of setting pins; too close to existing one-button timing games in the gallery.
