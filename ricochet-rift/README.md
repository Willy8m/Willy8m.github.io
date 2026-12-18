# Ricochet Rift

A bank-shot arcade puzzle. Every level scatters glowing crystals across a dark rift full of walls and round bumpers. You get one spark per shot: aim it, let it ricochet, and shatter every crystal before your shots run out.

## How to play

- **Aim:** drag on the playfield (touch or mouse), move the mouse, or hold <kbd>←</kbd>/<kbd>→</kbd> (or A/D).
- **Fire:** release the drag, click, or press <kbd>Space</kbd> / <kbd>Enter</kbd> / <kbd>↑</kbd>.
- **Pause:** <kbd>P</kbd> or <kbd>Esc</kbd> · **Restart:** <kbd>R</kbd> · **Mute:** <kbd>M</kbd> (remembered between visits).
- Crystals shattered in the same shot multiply their points (×2, ×3 …) and each bounce before a hit adds a bank bonus.
- Clearing a level gives +1 shot, or +2 if you cleared it with a single shot (max 6). Run out with crystals left and it's over.
- Difficulty rises each level: more crystals, more walls and bumpers, moving crystals from level 5, a smaller bounce budget, and a shorter aiming guide (it shows two bounces at first, then one, then only up to the first contact).

Your best score and deepest level are saved in localStorage.

## How it works

- `game.js` — pure, DOM-free rules: seeded level generation (mulberry32), sub-stepped circle-vs-rectangle and circle-vs-circle collisions with reflection, the bounce budget, scoring, the shot/level state machine and the aim-preview simulation (which reuses the real physics step, so the guide is exact).
- `main.js` — canvas rendering with a cached background layer, pooled particles (typed arrays), trail ring buffer, screen shake, hit-stop, squash and stretch, pointer/keyboard input and screens. The loop stops when paused, and the game pauses when the tab is hidden.
- `audio.js` — every sound is synthesised with the Web Audio API.
- `tests/game.test.mjs` — run `node tests/game.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Glyph Ladder** — a word game climbing one letter change at a time; rejected because it needs a large word list to feel fair.
- **Cairn Balance** — stacking irregular stones with real rigid-body physics; too risky to make stable and fair without a physics engine.
- **Kite Duel** — two-player kite fighting on one keyboard; fun but hard to make legible on a phone.
- **Tide Signal** — a lighthouse-beam ship-guiding game; promising but the steering rules needed more tuning than one session allows.
