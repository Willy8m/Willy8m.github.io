# Moss Links

A small mini-golf game for the browser. Every round grows a new course of nine garden holes with stone walls, sand traps, ponds, springy bumpers and sliding stones. Get the ball in the cup in as few strokes as you can.

## How to play

- **Touch / mouse:** press anywhere on the course, drag back and let go. The farther you pull, the harder the putt. The dotted arrow shows where the ball will go.
- **Keyboard:** `←` `→` aim (hold `Shift` to aim finely), `↑` `↓` set power, `Space` or `Enter` to putt.
- `P` or `Esc` pauses, `R` restarts the round and `M` mutes. The mute setting is remembered.
- A ball that lands in water goes back to where you hit it from, and you take one penalty stroke. After 8 strokes you pick up and move on.
- Your score is shown against par (E is even, -2 is two under par). Your best round is saved in this browser.
- **Daily course:** everyone who plays on the same calendar day gets the same nine holes. Your best daily score for today is shown on the title screen.
- **Replay and share:** every course has a short code (shown in the pause menu and on the scorecard). Press **Replay this course** to try the same holes again, or **Copy link** to send the course to a friend. Opening a link with `#c=CODE` offers that exact course. `R` restarts the current course.

## How it works

- `logic.js` holds the pure game logic and doesn't touch the DOM. It has a seeded random generator and one template per hole (open, dogleg, gate, zigzag, pond). More hazards are added as the round goes on, and moving blockers appear from hole 5. Obstacles are placed so they never overlap: walls and bumpers keep a ball-wide gap, sand and ponds never cross, and each sliding stone's whole sweep is kept clear so it never passes through a wall or traps the ball. Every hole is checked with a grid search for a ball-wide path from the tee to the cup, so every hole can be finished. Par is set from the length of that path and the number of hazards.
- The ball moves in fixed 1/240 s steps. Rolling friction combines damping with a constant slowdown, and sand adds much more. The ball bounces off rectangles and circles with some speed lost, and bumpers push it back out. A ball that reaches the cup too fast rolls over the edge instead of dropping in.
- `game.js` draws everything on a canvas. The still parts of the course (grass stripes, sand, water, walls) are drawn once per hole into a separate canvas. Particles and the ball trail use pre-allocated typed arrays, so nothing new is created each frame. The game pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API (putt, wall tick, bumper, splash, sand, cup and fanfare).
- Course codes are the generator seed in base 36. The daily seed is a hash of the local date.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Ink Duel**: two players on one keyboard paint the floor with trails to claim territory. Not chosen because a two-player-only game is hard to try alone, and a good CPU opponent was too risky for one session.
- **Sum Sprout**: a number puzzle where adjacent tiles that add up to a target merge and grow. Not chosen because it was too close to well-known merge puzzles.
- **Tide Stack**: a physics stacking game on a rocking boat. Not chosen because stable rigid-body stacking without a library was too risky.
- **Echo Steps**: a rhythm game where you repeat a call-and-response melody on four pads. Not chosen because it was too close to the existing Polyrhythm Wheel and Prism Warden.
