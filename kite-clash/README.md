# Kite Clash

A kite-fighting duel in the dusk sky. Steer your kite so its nose sweeps **across your rival's string** — the string snaps and their kite drifts away. Keep your own string out of their path, grab golden wind sparks for a burst of speed, and never let your kite touch the ground.

## How to play

- **Solo ladder** — face a sky rival who gets faster and sharper every round you win. You have three lives; your score is the number of rivals you cut. Your best ladder is saved in your browser.
- **2 players** — one keyboard, first to 3 rounds. Coral steers with `A` / `D`, teal with `←` / `→`.
- **Touch** — solo: hold the left or right half of the screen. Two players: the bottom of the screen is split into four zones (coral ◀ ▶, teal ◀ ▶).
- `P` / `Esc` pause, `R` restart, `M` toggle sound (remembered).

If a round drags on, both strings start reeling in, pulling the kites closer together.

## How it works

- `game.js` holds the pure rules: kite motion with a fixed turn rate, wall bounces, a tether constraint that turns a taut kite along its circle, ground crashes, string cuts (segment intersection between a kite's swept path and the rival's string, ignoring a short safe tip by the kite), simultaneous-cut clashes, the wind-spark boost and the computer rival's steering (attack the low part of the rival's string, swing its own string away from threats, grab nearby sparks).
- `main.js` runs a fixed 120 Hz simulation step, renders on a canvas with a pre-drawn sky, pooled particles, tails stored in typed ring buffers, slow-motion and screen shake on a cut, and pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API.
- `tests/game.test.mjs` checks geometry, tethering, cuts, crashes, boosts, AI-vs-AI balance and the ladder bookkeeping: `node tests/game.test.mjs`.

No build step, no libraries, no tracking.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tide Typesetter** — a word game where letters wash in on waves; rejected because a good word list adds a lot of weight and risk.
- **Kiln Keeper** — juggle the heat of several pots in a kiln; the core loop felt too close to existing juggling/timing apps.
- **Cairn Balance** — stack procedural stones without toppling; real rigid-body physics was too risky for one session.
- **Ferry Lanes** — route boats between docks by drawing lanes; strong idea but heavier UI and level design.
