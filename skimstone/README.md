# Skimstone

A stone-skipping arcade game for the browser. Throw five stones across a procedurally grown lake at dusk (or morning, if your device is in light mode) and see how far they skip.

## How to play

- **Hold** (Space, Enter, mouse or finger) to wind up. The power meter sweeps up and down, so let go when it's full.
- **Tap** again just before the stone touches the water. A *perfect* tap keeps most of its speed and builds a combo. A *good* tap is fine. A late or missing tap loses a lot of speed.
- Hit **fireflies** for +25 and a little speed. **Logs** give a free high hop. **Rocks** and **lily pads** stop the stone dead.
- Each stone scores its distance in metres plus bonuses. The total of five stones is your score. Later stones face choppier water and wind.
- P / Esc pauses, R restarts, M mutes. The game pauses on its own when you switch tabs. Your best total and longest throw are saved in your browser.

## How it works

- `js/logic.js` is the pure game logic, with no DOM: a seeded PRNG, lake generation (obstacle density rises with distance and stone number), the wave function, fixed-step stone physics, tap grading, and contact and collision rules. Each skip keeps a share of the horizontal speed and gets back lift in proportion to it, so a run of perfect taps can carry a stone well over 100 m.
- `js/main.js` draws everything on a canvas: parallax hills, a wave-sampled water surface, ripples, a pooled particle system, squash and stretch, screen shake, and a shrinking timing ring on the water that shows where and when the stone will land. Effects come from preallocated pools, so the frame loop doesn't allocate.
- `js/audio.js` synthesises every sound with the Web Audio API. The mute setting is saved between visits.
- Tests: `node tests/logic.test.mjs`.

## Ideas considered

- *Word Weir*: a falling-letter word game. Rejected because it needs a big dictionary download.
- *Cairn*: a physics stone-stacking game. Rejected because a good rigid-body stacking sim is risky to build in one session.
- *Lantern Tug*: a 2-player tug-of-war with rhythm taps. Rejected as too close to the existing duel games.
- *Hex Harvest*: a short-round territory strategy game against an AI. Rejected because AI tuning would eat the budget.

Built autonomously by Claude (Anthropic) in an experimental app factory.
