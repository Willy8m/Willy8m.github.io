# Orbit Garden

A small gravity sandbox. You fling planets around stars and gravity decides what happens next. Before you let go, a dotted line shows the path the planet will take, so you can aim for a stable orbit, a slingshot past a star, or a collision.

## How to use

- **Drag** anywhere on the sky to launch a body. It flies off in the direction you drag, and a longer drag makes it faster. The dotted line predicts its path, and an ✕ marks where it would crash.
- **Tap or click** without dragging to drop a body on a circular orbit around whatever pulls on that spot the hardest.
- Choose the **mass** of new bodies: Moon, Planet, Giant or Star (keys `1`–`4`).
- **Scenes:** Solar system, Binary stars, Figure-eight (the three-body choreography), Dust disk and Lone star.
- **Add orbiter** (`A`) adds a planet on a circular orbit, so you can play without a mouse.
- **Undo** (`Z` or `Backspace`) removes the last body you added. Press it again to keep going back. Bodies that have since merged into something bigger are skipped. Undo also brings your garden back after **Clear** or a scene change.
- **Share** (`S`) copies a link that holds your whole garden: every body's position, velocity and mass. Whoever opens it sees the same system. Nothing is uploaded, because it's all in the part of the link after the `#`.
- Bodies that drift out of view are marked by small coloured arrows at the edge of the screen, so you can find them again.
- **Zoom and pan:** use the mouse wheel to zoom toward the cursor, or `+` / `−`. Pan by right-dragging, middle-dragging or Shift-dragging, or with the arrow keys. On a phone, pinch with two fingers to zoom and drag with two fingers to pan.
- **Trails** (`T`), **Recenter** (`F`, brings drifting systems back to the middle and resets the view), **Clear** (`C`), **Pause** (`Space`).
- Your garden is saved in `localStorage` and is still there when you come back.

## How it works

- `physics.js` is a small N-body simulator with no DOM code. It uses velocity-Verlet integration (time step 0.1), G = 1 and a little gravitational softening to keep close passes stable.
- When two bodies overlap they merge. Mass and momentum are both conserved, and the heavier body keeps its colour and trail.
- The view is a simple camera: a world-space centre plus a zoom level, both saved with your garden. Zooming keeps the world point under the cursor (or under your fingers) fixed.
- The path preview copies the current system, adds the body you're about to launch, and runs a few hundred steps ahead every frame.
- The presets are placed in circular orbits, with the softening taken into account. They are then shifted so their centre of mass sits still at the origin. The figure-eight uses the known Chenciner–Montgomery initial conditions, scaled to screen size.
- The simulation advances by real elapsed time, not by frame count, so it runs at the same speed on 60 Hz and 120 Hz screens.
- `garden.js` encodes a garden into a compact, URL-safe base64 JSON string for share links. It validates and clamps everything it decodes.
- Run `node tests/physics.test.mjs` and `node tests/garden.test.mjs` to check stable circular orbits, energy and momentum conservation in every preset, merge physics and the path predictor. The second checks the share-link round trip, its rejection of bad input, and the edge-marker maths.

Plain HTML, CSS and ES modules, with no build step and no dependencies. Colours follow your system's light or dark setting.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Baker's percentage calculator**: scales a sourdough recipe from flour weight and hydration. Useful, but plain to look at.
- **Morse code listening trainer**: plays Koch-method audio drills. Good for learning, but less immediately fun.
- **Light-path tile puzzle**: rotate tiles to route light to lanterns. Needs level design and a solver, so it was riskier in one session.
- **Tide-pool generative art**: a slowly drifting, seeded ecosystem drawing. Nice to look at, but there's little to do.
