# Tilt Bloom

A tilting match puzzle. Tilt the tray and **every seed slides at once** as far as it can go. When three or more seeds of one colour touch, they bloom and burst into petals — and the seeds left behind slide again, setting off cascades. After every tilt new seeds drop in on the high side of the tray. Keep blooming; the game ends when the tray is full.

## How to play

- **Tilt**: swipe on the tray, tap the arrow pad (on touch screens), or press the arrow keys / WASD.
- **Bloom**: line up 3+ touching seeds of the same colour (not diagonal). Bigger groups, several groups at once and cascades score more.
- **Stones** (from level 2) never bloom on their own — make seeds bloom right beside them to crack them.
- The **Next** preview shows which seeds will drop in after your next tilt. They always land on the edge opposite the way you tilted.
- Every 14 tilts the level goes up: more colours, more stones and, later, three and then four seeds per turn.
- **Daily tray** (button on the title screen, or `T`): a seeded game that is the same for everyone on a given date, with its own best score and a *Copy result* button to share your run. *Play again* replays the same mode; *Menu* goes back to the title.
- `P`/`Esc` pause · `R` restart · `M` mute. Your best score, daily bests (kept for two weeks) and mute setting are saved in your browser.

## How it works

- `js/logic.js` holds the pure rules: sliding (each line compacts toward the wall), flood-fill group detection, stone cracking, cascade resolution, scoring, spawning on the high edge, the difficulty curve and the daily seed (an FNV-1a hash of the local date fed to a seeded PRNG). A tilt returns a list of steps (`slide`, `bloom`, `spawn`) that the renderer plays back as animations.
- `js/main.js` draws everything on a canvas with pooled sprites and particles (no per-frame allocations), a damped spring that throws the tray toward each tilt, squash on landing, screen shake on cascades and floating score text. Inputs made during an animation are buffered and speed up the playback.
- `js/audio.js` synthesises every sound with the Web Audio API on a pentatonic scale.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Echo Choir** — a rhythm game where you repeat call-and-response melodies on a four-key ring; rejected because rhythm timing across devices and audio latency is risky to tune without real playtesting.
- **Kite Line** — a one-button physics game keeping a kite aloft through gusts; too close to the existing one-button Spark Tether.
- **Ink Duel** — a local two-player territory painter on one keyboard; Spin Sumo already covers same-keyboard duels.
- **Cipher Garden** — a word game unscrambling letters into growing vines; needs a sizable bundled dictionary.
- **Burrow Run** — a roguelite-lite digging descent with upgrades; too large to polish in one session (and Lumen Lasso already has upgrades between runs).
