# Prism Warden

A fast reflex game. A four-colour prism ring guards a glowing core, and pulses glide in along four spokes. Spin the ring so every pulse meets the segment of its own colour. Three mismatches and the prism shatters.

## How to play

- **Turn the ring:** `←` / `→` (or `A` / `D`, `Z` / `X`). On a phone, tap the left or right half of the screen.
- **Pause:** `P`, `Space`, `Esc` or the pause button. **Restart:** `R`. **Mute:** `M` or the speaker button (remembered).
- Matching pulses score 10 × your combo multiplier, which goes up every 5 catches in a row (up to ×8).
- White **sparks** fit any colour, give bonus points and heal a lost life.
- Every 12 catches the level goes up: pulses get faster and come more often.
- Each colour also has its own shape (circle, triangle, square, diamond), so you can play without telling the colours apart.
- Your best score is saved in your browser.

## How it works

- `js/logic.js` holds the pure game rules: ring rotation, a seeded spawner, the difficulty curve, hit resolution, scoring and lives. It has no DOM code and allocates nothing per frame: pulses and events come from fixed pools.
- **Fair spawns:** every pulse gets a planned arrival time. The spawner works out how many ring turns the next pulse needs compared with the previous one, and pushes its launch back until there is a minimum gap for that many turns. Any pattern can be cleared with good reflexes.
- `js/main.js` draws everything on a canvas: the ring, pulses with trails, pooled particles, shockwaves, screen shake and the ring squashing on each hit. It also handles input, pausing when the tab is hidden, and the best score.
- `js/audio.js` makes every sound with the Web Audio API. Each colour plays its own pentatonic note, and the pitch rises with your combo.
- Tests: `node tests/logic.test.mjs`. Among other things, a simulated perfect player with limited turning speed plays 20 seeds, to check that the spawner stays fair.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Tidepool Sort**: slide coloured water between tide pools before the tide turns (puzzle). Rejected because it needs a level solver to guarantee every puzzle can be solved.
- **Duel Kites**: a local 2-player kite-cutting game on one keyboard. Rejected because it can't be played well on a phone.
- **Number Forge**: merge falling digits into exact target sums. Rejected because it is too close to well-known merge games.
- **Bounce Architect**: place springs so a ball reaches the goal (physics). Rejected because a physics puzzle editor is risky to finish in one session.
