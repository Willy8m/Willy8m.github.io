# Sonar Sweep

An original arcade dive through a pitch-black cave. Your tiny submarine can only see what its sonar echoes back: ping to light up the walls and rocks for a couple of seconds, memorise the passage, then steer through it in the dark. Grab glowing pearls to recharge, and see how deep you can go before your hull gives out.

## How to play

- **Steer:** ↑ / ↓ (or W / S), or drag up and down anywhere on the screen (touch or mouse).
- **Ping:** Space, the round **PING** button on phones, or a quick tap on the screen. Each ping uses one of three sonar charges, which slowly recharge; pearls refill one instantly.
- Avoid the cave walls and rocks: three hits and your hull is breached. The cave narrows and the current speeds up as you go deeper.
- Score = depth + 25 per pearl. Your best score is saved in this browser.
- P / Esc pauses, R restarts, M mutes (the mute setting is remembered).

## How it works

- `game.js` holds all the pure game logic: a seeded procedural cave stored in a fixed ring buffer of wall points, rocks and pearls in fixed pools, expanding sonar rings that time-stamp every wall point, rock and pearl they pass, and collisions and scoring. Nothing allocates per frame.
- `main.js` draws everything on a canvas: walls are almost invisible silhouettes, and edges glow only while their sonar stamp is fresh (or right next to the sub's lamp). It also handles input, the HUD, screen shake and particles. The game pauses when the tab is hidden.
- `audio.js` synthesises every sound with the Web Audio API: the ping, the echo clicks as the ring reaches each rock, pearl chimes and crashes.
- Tests: `node tests/game.test.mjs` checks deterministic generation, that rocks never block the cave, that sonar reveals and fades, charge, hull, pearls, and that a simple autopilot can survive.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Kite Ridge**: a one-button kite that rides gusts along a ridge. Rejected because it's too close to existing one-button flyers in the gallery.
- **Glyph Ladder**: a word game that changes one letter per step. Rejected because it needs a sizeable dictionary download.
- **Tug Loom**: a two-player rope tug on one keyboard. Rejected because Spin Sumo already covers local duels.
- **Cairn Stack**: a balance-stacking physics game. Rejected because rigid-body physics is riskier to tune in one session.
