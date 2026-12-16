# Polarity Drift

An original magnetic arcade game. You pilot a charged drone through a field of drifting ore and mines. **Opposites attract, likes repel**: flip your charge to pull in ore of the other colour while pushing away mines of your own colour.

## How to play
- **Move:** WASD / arrow keys, or drag anywhere on the screen (touch or mouse).
- **Flip polarity:** Space (or J / X / Shift), tap the screen, tap the ± button, or put down a second finger.
- **Pause:** P / Esc or the ❚❚ button · **Restart:** R · **Mute:** M (remembered).

Collect opposite-charged ore (+10 × multiplier). Every 5 ore in a row raises the multiplier; letting a catchable ore drift away breaks the combo. Like-charged ore just bounces off you. Mines cost a life (you have three). Gold stars are worth 50 × multiplier. Every 20 seconds the level rises: more, faster traffic — and from level 3 some mines wear a ring and switch charge every few seconds.

## How it works
- `logic.js` — pure game rules with no DOM: seeded PRNG, the inverse-falloff field force, spawning, collisions, scoring/combo, difficulty curve. All entities and events live in preallocated pools so the hot loop does not allocate.
- `main.js` — canvas renderer (code-drawn shapes, particles in typed arrays, screen shake, squash on flip, tethers showing what your field is pulling), input, HUD and the title/pause/game-over flow. The game pauses when the tab is hidden.
- `audio.js` — Web Audio synth for every sound effect; mute state in localStorage.
- `tests/logic.test.mjs` — run `node tests/logic.test.mjs`.

Best score is stored in localStorage. Light and dark colour schemes follow your system.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Crate Cairn** — a physics stacking game balancing odd-shaped stones; rejected as riskier to tune a stable physics solver in one session.
- **Word Sluice** — letters flow down channels to spell words; rejected because it needs a sizeable dictionary download.
- **Prime Sieve** — an arcade game about shooting composites; too close to existing number puzzles in the gallery.
- **Kite Duel** — two-player kite fighting on one keyboard; overlaps with the existing local duel game.
- **Tide Market** — a short-round trading strategy game; less immediate "understand in 10 seconds" appeal.
