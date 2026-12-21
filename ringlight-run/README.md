# Ringlight Run

A three-ring arcade dash. Your spark circles endlessly around a night-time beacon on one of three glowing orbits. Hop between the rings to light the amber lamps, chain them into combos and slip past the shades drifting the other way, while the night keeps getting faster.

## How to play

- **↑ / → / W / D**: hop one ring outward. **↓ / ← / S / A**: hop one ring inward.
- **Touch**: tap anywhere outside your ring to hop out, or inside it to hop in. The **In / Out** pads at the bottom do the same.
- Light lamps within 3.5 s of each other to build a combo. Every 3 lamps in a row raise the multiplier (up to x5), and the central beacon grows with it.
- Shades (dark wisps with pink eyes) cost a life when they touch you, and you get three. Shades fade in harmlessly, so you get a moment to react. From night 4, some shades chase you clockwise.
- Now and then a white **flare** appears: grab it to banish every shade on the field.
- **P / Esc** pause, **R** restart, **M** mute (remembered). Your best score is saved in this browser. The game pauses on its own when the tab is hidden.

## How it works

- `logic.js` holds the pure rules with no DOM: a seeded Mulberry32 PRNG, a fixed pool of entities (lamps, shades, flares), smooth ring hops, arc-length collision tests, combo and multiplier scoring, and a difficulty curve that steps up every 15 seconds. Nothing in it allocates during a step. Events (lamp, hit, flare, level, game over) go into a preallocated queue that the renderer reads.
- `game.js` runs the simulation at a fixed 120 Hz and draws everything on a canvas: a cached starry backdrop, pooled particles and score popups, a ring-buffer trail, squash-and-stretch, screen shake and flashes. It also plays Web Audio synth effects, where each lamp in a combo climbs a scale.
- `tests/logic.test.mjs` checks the rules with node, including a simple look-ahead bot that must survive and score across 20 seeds: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Glyph Ledger**: a word game that builds words from falling letter tiles. Rejected because it needs a large dictionary download.
- **Kiln Keeper**: hold a pottery kiln in its temperature band by timing bellows taps. Rejected because the loop is hard to make readable in 10 seconds.
- **Ink Border**: a two-player territory-painting duel on one keyboard. Rejected because it is too close to the existing two-player duels.
- **Pendulum Post**: stack swinging parcels on a crane. Rejected because stacking physics is riskier to tune in one session.
