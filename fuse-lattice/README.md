# Fuse Lattice

A chain-reaction puzzle. Each node on the lattice holds 1–3 charge. Tap one to add charge; at four it **bursts** and fires sparks up, down, left and right. A spark flies over empty cells and charges the first node it hits, and that node may burst too. Clear the whole lattice before your taps run out.

## How to play
- **Tap / click** a node to charge it. On a keyboard, move with the **arrow keys** (or WASD) and press **Space** or **Enter**.
- Taps carry over from one lattice to the next. Clearing a lattice earns bonus taps, and a chain of 10 or more bursts refunds one.
- Longer chains score more: the n-th burst in a chain is worth 10·n points.
- **P** / Esc pauses, **R** restarts the run, **M** mutes. The game pauses itself when the tab is hidden.
- **Daily lattice** (button on the title screen, or **D**): today's run is seeded from the date, so everyone gets the same lattices. Your best daily score and number of tries are kept for the day, and **Copy result** puts your score on the clipboard to share.
- **Main menu** is on the pause and game-over screens. Your best score is saved in your browser.

## How it works
- `logic.js` holds the pure rules: a seeded generator (mulberry32) builds each level, and the board resolves sparks one tick at a time using preallocated typed arrays. Nothing is allocated per tick. Lattices grow from 5×5 to 8×8 and use weaker nodes as you go.
- The daily seed is an FNV-1a hash of the local date (`dailySeed` in `logic.js`), fed into the same level generator.
- `game.js` draws everything on a canvas (springy nodes, spark trails, pooled particles, screen shake), makes sounds with the Web Audio API (pentatonic bursts that rise with the chain), and handles touch, mouse and keyboard input.
- Tests: `node tests/logic.test.mjs`. They cover spark travel, chains, simultaneous hits, scoring, game over, and a greedy bot that must clear level 1 with the starting taps. The tap economy was tuned by simulating hundreds of greedy-bot runs.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Tug-of-tones**: a 2-player rhythm tug-of-war on one keyboard. Rejected because syncing input timing across devices was too risky for one session.
- **Stack Shear**: a physics stacking game with slicing. Rejected because writing a stable stacking physics engine from scratch takes too long.
- **Cipher Drift**: a word puzzle that decodes drifting letter substitutions. Rejected because it needs a word list, which adds a lot of weight.
- **Tide Tiles**: a number-merging game on a board that tilts. Rejected because it is too close to familiar merge games.
