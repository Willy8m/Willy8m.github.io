// Run with: node tests/life.test.mjs
import assert from 'node:assert/strict';
import * as L from '../life.js';
import { PATTERNS } from '../patterns.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error(`✗ ${name}\n`, e); process.exitCode = 1; }
}
const worldFrom = (w, h, cells) => { const W = L.createWorld(w, h); for (const [x, y] of cells) L.set(W, x, y, 1); return W; };
const live = (W) => { const out = []; for (let y = 0; y < W.h; y++) for (let x = 0; x < W.w; x++) if (L.get(W, x, y)) out.push([x, y]); return out; };

test('parseRule variants', () => {
  assert.equal(L.ruleToString(L.parseRule('b3/s23')), 'B3/S23');
  assert.equal(L.ruleToString(L.parseRule('23/3')), 'B3/S23');
  assert.equal(L.ruleToString(L.parseRule('S23/B36')), 'B36/S23');
  assert.equal(L.ruleToString(L.parseRule('B2/S')), 'B2/S');
  assert.equal(L.parseRule('B9/S23'), null);
  assert.equal(L.parseRule('hello'), null);
});

test('blinker oscillates with period 2', () => {
  const W = worldFrom(5, 5, [[1, 2], [2, 2], [3, 2]]);
  const a = L.step(W).world;
  assert.deepEqual(live(a), [[2, 1], [2, 2], [2, 3]]);
  const b = L.step(a).world;
  assert.deepEqual(live(b), live(W));
  assert.equal(L.hashWorld(b), L.hashWorld(W));
});

test('block is a still life (0 changes)', () => {
  const W = worldFrom(4, 4, [[1, 1], [2, 1], [1, 2], [2, 2]]);
  const r = L.step(W);
  assert.equal(r.changed, 0);
});

test('glider wraps around a torus back to its start', () => {
  const g = L.parsePattern(PATTERNS.find((p) => p.id === 'glider').rle);
  let W = L.createWorld(8, 8);
  L.stamp(W, g, 0, 0);
  const start = live(W);
  for (let i = 0; i < 32; i++) W = L.step(W, L.CONWAY, true).world; // 8 cells diagonally × 4 gens
  assert.deepEqual(live(W), start);
});

test('edges are dead when wrap is off', () => {
  const W = worldFrom(3, 3, [[0, 0], [1, 0], [2, 0]]);
  const n = L.step(W, L.CONWAY, false).world;
  assert.deepEqual(live(n), [[1, 0], [1, 1]]);
});

test('all built-in patterns parse to non-empty shapes', () => {
  for (const p of PATTERNS) {
    const q = L.parsePattern(p.rle);
    assert.ok(q.cells.length > 0, p.id);
    for (const [x, y] of q.cells) assert.ok(x >= 0 && y >= 0 && x < q.w && y < q.h, p.id);
  }
  assert.equal(L.parsePattern(PATTERNS.find((p) => p.id === 'gun').rle).cells.length, 36);
});

test('RLE header, rule and name', () => {
  const p = L.parsePattern('#N Glider\nx = 3, y = 3, rule = B36/S23\nbo$2bo$3o!');
  assert.equal(p.name, 'Glider');
  assert.equal(p.rule, 'B36/S23');
  assert.equal(p.cells.length, 5);
});

test('plaintext patterns, including ones without dots', () => {
  const vertical = L.parsePattern('O\nO\nO');
  assert.deepEqual([vertical.w, vertical.h], [1, 3]);
  const g = L.parsePattern('!Name: Glider\n.O.\n..O\nOOO');
  assert.equal(g.name, 'Glider');
  assert.deepEqual(g.cells, [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]);
  const block = L.parsePattern('OO\nOO');
  assert.equal(block.cells.length, 4);
  assert.deepEqual([block.w, block.h], [2, 2]);
});

test('toRle round-trips', () => {
  for (const p of PATTERNS) {
    const q = L.parsePattern(p.rle);
    const W = L.createWorld(q.w + 10, q.h + 10);
    L.stamp(W, q, 3, 4, false);
    const back = L.parsePattern(L.toRle(W));
    assert.deepEqual(back.cells.sort(), q.cells.slice().sort(), p.id);
  }
  assert.match(L.toRle(L.createWorld(4, 4)), /x = 0, y = 0/);
});

test('rotatePattern four times is the identity', () => {
  const q = L.parsePattern(PATTERNS.find((p) => p.id === 'lwss').rle);
  let r = q;
  for (let i = 0; i < 4; i++) r = L.rotatePattern(r);
  assert.deepEqual(r.cells, q.cells);
  assert.deepEqual([L.rotatePattern(q).w, L.rotatePattern(q).h], [q.h, q.w]);
});

test('resize keeps content centred', () => {
  const W = worldFrom(4, 4, [[1, 1]]);
  const R = L.resize(W, 8, 6);
  assert.deepEqual(live(R), [[3, 2]]);
});

console.log(`${passed} tests passed${process.exitCode ? ' (with failures)' : ''}`);
