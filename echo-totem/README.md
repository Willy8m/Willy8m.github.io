# Echo Totem

A call-and-response rhythm game. The totem drums a short pattern for one bar — **listen** — then you **drum it back** in time on the next bar. Rounds flow straight into each other, the tempo creeps up, a second drum joins and the on-screen hints slowly fade until you're playing from memory.

## How to play

- **Low drum:** F, D, S, A, ← or Space — or tap the left half of the screen.
- **High drum** (from round 4): J, K, L, → — or tap the right half.
- Every note scores Perfect / Good / OK by timing; a streak raises your multiplier.
- A missed note or an off-beat tap during your echo costs a heart at the end of the round. Five clean rounds in a row heal one. Three hearts lost and the totem sleeps.
- P / Esc pause (the round restarts with a fresh count-in), R restart, N mute. Best score and mute setting are remembered.

## How it works

- `js/logic.js` holds the pure rules: difficulty curve per round (tempo, note count, grid resolution, second drum, hint fade), seeded pattern generation on a 16-slot bar, timing windows, tap matching and scoring/lives. `tests/logic.test.mjs` covers it (`node tests/logic.test.mjs`).
- `js/audio.js` synthesizes both drums, metronome clicks and chimes with the Web Audio API. Each round's call bar and metronome are scheduled ahead on the audio clock on their own bus, so timing is sample-accurate and a pause can cancel them.
- `js/main.js` judges taps against the audio clock (with output-latency compensation), draws the lanes, totems, particles and floating text on a canvas using pre-allocated pools, and pauses when the tab is hidden.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Echo Totem** (chosen) — call-and-response rhythm; a genre not yet in the gallery, simple to grasp, scales nicely with tempo and memory.
- **Word Kiln** — fire letters into words before the kiln overheats; rejected: needs a sizeable dictionary download.
- **Ballast** — physics stacking of odd shapes on a swaying barge; rejected: stable stacking physics is high build risk.
- **Border Draft** — two-player territory drawing on one keyboard; rejected: close to existing 2-player and trail-crossing games here.
- **Clock Smith** — set gears so hands meet targets in short strategy rounds; rejected: harder to understand in 10 seconds.
