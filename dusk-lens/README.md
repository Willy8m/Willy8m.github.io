# Dusk Lens

A snapshot arcade game set in a twilight meadow. Each request asks for a photo holding an exact number of one kind of creature ("Frame 2 rose wisps"). Move your camera lens over the fluttering moths, plodding beetles, floating wisps and darting swifts, and snap when the lens holds **exactly** that many, before the light fades.

## How to play
- **Aim:** arrow keys / WASD, or the mouse. On touch screens, drag anywhere (the lens moves with your finger like a trackpad, so your finger never hides it).
- **Snap:** Space / Enter / click, or tap. On touch screens there's also the shutter button.
- **P / Esc** pauses, **R** restarts, **M** mutes (remembered between visits).
- The badge on the lens shows how many of the requested creatures are in frame, and the ring turns gold when the shot is good.
- A wrong shot or a timeout costs one frame of film. A good shot is free, and a *perfect* one (well centred, no other species photobombing) earns a frame back. The game ends when you run out of film.
- Streaks multiply your score. Each good shot makes the next request harder: the lens shrinks, creatures speed up, the timer shortens, counts rise and new species join.
- Your best score is saved in your browser, and the game-over screen shows your three best photos of the run.

## How it works
- `logic.js` holds the pure game rules: a seeded PRNG, the species and how each one moves, a fixed pool of creature objects (no per-frame allocation), the spawner that keeps enough of the requested species around, shot evaluation (framing, centring, photobombs, time bonus, streak multiplier), film and difficulty. `tests/logic.test.mjs` tests it with `node tests/logic.test.mjs`.
- `game.js` draws everything on a canvas: a pre-rendered dusk (or, in light mode, dawn) backdrop, code-drawn creatures, the lens with an iris-shutter animation, pooled particles and floating score text, plus screen shake. Sound effects are made live with the Web Audio API.
- The world is sized so its shorter side is always 480 units, so it scales to any screen. The game pauses itself when the tab is hidden.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Stack:** stack odd-shaped stones with real physics. Rejected because a stable physics engine was too risky to build in one session.
- **Bell Ringer Duet:** a two-player rhythm game where each player rings alternate bells. Too close to the existing Echo Totem and Skipline.
- **Lantern Lexicon:** a word-building game on floating lanterns. It needs a large bundled dictionary.
- **Tide Chess:** short strategy rounds on a board that floods every turn. Hard to explain in 10 seconds.
- **Comet Courier:** a one-button orbital hop. Too similar to Spark Tether and Ringlight Run.
