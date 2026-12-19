# Lumen Lasso

An original one-screen arcade game. You are a firefly that never stops flying. Your glowing trail fades behind you, and whenever you **cross your own trail**, the loop closes and catches everything inside it.

## How to play
- **Steer:** arrow keys or WASD, the mouse (the firefly follows the cursor), or drag a finger on a touch screen.
- **Motes** (mint) give light and points. Catching several in one loop scores much more: points grow with the square of the number caught.
- **Suns** (gold) appear now and then and refill a lot of light.
- **Thorns** (pink) snap your trail when they touch it and cost a heart when they hit you. If you lasso one, it pops for a bonus.
- Your light drains all the time. The run ends when it runs out or you lose all 3 hearts. More thorns appear and everything speeds up over time.
- **Upgrades:** every point you score is added to a bank. On the game-over screen you can spend the bank on permanent upgrades: Long Glow (longer trail), Slow Burn (slower light drain), Rich Motes (more light per mote), Golden Loops (+10% points), Hardened Shell (longer invulnerability after a sting) and Spare Heart (an extra starting heart). Each has a few levels that get pricier.
- **Daily glow:** press *Daily glow* on the title screen (or **Y**). Everyone gets the same seeded night for the calendar day, played with no upgrades so it is a fair test of skill. Your best score and number of tries today are saved; points still go to your bank.
- **P / Esc** pause · **R** restart · **M** mute. The game pauses when the tab is hidden. Your best score, point bank, upgrades and the mute setting and today's daily record are saved in localStorage.

## How it works
- `logic.js` holds the pure game rules with no DOM: a fixed-size trail buffer that checks each new segment against older ones for self-crossings, an even-odd point-in-polygon test for captures, the scoring, difficulty and spawning, all driven by a seeded PRNG. It also defines the upgrade catalogue, prices, save sanitising and `modsFromLevels`, which turns upgrade levels into per-run modifiers passed to `createGame`. `dayKey`/`dailySeed` turn the local date into a stable FNV-1a seed for the daily challenge. The hot loop allocates nothing: it uses typed arrays and pooled entities and events.
- `main.js` draws everything on a canvas: a background cached once, glows pre-rendered as gradient sprites, a pooled particle system, screen shake, squash on capture and fading flashes over each closed loop. Each frame runs the logic in fixed 1/60 s sub-steps.
- `audio.js` makes every sound with the Web Audio API: pentatonic plucks for captures, filtered noise for stings.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Tide Duel**: a 2-player tug-of-war on one keyboard, pushing waves at each other. Rejected because it is hard to balance and only half playable on phones.
- **Prime Lanes**: a lane-runner where you dodge composite numbers. Rejected because it felt too much like a quiz.
- **Kiln**: a physics stacking game about cooling pottery blocks. Rejected because tuning the physics was too risky for one session.
- **Echo Steps**: a rhythm game where you repeat a growing melody on a radial pad. Rejected because a memory game gets old quickly.
