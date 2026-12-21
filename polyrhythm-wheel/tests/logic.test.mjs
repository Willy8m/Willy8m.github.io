import assert from 'node:assert/strict';
import * as L from '../logic.js';

assert.equal(L.gcd(12, 8), 4);
assert.equal(L.lcm(3, 4), 12);
assert.equal(L.combinedGrid([L.makeRing(3), L.makeRing(2), L.makeRing(5)]), 30);

const r = L.makeRing(4, [1, 0, 1, 0]);
assert.deepEqual(r.pattern, [true, false, true, false]);
assert.equal(L.makeRing(99).steps, 16);
assert.equal(L.makeRing(0).steps, 1);
assert.deepEqual(L.resizeRing(r, 6).pattern, [true, false, true, false, true, true]);
assert.deepEqual(L.resizeRing(r, 2).pattern, [true, false]);

// events: 3:2 over a 1s cycle, window covering one full cycle
const rings = [L.makeRing(3), L.makeRing(2)];
let ev = L.eventsInWindow(rings, 10, 1, 10, 11);
assert.equal(ev.length, 5);
assert.equal(ev[0].t, 10);
assert.ok(Math.abs(ev[1].t - 10) < 1e-9 && ev[1].ring === 1);
// window spanning a cycle boundary
ev = L.eventsInWindow(rings, 10, 1, 10.9, 11.1);
assert.equal(ev.length, 2);
assert.ok(ev.every((e) => e.step === 0));
// muted ring yields nothing
rings[1].muted = true;
assert.equal(L.eventsInWindow(rings, 0, 1, 0, 1).length, 3);
// windows tiling = no duplicates
rings[1].muted = false;
let total = 0;
for (let i = 0; i < 160; i++) total += L.eventsInWindow(rings, 0, 2, i * 0.025, (i + 1) * 0.025).length;
assert.equal(total, 10);

// encode/decode round trip
const st = { cycle: 2.5, rings: [L.makeRing(16, [1, 0, 0, 1]), L.makeRing(3)] };
st.rings[1].muted = true;
const code = L.encode(st);
const back = L.decode(code);
assert.equal(back.cycle, 2.5);
assert.deepEqual(back.rings, st.rings);
assert.equal(L.decode('garbage'), null);
assert.equal(L.decode('2~99.1'), null);
assert.equal(L.decode('2~3.7-3.7-3.7-3.7-3.7'), null);
for (const p of L.PRESETS) assert.ok(L.decode(p.code), p.name);
// son clave = 3-2 clave pattern
assert.deepEqual(
  L.decode(L.PRESETS.find((p) => p.name.startsWith('Son clave')).code).rings[0].pattern.map((b, i) => (b ? i : -1)).filter((i) => i >= 0),
  [0, 3, 6, 10, 12]
);

// hit test
const hit = L.hitTest([L.makeRing(4)], 0, -L.ringRadius(0, 1));
assert.deepEqual(hit, { ring: 0, step: 0 });
assert.equal(L.hitTest([L.makeRing(4)], 0, 0), null);

console.log('all logic tests passed');

// euclid + rotate
const idx = (p) => p.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
assert.deepEqual(idx(L.euclid(3, 8)), [0, 3, 6]);
assert.deepEqual(idx(L.euclid(4, 16)), [0, 4, 8, 12]);
assert.equal(L.euclid(5, 16).filter(Boolean).length, 5);
assert.equal(L.euclid(0, 5).filter(Boolean).length, 0);
assert.equal(L.euclid(9, 5).filter(Boolean).length, 5);
assert.deepEqual(L.rotatePattern([true, false, false, false], 1), [false, true, false, false]);
assert.deepEqual(L.rotatePattern([true, false, false, false], -1), [false, false, false, true]);
assert.deepEqual(L.rotatePattern([true, true, false], 3), [true, true, false]);
assert.equal(L.hitCount(L.makeRing(4, [1, 0, 1, 1])), 3);
console.log('euclid/rotate tests passed');

// voices: stored in the code, old codes still decode to voice 0
const vs = { cycle: 2, rings: [L.makeRing(4), L.makeRing(3)] };
vs.rings[0].voice = 3; vs.rings[1].muted = true; vs.rings[1].voice = 4;
const vcode = L.encode(vs);
assert.match(vcode, /^2~4\.f!3-3\.7_!4$/);
assert.deepEqual(L.decode(vcode).rings, vs.rings);
assert.equal(L.decode('2~3.7-2.3').rings[1].voice, 0);
assert.equal(L.decode('2~3.7!9').rings[0].voice, 0);
assert.equal(L.decode('2~3.7!x'), null);
assert.equal(L.decode(L.PRESETS.find((p) => p.name === 'Bembé bell').code).rings[0].voice, 2);
console.log('voice tests passed');
