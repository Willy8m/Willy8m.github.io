# Snowbound Roll

An arcade downhill game. You are a snowball rolling down an endless slope: steer through fresh drifts to grow, smash trees, rocks and cabins once you are big enough, and keep ahead of the thaw. The sun gets warmer every second, so standing still means melting.

## How to play

- **Steer:** `←` `→` or `A` `D`. On touch screens (or with a mouse), press and drag anywhere: the ball heads for your finger's column.
- **Grow:** roll through white **drifts** and bowl over **snowmen** (they also feed your combo).
- **Smash:** anything with a pulsing golden ring is small enough to flatten. Each smash raises your combo multiplier (up to ×10).
- **Avoid:** obstacles without a ring knock a big chunk off you and reset your combo. Brown **slush** melts you fast.
- You lose when you shrink to nothing. Your best score is saved in this browser.
- `P` / `Esc` pause, `R` restart, `M` mute (remembered between visits). The game pauses itself when the tab is hidden.

## How it works

- `game.js` is pure game logic with no DOM: a seeded PRNG, row-by-row procedural slope generation with difficulty that ramps over distance, steering with size-dependent inertia, the grow/melt economy, collision and smash rules, and scoring. It writes into preallocated object and event pools, so nothing is allocated per frame.
- `main.js` draws everything on a canvas in code (pines, rocks, cabins, snowmen, drifts, slush, tracks, particles), adds the juice (screen shake, squash-and-stretch, flashes, floating scores) and handles input, panels and the light/dark palettes (a sunny afternoon or a moonlit night run).
- `audio.js` synthesises every sound with the Web Audio API: filtered noise crunches for smashes, a low thud for crashes, chimes that rise with your combo.
- Tests: `node tests/game.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Kite Duel**: two kites on one keyboard trying to cut each other's strings. Rejected: a two-player duel (Spin Sumo) already exists.
- **Bell Tower**: a word game ringing letter bells into words. Rejected: shipping a decent dictionary would be heavy and risky for a static page.
- **Balloon Ballast**: keep a hot-air balloon flying through a cave by heating and dropping sandbags. Rejected: too close to existing one-button games.
- **Ink Territory**: a short-round strategy game where you spread ink over a hex grid against an AI. Rejected: a good AI opponent is the big risk to get done in one session.
