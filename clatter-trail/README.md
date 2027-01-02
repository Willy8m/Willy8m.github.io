# Clatter Trail

A one-tap arcade game about racing a toppling domino chain. A ghost tile sweeps back and forth ahead of your last domino: tap to set it down. Land it in the green gap, hop the cracks in the trail, collect gems by setting tiles on them, and don't let the falling chain catch up with you.

## How to play

- **Tap / click / Space / Enter / ↑**: set the next domino where the ghost tile is.
- Green gap = **Perfect**: more points and a growing combo. Pale gap = fine. Red = too close, too far or over a crack, which costs a life (●●●).
- Every 25 tiles gives back a life. The game ends when you run out of lives or the chain topples your last tile.
- **P / Esc** pause, **R** restart, **M** mute. The game pauses itself when the tab is hidden.
- Your best score and the mute setting are saved in your browser (localStorage).

## How it works

- `js/logic.js` holds the pure game rules with no DOM: seeded procedural trail (a smoothly bending curve sampled every 0.05 units), crack and gem placement, the triangle-wave placement sweep, gap judging, scoring and combos, and the toppling wave. The chain falls faster as the run goes on, and faster still when you build a long lead, so the pressure never lets up.
- Every crack can be crossed from any last-tile position (tested), so a run can never reach a dead end.
- `js/main.js` draws everything on a canvas with a camera that follows and turns with the trail. Particles and labels use fixed pools, so nothing is allocated per frame. Colours follow your light/dark setting (ivory tiles on teal felt, or ebony tiles on sand).
- `js/audio.js` makes every sound with the Web Audio API: filtered-noise clacks, pitched blips that climb with your combo, and a low buzz for misses.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tidewright**: a two-player game on one keyboard where players push sandbars to steer a rising tide. Balancing it fairly was too risky for one session.
- **Kiln Keeper**: hold to stoke a kiln and keep its heat inside a drifting band. The loop was too thin to replay.
- **Word Weir**: drop letter blocks into a river to spell words. It needs a big dictionary download.
- **Pendulum Post**: swing a mail sack on a rope to drop letters into chimneys. Too close to existing throw-and-fling games in the gallery.
