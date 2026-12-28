# Coral Carom

A pocket pinball table on a coral reef. Flip the pearl into the anemone bumpers, light all five clams to raise the tide, and carom off the jellyfish that drift in as the water gets rougher.

## How to play

- **Left flipper:** `←`, `Z`, `A` or left Shift · **Right flipper:** `→`, `/`, `L`, `X` or right Shift
- **Nudge:** `Space` / `↑` (or the Nudge button on touch screens) — a small bump with a cooldown
- **Touch:** tap and hold the left or right half of the table
- `P` / `Esc` pause, `R` restart, `M` mute (remembered between visits)

You have three pearls. Each fresh pearl gets a five-second ball save. Hitting a clam lights it; light all five for a tide bonus. Every new tide multiplies all points, raises gravity, speeds up the jellies and adds new ones (tide 2 and tide 4). Your best score is saved in your browser.

## How it works

- `logic.js` is the pure game: table geometry as line segments and circles, a fixed 240 Hz physics step, tapered capsule flippers whose surface velocity is added to collisions (that is what gives shots their snap), pop bumper and slingshot kicks, scoring and the ball-save and drain rules. It emits events into preallocated typed arrays so the hot loop allocates nothing.
- `main.js` draws everything on a canvas (no image files), turns events into particles, popups, screen shake and sound, and handles keyboard, multi-touch and pausing when the tab is hidden.
- `sfx.js` synthesises every sound with the Web Audio API.
- `tests/logic.test.mjs` checks collisions, scoring, levels, ball save, game over, flipper launches, determinism and that a ball never escapes the table: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Hush Heist** — a turn-based stealth grid game with guard vision cones; too close to the existing dungeon crawler's threat tiles.
- **Sand Funnel** — falling-sand puzzle where you draw ramps to sort coloured grains into jars; guaranteeing solvable generated levels was too risky.
- **Cairn Stack** — physics stacking of irregular stones; overlaps with the balancing game already in the gallery.
- **Bellringer** — a call-and-response rhythm game; the gallery already has a rhythm drum game.
