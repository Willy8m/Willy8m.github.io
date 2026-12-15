# Conway's Game of Life

An interactive, zoomable playground for John Conway's cellular automaton. Draw cells, drop in classic patterns (gliders, spaceships, oscillators, a glider gun, methuselahs), switch to other Life-like rules and watch the world evolve.

## How to use

- Press **Space** (or **Play**) — the page opens with a glider gun ready to fire.
- **Click / drag** on the grid to draw; dragging over a live cell erases instead.
- Pick a **pattern**, then click the grid to stamp it (**Q** rotates, **Esc** cancels).
- **Step** (N / →), **Random** (R), **Clear** (C); adjust speed with the slider or `[` `]`.
- **Reset** (Backspace / Home) rewinds to the pattern as it was when you last pressed Play or Step after editing — handy for re-running an experiment.
- Mouse wheel zooms, right- or middle-drag pans; on touch screens pinch with two fingers to zoom and pan (or use the Pan tool); **F** fits the grid.
- *World & rules*: choose HighLife, Seeds, Day & Night and others, or type any `B…/S…` rule; change grid size, toggle edge wrapping, trails and grid lines.
- **Import / Export RLE** to share patterns with other Life software. Plaintext (`.O.`) patterns are accepted too.

Your grid and settings are saved in your browser (localStorage) automatically.

## How it works

The world is a flat `Uint8Array`; each generation counts the eight neighbours of every cell (wrapping on a torus or treating the edge as dead) and applies the birth/survival rule. Cells are painted at one pixel per cell into an offscreen canvas that is scaled up without smoothing, so even large grids render quickly. A short history of state hashes detects extinction, still lifes (auto-pause) and oscillation periods. The pure logic lives in `life.js` and is tested with `node tests/life.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.
