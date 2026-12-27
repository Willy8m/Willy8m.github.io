# Fogbeam Harbor

A lighthouse arcade game. Ships drift through the night fog toward a rocky coast. Sweep your beam over the **yellow-lantern merchants** and they turn toward the harbour mouth. Keep the light off the **red-lantern pirates**: left in the dark, they break on the rocks. Light one and it follows your beam into the harbour to raid it.

## How to play

- **Aim the beam:** move the mouse, drag on a touch screen, or hold ← → (A / D).
- **Flare:** Space or the FLARE button. The beam widens and lit ships turn faster for a moment, then it needs 7 seconds to recharge.
- **Pause:** P / Esc or ⏸ · **Mute:** M or 🔊 (remembered) · **Restart:** R.

Each merchant you dock in a row raises the combo (×1 to ×8; a dock scores 10 × combo). A pirate on the rocks is worth 5. A wrecked merchant or a raided harbour costs one of three harbour lights and resets the combo. Ships arrive faster and more often as the night goes on, and pirates join after the first half-minute. Your best score is saved in your browser.

## How it works

- `logic.js` holds the pure rules: a seeded RNG, a pooled fleet of ships, the beam-wedge hit test, a turn-rate-limited lamp, steering toward the harbour while a ship is lit, landing (dock / wreck / raid / sink), scoring, combo and the difficulty curve. It has no DOM, and `node tests/logic.test.mjs` tests it.
- `game.js` draws everything on a canvas: the gradient sea, drifting fog sprites, a beam added with `lighter` compositing, ships drawn first as dim silhouettes and then fully lit, wake trails, pooled particles, floating score text and screen shake. The board is a fixed 720 × 960 world, scaled to any screen. The game pauses when the tab is hidden.
- `audio.js` makes every sound with the Web Audio API: dock chimes that rise with the combo, crunches, a flare whoosh and a foghorn.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Pulse Courier:** a one-button delivery game on a rotating ring road. Rejected because it was too close to existing ring and orbit games.
- **Letter Rain:** a falling-letters word game. Rejected because it needs a large dictionary and plays poorly on a phone keyboard.
- **Gear Train:** drop gears so they mesh into a moving chain. Rejected because the physics risk was too high for one session.
- **Tangle Lines:** a timed untangling puzzle. Rejected because there was too little room for juice.
