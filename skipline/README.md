# Skipline

A one-button jump-rope rhythm game. Two friends turn the rope on a rooftop playground at dusk; you hop it on the beat. Tap for a quick hop, hold to float higher and snatch drifting fireflies. Every 12 skips a new round starts: the rope speeds up, and every other round a second rope joins for double dutch.

## How to play

- **Jump:** `Space`, `↑` or `W` — or tap/press anywhere on a phone. Hold for a higher, floatier jump.
- Jump just **before** the rope reaches your feet for a **Perfect**. Four perfects in a row raise the multiplier (up to ×5); a late or early jump still clears but resets the streak.
- Catch fireflies with high jumps for bonus points.
- Get caught by the rope three times and the game is over.
- `P` / `Esc` pause, `R` restart, `M` mute (remembered). The best score is saved in your browser.

## How it works

- `logic.js` holds the pure game rules: jump physics with variable height, rope phases (rope *k* sits at phase `p + k/2` and sweeps under your feet each time its phase passes a whole number), perfect timing windows, rounds, scoring and fireflies. It emits events into a preallocated buffer, so there are no per-frame allocations.
- `main.js` draws everything on a canvas (cached background, pooled particles and popups), turns events into juice (squash and stretch, screen shake, sparks) and handles input, pause on hidden tab, and storage.
- `audio.js` synthesises all sound effects with the Web Audio API.
- Tests: `node tests/logic.test.mjs` (includes a timing bot that plays into double dutch).

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Chalk Hopscotch** — a memory-and-reflex hopscotch run; rejected as too close to Echo Totem's call-and-response.
- **Kite Lines word game** — spelling words with letters on kite tails; needed a dictionary download, higher build risk.
- **Dumpling Steamer** — a stacking-and-timing cooking game; overlaps Loom Rise's stacking.
- **Tug Duel** — a two-player button-mashing tug of war; too thin a core loop for replays.
