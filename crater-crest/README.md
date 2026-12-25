# Crater Crest

A bite-sized, turn-based artillery duel on crumbling dusk hills. Two little dome bunkers take turns lobbing glowing shells over a ridge. Read the wind, set your angle and power, and blast your rival, or the ground under them, down to zero.

## How to play
- **Solo ladder**: beat CPU rivals one stage after another. Each one aims sharper, learns from its misses faster and brings stronger wind. One loss ends the run, and your best score is saved.
- **2 players**: hotseat on one device. The first to win 2 rounds takes the match.
- **Touch / mouse**: drag anywhere and pull back like a slingshot, then release to fire. A short drag cancels the shot.
- **Keyboard**: <kbd>←</kbd>/<kbd>→</kbd> angle, <kbd>↑</kbd>/<kbd>↓</kbd> power (hold <kbd>Shift</kbd> for fine aim), <kbd>Space</kbd> fire, <kbd>Q</kbd> switch to a cluster shell (2 per duel). It splits in three at the top of its arc.
- <kbd>P</kbd>/<kbd>Esc</kbd> pause · <kbd>R</kbd> restart · <kbd>M</kbd> mute (remembered between visits).

Every blast carves a crater. Undercut your rival and they tumble in and take fall damage. The dotted preview shows only the start of the arc and ignores the wind, so reading the drifting motes and the wind arrow is up to you. A cross marks where your last shot landed.

## How it works
- `logic.js` holds the pure rules with no DOM. It covers seeded terrain generation from a heightmap of sine waves, crater carving, shell physics with gravity and wind, cluster splitting at the apex, blast damage with falloff, falling into craters, ladder difficulty and scoring. The CPU searches angle and power by simulating shots, then adds aim noise that shrinks with stage and with every shot it has already taken in the duel.
- `game.js` handles the canvas rendering, input and turn flow. Shells step at a fixed 120 Hz. Particles come from a fixed typed-array pool, so nothing is allocated per frame. It also adds screen shake, flashes, squash and stretch, slow motion on the killing blow, and a pause when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API.
- `tests/logic.test.mjs` covers the rules and runs CPU-vs-CPU duels to check that every duel ends and that sharper rivals win more. Run it with `node tests/logic.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered
- **Wordwell**: a word game where you grow words from falling letters. It needs a sizeable dictionary, which is risky to ship cleanly.
- **Tidepool Stack**: a physics stacking game with wobbling shells. Making the stacking physics feel good was too risky for one session.
- **Hex Claim**: a short strategy game about territory capture against a CPU. Building a fair AI was too risky.
- **Lantern Ascent**: steer a paper lantern up with heat bursts. Letterwing and Cloudkeeper already cover that feel.
