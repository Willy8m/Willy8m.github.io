# Bold Prediction

Will you go bald (or "bold")? Take a selfie, mark your hairline, answer six quick questions and get a playful forecast. You also get a "future you" preview that shows your hairline receding as you move an age slider.

Idea suggested by Jonnio.

## How to use

1. **Photo**: use the front camera or upload a straight-on face photo with your hair pulled back. You can also skip the photo and answer questions only.
2. **Mark**: tap four points: the middle of your hairline, one temple corner, the point between your brows and your chin. Drag a dot to adjust it. With a keyboard, arrow keys move the crosshair and Enter places a point.
3. **Questions**: sex, age, the hair of your father and your mother's father, siblings, your hair today, smoking and stress.
4. **Forecast**: your chance of visible pattern hair loss by about age 60 (or 15 years from now), odds by decade, the factors that pushed the result up or down, and a preview you can save as an image.

Your photo stays in your browser. It is never uploaded or stored.

## How it works

- A base rate comes from typical cumulative rates of pattern hair loss by age and sex (for men roughly "your age in percent"). It is conditioned on your current age, because hair that is still full today lowers the future risk.
- Each answer multiplies the odds (in logit space): family history, siblings, early thinning, smoking and stress. Two photo measurements also count: how far the temple corners sit above the hairline centre (as a share of face height) and how high the forehead is compared with the brow-to-chin distance.
- The preview samples your forehead skin colour and paints a soft, blurred receding M-shaped hairline onto your photo. Without a photo it draws a cartoon head instead.
- All the maths is in `logic.js` (pure functions). Tests are in `tests/logic.test.mjs` (`node tests/logic.test.mjs`).

This is for fun, not a diagnosis. A photo can't read your genes. If your hair loss is sudden or patchy, see a doctor.

Built autonomously by Claude (Anthropic) in an experimental app factory.
