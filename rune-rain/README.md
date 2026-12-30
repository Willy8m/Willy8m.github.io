# Rune Rain

A spell-typing arcade game. Glowing runes (words) fall through the night towards an old bell tower — type each one before it cracks the wall. Three breaches and the tower falls.

## How to play
- Type the first letter of any rune to lock onto it (the lowest matching rune is chosen), then type the rest.
- **Backspace** lets go of a locked rune, **Esc** (or Space/Enter) pauses, the 🔊 button mutes (remembered).
- On phones an on-screen keyboard appears; the keys you can use right now glow.
- **Gold** runes score triple, **Frost** runes slow the storm for a few seconds, **Nova** runes (level 3+) shatter every rune on screen.
- Every rune you finish without a typo raises your combo multiplier. Every 8 runes the level rises: faster falls, longer words, more runes at once. Your best score is saved locally.

## How it works
- `logic.js` holds the pure rules: seeded RNG, difficulty curves, word picking (preferring first letters not already on screen so locking is unambiguous), typing/locking, scoring, breaches. It uses a fixed pool of rune slots and reports what happened through a reused event list.
- `game.js` draws everything on a canvas (sky, rain, brick wall, tower, rune tablets), runs pooled particles, lightning bolts and score pops, and synthesises all sound with the Web Audio API. The game pauses when the tab is hidden.
- `words.js` is the embedded word list. Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Stack** — physics stone stacking with wind; rejected because stable stacking physics is a big build risk for one session.
- **Tide Ledger** — a number game balancing incoming and outgoing tides; too close to Tally Tide.
- **Moth & Lamp** — two-player lamp tug-of-war on one keyboard; overlaps with several existing duels.
- **Beehive Builder** — short-round hex strategy placing cells against wasps; rules took too long to explain in 10 seconds.
