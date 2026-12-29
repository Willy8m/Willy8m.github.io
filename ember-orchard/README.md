# Ember Orchard

An original roguelite-lite arena survival game. Frost creatures creep into a night orchard; you are a small ember spirit that fires at the nearest foe on its own. Move to stay alive, gather the sap the melted creatures leave behind, and choose one of three boons each time you level up. Runs last a few minutes, and your best score is saved on your device.

## How to play
- **Move:** WASD or the arrow keys, or drag anywhere on the screen (a floating stick appears under your finger).
- **Fire:** you fire on your own at the closest creature in range.
- **Sap:** green drops fill the level bar. At each level, pick a boon with a click, a tap or the keys 1–3.
- **Pause:** P or Esc, or the ❚❚ button. Press R on the pause or game-over screen to restart. M turns the sound on or off, and the choice is remembered.
- The game pauses on its own when you switch tabs.

Foes: **mites** walk toward you, **darters** rush at you in fast bursts, **clusters** split into three mites when they melt, and armoured **beetles** take many hits. More of them arrive over time, and they get tougher and faster. Every 40 seconds a ring of them closes in around you.

Boons: Quick Kindling, Twin Sparks, Searing Core (embers go through foes), Hot Coals, Light Step, Sap Lure, Heartwood, Lantern Moth (a flame that circles you), Ember Bloom (a ring of fire every few seconds) and Long Flame.

## How it works
- `logic.js` holds all the rules and has no DOM code: spawning, steering, separation, auto-aim with lead, piercing embers, orbit and nova damage, sap magnetism, levelling and boon picks. Every entity lives in a fixed pool, so a step creates no new objects. A step writes events (shoot, hit, kill, level…) into a reused buffer, and the renderer turns them into particles, shock rings, screen shake, hit-stop and sound.
- `main.js` draws everything with code on a canvas: glow sprites made once at start-up, culled scenery, and particles stored in typed arrays. It also handles input, the HUD and the screens.
- `audio.js` builds every sound effect with the Web Audio API.
- Tests: `node tests/logic.test.mjs`

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Word kiln:** fire letter tiles into words before they cool. Rejected because a good word list is a large download.
- **Tidepool shuffle:** a sliding puzzle about herding crabs into rock pools. Too close to the existing sliding and herding games.
- **Stack the stars:** a one-button game where you drop constellation pieces. Too close to Loom Rise.
- **Two-player lantern tag:** a tag game for two players on one keyboard. There are already several duels for two players on one keyboard.
