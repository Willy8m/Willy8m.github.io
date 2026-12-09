// Run with: node tests/color.test.mjs
import assert from 'node:assert/strict';
import { parseColor, normalizeHex, contrast, rating, formatRatio, extractColors, suggestFix, hslToRgb, rgbToHsl, toHex } from '../color.js';

assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255 });
assert.deepEqual(parseColor('2563EB'), { r: 37, g: 99, b: 235 });
assert.deepEqual(parseColor('rgb(17 24 39)'), { r: 17, g: 24, b: 39 });
assert.equal(normalizeHex('hsl(0, 100%, 50%)'), '#ff0000');
assert.equal(parseColor('#ggg'), null);
assert.equal(parseColor('rgb(300,0,0)'), null);

assert.equal(contrast('#000', '#fff').toFixed(2), '21.00');
assert.equal(contrast('#fff', '#fff'), 1);
assert.equal(formatRatio(contrast('#777777', '#ffffff')), '4.47');
assert.equal(rating(4.47).level, 'AA18');
assert.equal(rating(4.5).level, 'AA');
assert.equal(rating(7.1).level, 'AAA');
assert.equal(rating(2).level, 'FAIL');

assert.deepEqual(extractColors('--a: #2563eb; --b:#FFF; color: rgb(0,0,0); x: #2563eb'), ['#2563eb', '#ffffff', '#000000']);

for (const hex of ['#2563eb', '#f59e0b', '#64748b', '#e11d48', '#123456']) {
  assert.equal(toHex(hslToRgb(rgbToHsl(parseColor(hex)))), hex, 'hsl roundtrip ' + hex);
}

for (const [fg, bg] of [['#f59e0b', '#f8fafc'], ['#64748b', '#111827'], ['#2563eb', '#111827'], ['#e11d48', '#2563eb']]) {
  for (const t of [4.5, 7]) {
    const s = suggestFix(fg, bg, t);
    if (s) assert.ok(contrast(s.hex, bg) >= t, `${fg} on ${bg} fix ${s.hex} reaches ${t}`);
  }
}
assert.ok(suggestFix('#f59e0b', '#f8fafc', 4.5));
console.log('all color tests passed');
