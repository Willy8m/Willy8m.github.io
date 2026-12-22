# Pip & Peril

A bite-sized dice-tactics dungeon duel. Every turn you roll a handful of dice and split them between **Strike**, **Guard** and **Mend** while the monster in front of you shows exactly what it will do next. Beat it, pick a boon, and descend to a tougher floor. How deep can you get?

## How to play

- Tap a die, then tap a slot (or press `1`–`6`, then `A` Strike / `S` Guard / `D` Mend). Tap a placed die to take it back.
- **Matching dice double a slot**: two 4s in Strike hit for 16, not 8.
- `R` rerolls every die still in the tray (once per turn to start). `Enter` ends your turn — unplaced dice are wasted.
- Read the foe's intent: ⚔ attack, 💥 smash, ⛨ armor (soaks your next strikes), 🩸 drain (heals it).
- After each win choose one of three boons: extra dice, per-die bonuses, rerolls, max HP, thorns, or a full heal. Every fifth floor is a Warden boss.
- `Esc`/`P` pauses, `M` mutes. Best score and deepest floor are saved on your device.

## How it works

- `js/logic.js` is pure, deterministic game logic (seeded mulberry32 RNG): dice, slot scoring, enemy scaling and intents, turn resolution as an ordered event list, and rewards.
- `js/main.js` plays those events back with canvas juice — pooled particles, floating numbers, screen shake, squash-and-stretch monsters drawn procedurally — and renders the dice as accessible DOM buttons.
- `js/audio.js` synthesises every sound with the Web Audio API; the mute toggle is remembered.
- `tests/logic.test.mjs` covers the rules and runs a 300-seed greedy-bot balance check: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Sandglass tilt** — rotate a falling-sand box to route coloured grains into cups (too close to Tilt Bloom, and costly to keep at 60 fps on phones).
- **Constellation recall** — a memory game redrawing ever-longer star patterns (overlaps Echo Totem's call-and-response).
- **Vault whisper** — a one-button lockpicking timing game (too close to Loom Rise's timing loop).
- **Letter lanes** — catch falling letters to spell words (needs a large dictionary download).
