# Contrast Grid

Paste a color palette and see the WCAG contrast ratio of **every** text/background pair at once, as a grid of swatches. Click any pair to preview it with real text and get the closest accessible fix.

## How to use

1. Open the page. A sample palette is already loaded.
2. Edit colors with the swatch picker or by typing hex values. Use **+ Add color** or paste any text (CSS variables, JSON, a design-token file) into the import box. Every hex (3, 4, 6 or 8 digits), `rgb()` (including percentages) and `hsl()` value in it is picked up.
3. Read the grid. Rows are text colors and columns are backgrounds. Each cell shows the ratio and a badge: **AAA** (≥7:1), **AA** (≥4.5:1), **AA Large** (≥3:1, only for large text or UI parts), or **Fail**.
4. Filter to AA+ or AAA pairs to see which combinations you can safely use.
5. Click a cell for the detail view, which shows a live preview, a pass/fail checklist, **Swap** and suggested fixes. Each fix gives a new text or background color that meets AA/AAA, with **Apply** and **Copy** buttons.
6. **Copy report** (under the grid) copies the pairs that match the current filter, best first, as a Markdown table with ratio, WCAG level and APCA Lc. It's ready to paste into a design doc or issue.
7. The detail view also shows the **APCA Lc** value (the perceptual contrast proposed for WCAG 3) and a plain-language hint about what it is good for.
8. **Simulate** (next to the filters) redraws the grid and the preview as seen with protanopia, deuteranopia, tritanopia or achromatopsia. The detail view then also shows the simulated colors and their ratio, and warns when a pair that passes for most people gets much weaker for those readers. The badges keep scoring the real colors, because that's what WCAG checks. Your choice is remembered.
9. **Copy link** gives you a URL with the palette encoded in it. The palette is also saved in localStorage.

Keyboard: every control is reachable with Tab, the arrow keys move between grid cells, and focus stays on the cell you open with Enter or Space.

## How it works

- `color.js` holds the pure logic. It parses colors and computes WCAG 2.x relative luminance (sRGB linearisation, then a 0.2126/0.7152/0.0722 weighted sum) and the contrast ratio `(L1 + 0.05) / (L2 + 0.05)`. Ratios are shown truncated, not rounded, so 4.499 never shows up as a passing "4.50".
- Fixes keep the color's HSL hue and saturation. A binary search on lightness, both lighter and darker, finds the smallest change that reaches the target ratio, and the closer of the two results is suggested.
- APCA Lc uses the public 0.0.98G-4g constants (soft black clamp, then separate exponents for dark-on-light and light-on-dark). It's shown for information only. Pass/fail still follows WCAG 2.x.
- Vision simulation converts each color to linear RGB and applies a 3×3 matrix: Viénot, Brettel & Mollon (1999) for protanopia/deuteranopia, Machado et al. (2009) for tritanopia, and plain luminance for achromatopsia. Then it converts back to sRGB.
- `app.js` renders the palette, the grid and the detail panel with plain DOM code. No build step and no dependencies.
- Tests: `node tests/color.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.

## Ideas considered

- **Mirror-beam puzzle**: a grid game where you bend light beams with mirrors. Rejected because generating levels that are always solvable was too risky for one session.
- **Double-pendulum chaos visualizer**: rejected because it overlaps the motion/visual feel of the existing Polyrhythm Wheel.
- **Flow-field poster maker**: generative art. Pretty, but less useful than a tool people come back to.
- **Habit streak tracker**: useful but generic, with little room to stand out.
