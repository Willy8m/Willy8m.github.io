# Spore Hop

A bouncy arcade climb through a glowing mushroom forest. Your little sprout bounces on its own — steer it from cap to cap, slam down for super bounces, stomp thistle wasps, sip dew drops, and stay above the spore fog that keeps rising beneath you.

## How to play
- **Steer:** ← / → (or A / D). The forest wraps around: leave one side, appear on the other.
- **Slam:** ↓, S or Space while in the air — you dive straight down and the next cap fires you 32% higher. Once per jump.
- **Caps:** amber caps are solid, teal ones drift sideways, pink puffballs launch you ×1.5, grey rotten caps break under you.
- **Wasps:** land on them from above (or slam into them) for +50; touch them any other way and you're done.
- **Dew:** +25 each. Height gives 1 point per metre.
- **Touch:** hold the left or right part of the screen to steer; tap the middle or swipe down to slam.
- **P / Esc** pause, **R** restart, **M** mute. The game pauses itself when the tab is hidden.

Your best score and mute setting are saved in localStorage.

## How it works
- `logic.js` is the pure game: a seeded generator lays out a reachable "path" of caps (every gap is below the maximum jump height, sideways shift is limited), plus decoy rotten caps, dew and wasps that get denser with height. Physics runs at a fixed 120 Hz step; landing is a swept check of the sprout's feet crossing a cap top while falling. The fog rises faster the higher you get and never trails you by more than 76 m.
- Entities, particles and events live in preallocated pools, so the hot loop doesn't allocate.
- `game.js` draws everything on a canvas (caps, parallax giant mushrooms, stars, fog) with squash and stretch, particles, screen shake and Web Audio sound effects.
- Tests: `node tests/logic.test.mjs` (determinism, reachability, bounces, slams, wasps, dew, fog, wrap and a bot that climbs the generated path).

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Tidewright** — dig channels in sand to steer a rising tide into moats; fun, but fluid simulation was risky for a phone frame budget.
- **Mirror Duel** — two players on one keyboard trading laser mirrors; too close to existing ricochet and duel games here.
- **Kiln Clock** — a one-button pottery timing game; overlaps with the many timing games already in the gallery.
- **Hive Words** — a hex word-building game; needs a sizeable dictionary to be fair offline.
