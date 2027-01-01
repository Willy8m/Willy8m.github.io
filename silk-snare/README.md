# Silk Snare

An arcade web-spinning game. Drag silk threads between the twig knots of a branch frame to snare the bugs flying past, chain quick catches for combo multipliers and keep your spider fed — while wasps slice through your web.

## How to play
- **Drag** from one knot (or any existing thread) to another to spin a thread. Longer threads cost more silk; silk regrows over time.
- Bugs that fly into a thread get stuck and score points: gnat 10, moth 20, beetle 30 (heavy — wears threads out twice as fast), firefly 50 (refills silk).
- Catches within 1.6 s of each other build a combo, up to ×8.
- **Wasps** cut any thread they touch. Threads also wear out after three catches and fade with age.
- The food bar drains all the time. Let it empty and the game is over. Every 20 seconds the level rises: more, faster bugs and a hungrier spider.
- Keyboard: arrows/WASD move the cursor, Space/Enter starts and ends a thread, Esc cancels, P pauses, R restarts, M mutes.

## How it works
- `logic.js` is pure game logic with no DOM: seeded level generation, thread placement and silk cost, segment-crossing collisions, combos, hunger and difficulty. Bugs, threads and events live in fixed-size pools, so the game loop allocates nothing per frame.
- `game.js` draws everything on a canvas (the background is pre-rendered once per resize), handles pointer, touch and keyboard input, and makes every sound with the Web Audio API. A thread's pluck pitch depends on its length.
- The best score and mute setting are saved in localStorage. The game pauses when the tab is hidden.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Tide Letters**: a word game where letters wash up on a beach and recede. Rejected because it needs a word list too big to bundle well.
- **Pendulum Post**: swing a mail sack on a rope to hit moving mailboxes. Too close to existing one-button swing games in the gallery.
- **Gearbox Duel**: a local 2-player game about turning interlocking gears. The gallery already has several one-keyboard duels.
- **Prism Path**: a laser-mirror rotation puzzle. Very close to Rootbound's tile-turning puzzle.
