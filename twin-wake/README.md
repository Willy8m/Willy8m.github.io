# Twin Wake

A mirrored arcade catcher. You steer one river spirit; its twin always mirrors you across the centre line. Catch **amber orbs** with the round spirit, **teal diamonds** with the diamond spirit, and keep both away from the pink thorns while the current speeds up.

## How to play
- **Move:** drag sideways anywhere (touch), move the mouse, or hold `←` `→` / `A` `D`.
- Your twin moves the opposite way. To get a gem to the right spirit you sometimes have to cross over through the middle — watch for thorns on the way.
- Catching the right colour builds a streak: every 6 in a row raises the multiplier (up to ×5). The wrong colour or a thorn costs a heart; missing a gem only breaks your streak. Rare golden hearts restore a life.
- Every 20 seconds the current gets faster. Three hearts, one run, usually 1–3 minutes.
- `P`/`Esc` pause · `R` restart · `M` mute (remembered). The game pauses itself when the tab is hidden. Best score and longest streak are saved locally.

## How it works
- `js/logic.js` — pure rules with no DOM: seeded RNG, wave patterns (single gems, mirrored pairs, gem + safe thorn, same-side pairs that force a cross-over), fall-speed and spawn curves, circle collisions, scoring and lives. Objects and events live in preallocated pools so the hot loop does not allocate.
- `js/main.js` — canvas rendering (procedural shapes, wake trails, particles, screen shake, squash), input and game flow.
- `js/audio.js` — Web Audio sound effects; catch notes climb a pentatonic scale with your streak.
- `tests/logic.test.mjs` — run `node tests/logic.test.mjs`. It includes a bot that plays carefully, to check the generated waves are always fair.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Twin Wake** (chosen): mirrored dual-control catcher. Simple to grasp, new twist, low build risk.
- **Cairn Stack**: balance stones with custom rigid-body physics. Rejected: stable stacking physics is risky to build in one session.
- **Cipher Sprint**: crack short substitution-cipher phrases against the clock. Rejected: needs a large hand-written phrase list to replay well.
- **Bramble Bastion**: tower defence in 90-second rounds. Rejected: too big to balance well in a small build.
- **Kite Cutters**: two-player kite duel on one keyboard. Rejected: too close to the existing Spin Sumo local duel.
