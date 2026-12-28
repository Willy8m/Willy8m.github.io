// Run with: node tests/color.test.mjs
import assert from 'node:assert/strict';
import { apca, apcaUse, buildReport, parseColor, normalizeHex, contrast, rating, formatRatio, extractColors, suggestFix, hslToRgb, rgbToHsl, toHex } from '../color.js';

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
// 4-digit hex and percentage / decimal rgb()
assert.equal(normalizeHex('#f00a'), '#ff0000');
assert.equal(normalizeHex('rgb(100% 0% 50%)'), '#ff0080');
assert.equal(normalizeHex('rgb(37.4, 99, 235)'), '#2563eb');
assert.deepEqual(extractColors('x: #0f08; y: #abc'), ['#00ff00', '#aabbcc']);
assert.equal(rating(3.2).short, 'Large');

// APCA 0.0.98G-4g reference values
assert.equal(apca('#000', '#fff').toFixed(1), '106.0');
assert.equal(apca('#fff', '#000').toFixed(1), '-107.9');
assert.equal(apca('#888', '#fff').toFixed(1), '63.1');
assert.equal(apca('#fff', '#888').toFixed(1), '-68.5');
assert.equal(apca('#777', '#777'), 0);
assert.match(apcaUse(-95), /Preferred/);

// report
const rep = buildReport(['#000000', '#ffffff', '#777777'], 'aa');
assert.ok(rep.includes('Pairs passing AA (4)'));
assert.ok(!rep.includes('4.47'));
assert.ok(buildReport(['#000000', '#ffffff'], 'all').includes('21.00:1'));
assert.ok(buildReport(['#777777', '#888888'], 'aaa').includes('No pairs match'));

console.log('all color tests passed');

// vision simulation
import { simulate, VISION_TYPES } from '../color.js';
assert.equal(simulate('#2563eb', 'normal'), '#2563eb');
for (const t of VISION_TYPES) {
  assert.equal(simulate('#000000', t), '#000000', t + ' keeps black');
  assert.equal(simulate('#ffffff', t), '#ffffff', t + ' keeps white');
}
const gray = simulate('#e11d48', 'achromatopsia');
assert.ok(gray[1] + gray[2] === gray[3] + gray[4] && gray[3] + gray[4] === gray[5] + gray[6], 'achromatopsia is gray');
assert.ok(Math.abs(contrast(gray, '#ffffff') - contrast('#e11d48', '#ffffff')) < 0.05, 'gray keeps luminance');
// red vs green become near-indistinguishable for deuteranopes
const rg = contrast(simulate('#d32f2f', 'deuteranopia'), simulate('#388e3c', 'deuteranopia'));
assert.ok(rg < 1.6, 'red/green collapse for deutan: ' + rg);
assert.equal(simulate('nope', 'protanopia'), null);
console.log('vision tests passed');
