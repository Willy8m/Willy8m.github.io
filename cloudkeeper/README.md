# Cloudkeeper

A small physics juggling arcade game. Little cloud puffs keep sinking towards the meadow — tap just beneath them to gust them back into the sky. Keep every puff aloft for as long as you can.

## How to play

- **Tap / click** below a puff to blow a gust: it lifts every puff within the ring and pushes them away from where you tapped, so tapping off-centre steers them sideways.
- Each puff you hit grows your **combo** (points per hit rise every 5). A gust that hits nothing breaks the combo — no spamming.
- Fly a puff through a **★ star** for bonus points (more with a high combo).
- From level 3, purple **thistles** drift across the sky — they pop any puff they touch.
- Every 20 seconds the level rises: gravity gets heavier and more puffs join (up to four).
- You have three lives; a puff that hits the ground or a thistle costs one.
- **Keyboard:** arrows/WASD move the gust ring, `Space`/`Enter` gusts, `P`/`Esc` pause, `R` restart, `M` mute.

Your best score and the mute setting are saved in your browser (localStorage). The game pauses automatically when the tab is hidden.

## How it works

- `logic.js` holds all the pure rules: puff physics (gravity, drag, wall and ceiling bounces, soft elastic puff–puff collisions), the radial gust impulse, scoring and combos, star and thistle spawning from a seeded PRNG, levels and lives. It emits small events (`hit`, `star`, `drop`, `pop`, …) that the renderer turns into juice.
- `main.js` runs a fixed 120 Hz sub-stepped simulation inside `requestAnimationFrame`, draws everything with Canvas 2D (code-drawn clouds with faces, squash and stretch, pooled particles, rings and floating text, screen shake) and scales the 360×640 world to any screen.
- `audio.js` synthesises every sound with the Web Audio API — gust notes climb a pentatonic scale as the combo grows.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Glyph Gate** — a falling-letter word game; rejected because a good dictionary adds a lot of weight and risk.
- **Kite Duel** — two-player kite cutting on one keyboard; fun but hard to make readable on a phone.
- **Tide Clock** — a rhythm game timed to waves; too close to the existing Echo Totem.
- **Pebble Cairn** — a physics stacking game; overlaps with Loom Rise's stacking loop.
- **Cloudkeeper** (chosen) — a one-touch juggling game with an instantly readable goal, strong physical feedback and low build risk.
