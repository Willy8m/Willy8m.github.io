# Petal Barrage

An arcade garden-defence game. Blight spores drift down out of the night sky toward your five flower beds. Tap anywhere to burst a bloom: every spore caught in it pops into a smaller bloom of its own, so one well-placed tap can set off a long chain reaction.

## How to play
- **Tap / click** the sky to burst a bloom. Each bloom costs 1 sap, and sap refills slowly (10 max).
- Spores caught in a bloom pop, score points and burst into **chain blooms**. Deeper chains score more, and chains of 3 or more give back sap.
- A spore that lands on a flower bed costs it a petal. Each bed takes 3 hits before it withers, and when every bed has withered the game is over.
- **Golden moths** (from wave 2) refill your sap. **Orange splitters** (from wave 3) break into three spores partway down.
- After each wave, every surviving petal earns a bonus, your weakest bed regrows a petal, and every third wave brings one withered bed back.
- Keyboard: arrows/WASD move a reticle, Space/Enter blooms, P/Esc pauses, R restarts, M mutes.

Your best score and the sound setting are saved in localStorage.

## How it works
- `js/logic.js` has all the rules with no DOM code: wave difficulty, the bloom radius curve, spore movement and splitting, collisions, chain scoring, bed damage and healing. Spores and blooms live in fixed pools, and events go into typed arrays, so nothing is allocated each frame.
- `js/main.js` draws everything with code on a canvas. The sky is pre-rendered once per resize. The game also handles particles, floating text, screen shake, input, the overlays, and pausing when the tab is hidden.
- `js/audio.js` makes all the sound effects with the Web Audio API. Pop pitches climb a pentatonic scale as a chain grows.
- Tests: `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Cairn Keeper**: stack procedurally shaped stones into a tower in rising wind. Rejected because convincing rigid-body stacking is too risky without a physics library.
- **Letter Lift**: a falling-letters word game. Rejected because it needs a large dictionary download.
- **Lighthouse Keeper**: sweep a beam to guide boats past rocks. Rejected because the boat steering AI is fiddly to make feel fair.
- **Ember Courier**: carry a dwindling flame between lanterns on a windy night. Too close to the existing light-and-fuel games.
