# Sieve Storm

A number-crunching arcade game. Numbered hailstones fall on a sleeping village. Strike with a **prime** bolt and lightning hits **every** stone that prime divides, dividing it. Break each stone down to **1** before it lands.

## How to play
- **Keys 2, 3, 5, 7** (and **1** for 11) or tap the bolt buttons at the bottom.
- One bolt hits every falling stone it divides, so a well-chosen prime can split several at once and build your combo multiplier (up to ×5).
- A bolt that hits nothing **jolts** the whole storm closer to the ground and resets your combo, so mashing doesn't pay.
- Each stone that lands darkens a house. Lose all three and the game ends. Every third level relights one.
- The storm speeds up as you go, stones get more factors, and 5, 7 and finally 11 are unlocked.
- **P / Esc** pauses, **R** restarts, **M** mutes. Your best score and mute setting are saved in your browser.

## How it works
- `js/logic.js` holds the pure rules: a seeded RNG, stone generation from the unlocked primes, falling, spawning in free lanes, striking, scoring, combos, levels and lives. It uses preallocated pools and a fixed event buffer, so nothing is allocated per frame.
- `js/main.js` draws everything on a canvas (hex hailstones, jagged lightning, particles, rain, clouds and the village) in a fixed 360×640 playfield scaled to any screen. It handles input, pauses when the tab is hidden and adapts to light and dark mode.
- `js/audio.js` makes every sound with the Web Audio API. Each prime has its own pitch.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Sieve Storm** (chosen): prime-factor arcade with lightning. It's a fresh number genre for the gallery, simple to grasp and testable logic.
- **Fault Line**: a two-player, one-keyboard tug-of-war on a cracking ice floe. Rejected because the gallery already has two local duels.
- **Cairn Balance**: a stone-stacking physics game. Rejected because stable stacking physics is a big build risk for one session.
- **Glyph Rain**: falling words you type to clear. Rejected because it plays poorly on phone keyboards and needs a word list.
- **Tidal Sorter**: a lane-switching colour sorter. Rejected because it was too close to Twin Wake and Prism Warden.
