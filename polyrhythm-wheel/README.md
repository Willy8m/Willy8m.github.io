# Polyrhythm Wheel

A playable polyrhythm toy. Stack up to four concentric rings, give each a number of steps, toggle individual beats and press play. A playhead sweeps around the wheel, and each ring clicks at its own pitch. That lets you *see and hear* 3 against 2, 4 against 3, a son clave or a 7 : 5 : 3 tangle.

## How to use

- **Play/pause:** press the ▶ button or <kbd>Space</kbd>.
- **Toggle beats:** click a dot on the wheel, or the numbered chips under each ring (the chips work from the keyboard).
- **Steps:** use the − / + buttons to change how many equal steps a ring splits the cycle into (1–16).
- **Hits (Euclidean spread):** the − / + "hits" control under each ring sets how many beats it plays and spreads them as evenly as possible. For example, 3 hits in 8 steps gives the tresillo and 5 in 16 a bossa-like bell.
- **Rotate / Invert:** ↶ / ↷ shift a ring's pattern one step earlier or later. *Invert* swaps hits and rests.
- **Sounds:** pick a voice per ring: *Click*, *Wood*, *Bell*, *Drum* or *Shaker*. While stopped, choosing one plays a preview.
- **Cycle length:** the slider sets how long one full turn of the wheel takes (1–8 s).
- **Mute / remove / add rings** with the buttons on each ring card (up to 4 rings). Keys <kbd>1</kbd>–<kbd>4</kbd> mute or unmute a ring.
- **Presets:** start from classics like *3 against 2*, *Son clave* or *Bembé bell*.
- **Share:** *Copy link* copies a URL that holds the whole rhythm. Your last rhythm is also saved in this browser.

## How it works

- `logic.js` is pure and DOM-free. It handles ring state, the URL encoding (`cycle~steps.mask-steps.mask…`, with each mask a base-36 bitfield, `_` for muted and an optional `!n` voice index; older links still load), the hit-testing that maps clicks to dots, and `eventsInWindow()`. That function lists every beat that falls inside a time window.
- `app.js` runs a Web Audio look-ahead scheduler. Every 25 ms it asks for the beats in the next 120 ms and schedules short pitched clicks on the audio clock, so timing stays sample-accurate even when the page stutters. The canvas reads the same clock to place the playhead and flash dots as they sound.
- `euclid(k, n)` places hit *i* wherever `(i·k) mod n < k`, a Bresenham-style even spread that always starts on the downbeat. `rotatePattern()` shifts it around the ring.
- Every edit (beats, steps, mute, sound, tempo) and pause flushes clicks already queued for the future and re-plans the look-ahead window from now. Changes are heard immediately, dragging the tempo slider no longer causes doubled "flam" clicks, and nothing rings out after you press pause.
- The scheduler never schedules beats in the past after a stall, so there are no click bursts. While the tab is hidden it looks further ahead (1.6 s), so throttled background timers don't cause audio gaps.
- Changing the cycle length while playing rescales the clock origin so the playhead never jumps.
- Tests: `node tests/logic.test.mjs`.

No build step, no dependencies, no tracking. The app is plain HTML/CSS/JS.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Light-path tile puzzle**: rotate tiles to route a beam to targets. Fun, but making good levels is time-consuming and risky.
- **Flow-field poster maker**: generative art with export. Lovely, but a well-worn genre.
- **Morse code trainer**: a useful learning aid, but narrower appeal and less visual delight.
- **Contrast-checked palette builder**: a practical utility, but many polished tools already exist.
