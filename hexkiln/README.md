# Hexkiln

A hexagonal merge puzzle about glassmaking. Every move slides **all** the glass gems on a 19-cell hex kiln in one of six directions. When two gems with the same number meet, they fuse into the next tier (Ember → Bead → Drop → Marble → Prism → Lens → Orb → Star → Sun → Nova → Heart). Lumps of grey slag drop into the kiln more and more often. They never move and they split lanes in two. Forge a gem next to a slag lump to crack it, and break it for a bonus. When no move can change the board, the kiln is full and the run ends.

## How to play

- **Touch / mouse:** swipe the board in any of the six hex directions, or use the on-screen pad.
- **Keyboard:** `Q` ↖ `E` ↗ `A` ← `D` → `Z` ↙ `C` ↘ (numpad 7 9 4 6 1 3 also work). The arrow keys work too: ←/→ slide sideways, and ↑/↓ slide diagonally, leaning toward the last ←/→ you pressed.
- `P`/`Esc` pause, `R` restart, `M` toggles sound (the setting is remembered).
- Scoring: forging a tier-*n* gem scores 2ⁿ, and breaking slag scores 25. Your best score and best gem are saved in your browser.

## How it works

- `logic.js` holds the pure rules: axial hex geometry, slide lines for each direction, merge and slag rules, spawning from a seeded RNG, the difficulty curve and swipe-to-direction snapping. It has no DOM, so `node tests/logic.test.mjs` can test it, including 200 full random games.
- `game.js` draws on a canvas with pre-rendered gem sprites, slide tweens with squash and stretch, pooled particles, floating score text and screen shake. It handles keyboard, swipe and pad input and stops drawing when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API (pentatonic chimes that rise with each tier, noise-burst cracks), so there are no audio files.
- Difficulty: slag drops every 9 moves at first and every 3 moves by the end. After move 120 it takes three forges to break instead of two. Tier-2 gems also spawn more often over time.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Wick & Wax**: a one-button candle-carrying runner where wind gusts threaten the flame. Rejected because it is too close to the existing one-button runners.
- **Anagram Anvil**: hammer falling letter tiles into words. Rejected because it needs a large dictionary download.
- **Tidepool Tactics**: a 2-player hot-seat game about pushing crabs off rocks. Rejected because several local duels already exist.
- **Metronome Maze**: a maze where you can only step on the beat. Rejected as higher risk for timing feel on phones.
- **Hexkiln** (chosen): a fresh six-direction take on slide-and-merge with immovable slag. It is easy to grasp in 10 seconds, has low build risk and plenty of room for juice.
