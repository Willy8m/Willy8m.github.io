// Run with: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok -', name); }

test('rng is deterministic', () => {
  const a = L.makeRng(9), b = L.makeRng(9);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('rotation: four turns is identity, canonical ignores rotation', () => {
  const L4 = [[0, 0], [0, 1], [0, 2], [1, 2]];
  assert.equal(L.keyOf(L.rotateTimes(L4, 4)), L.keyOf(L4));
  assert.notEqual(L.keyOf(L.rotateCW(L4)), L.keyOf(L4));
  assert.ok(L.sameShape(L4, L.rotateTimes(L4, 3)));
  const J4 = [[1, 0], [1, 1], [1, 2], [0, 2]]; // mirror image
  assert.ok(!L.sameShape(L4, J4));
});

test('polyominoes are connected, right size, within bounds', () => {
  const rng = L.makeRng(1);
  for (let i = 0; i < 400; i++) {
    const size = 3 + (i % 4);
    const c = L.generatePolyomino(rng, size);
    assert.equal(c.length, size);
    assert.equal(new Set(c.map(String)).size, size);
    const b = L.bounds(c);
    assert.ok(b.w <= 4 && b.h <= 4);
    // connectivity via flood fill
    const set = new Set(c.map(([x, y]) => x + ',' + y));
    const stack = [c[0]], seen = new Set([c[0].join(',')]);
    while (stack.length) {
      const [x, y] = stack.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = (x + dx) + ',' + (y + dy);
        if (set.has(k) && !seen.has(k)) { seen.add(k); stack.push([x + dx, y + dy]); }
      }
    }
    assert.equal(seen.size, size);
  }
});

test('moves stay inside the frame', () => {
  const p = { cells: [[0, 0], [1, 0]], x: 0, y: 0 };
  assert.equal(L.movePiece(p, -1, 0), null);
  assert.deepEqual(L.movePiece(p, 1, 1), { cells: p.cells, x: 1, y: 1 });
  assert.equal(L.movePiece({ ...p, x: L.COLS - 2 }, 1, 0), null);
});

test('rotation kicks back inside the frame', () => {
  const p = { cells: [[0, 0], [0, 1], [0, 2], [0, 3]], x: L.COLS - 1, y: 0 };
  const r = L.rotatePiece(p);
  assert.ok(L.inBounds(r.cells, r.x, r.y));
  assert.equal(L.bounds(r.cells).w, 4);
});

test('every gate is solvable and decoys never match', () => {
  for (let seed = 1; seed < 60; seed++) {
    const rng = L.makeRng(seed);
    for (let level = 0; level < 30; level++) {
      const g = L.generateGate(rng, level);
      const real = g.holes.filter(h => h.real);
      assert.equal(real.length, 1);
      for (const h of g.holes) assert.ok(L.inBounds(h.cells, h.x, h.y));
      for (const h of g.holes) if (!h.real) assert.ok(!L.sameShape(h.cells, real[0].cells));
      assert.ok(L.inBounds(g.piece.cells, g.piece.x, g.piece.y));
      assert.equal(L.checkFit(g.piece, g), -1, 'never starts aligned');
      // Search: some rotation + position fits the real hole.
      let found = false;
      let c = g.piece.cells;
      for (let r = 0; r < 4 && !found; r++, c = L.rotateCW(c)) {
        for (let y = 0; y < L.ROWS && !found; y++) for (let x = 0; x < L.COLS && !found; x++) {
          if (!L.inBounds(c, x, y)) continue;
          const i = L.checkFit({ cells: c, x, y }, g);
          if (i >= 0) { assert.ok(g.holes[i].real); found = true; }
        }
      }
      assert.ok(found, `seed ${seed} level ${level} solvable`);
    }
  }
});

test('holes never overlap', () => {
  const rng = L.makeRng(77);
  for (let i = 0; i < 300; i++) {
    const g = L.generateGate(rng, 20);
    const seen = new Set();
    for (const h of g.holes) for (const [x, y] of h.cells) {
      const k = (x + h.x) + ',' + (y + h.y);
      assert.ok(!seen.has(k)); seen.add(k);
    }
  }
});

test('difficulty rises', () => {
  assert.ok(L.levelParams(0).time > L.levelParams(20).time);
  assert.ok(L.levelParams(0).size < L.levelParams(20).size);
  assert.equal(L.levelParams(0).decoys, 0);
  assert.ok(L.levelParams(15).decoys > 0);
  assert.ok(L.levelParams(999).time >= 2.1);
});

test('scoring rewards dash and streak', () => {
  assert.equal(L.scoreFor(0, 0, 0), 100);
  assert.ok(L.scoreFor(0, 0, 0.5) > L.scoreFor(0, 0, 0));
  assert.ok(L.scoreFor(0, 5, 0) > L.scoreFor(0, 0, 0));
  assert.equal(L.scoreFor(0, 50, 0), L.scoreFor(0, 10, 0));
});

test('shields come back on long streaks, capped', () => {
  assert.equal(L.shieldsAfterPass(1, L.SHIELD_EVERY), 2);
  assert.equal(L.shieldsAfterPass(1, 3), 1);
  assert.equal(L.shieldsAfterPass(L.MAX_SHIELDS, L.SHIELD_EVERY * 2), L.MAX_SHIELDS);
});

test('wall scale grows to 1', () => {
  assert.ok(L.wallScale(0) < 0.2);
  assert.equal(L.wallScale(1), 1);
  assert.ok(L.wallScale(0.5) < L.wallScale(0.9));
});

console.log(`\n${n} tests passed`);
